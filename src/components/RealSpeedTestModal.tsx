import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Gauge,
  Play,
  RotateCw,
  AlertCircle,
  Square,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import type { AppTheme, SpeedTestMetrics, SpeedTestMode } from '../types/vpn';
import { getThemePalette } from '../utils/theme';

interface RealSpeedTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeNodeName: string;
  nodeId?: string;
  serverIp?: string;
  serverPort?: number;
  sessionId?: string | null;
  vpnConnected?: boolean;
  vpnProtocol?: string;
  theme?: AppTheme;
}

const SpeedCloudArrowIcon: React.FC<{ direction?: 'down' | 'up'; className?: string }> = ({
  direction = 'down',
  className = 'w-4 h-4',
}) => {
  const isUpload = direction === 'up';
  const arrowD = isUpload
    ? 'M14.5 15.4v-5.8h-2l3.5-3.8 3.5 3.8h-2v5.8h-3z'
    : 'M14.5 10.4v5.2h-2l3.5 3.6 3.5-3.6h-2v-5.2h-3z';
  return (
    <svg viewBox="0 0 32 24" className={className} aria-hidden="true">
      <path
        d="M9.5 21.5h13.8c3.1 0 5.7-2.4 5.7-5.5 0-2.7-1.9-4.9-4.5-5.4-.7-4-4.2-7.1-8.5-7.1-3.8 0-7 2.4-8.1 5.9-.3-.1-.7-.1-1-.1-3.1 0-5.6 2.5-5.6 5.6 0 3.4 2.8 6.6 8.2 6.6z"
        transform={isUpload ? 'rotate(180 16 12)' : undefined}
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d={arrowD} fill="currentColor" />
    </svg>
  );
};

export const RealSpeedTestModal: React.FC<RealSpeedTestModalProps> = ({
  isOpen,
  onClose,
  activeNodeName,
  nodeId = 'auto-select',
  serverIp = '1.1.1.2',
  serverPort = 443,
  sessionId = null,
  vpnConnected = false,
  vpnProtocol = 'NABZ Secure Tunnel',
  theme = 'magenta',
}) => {
  const palette = getThemePalette(theme);
  const [testMode, setTestMode] = useState<SpeedTestMode>(vpnConnected ? 'vpn' : 'normal');
  const [isRunning, setIsRunning] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>('Idle');
  const [progress, setProgress] = useState(0);
  const [metrics, setMetrics] = useState<SpeedTestMetrics | null>(null);
  const [liveDownMbps, setLiveDownMbps] = useState<number | null>(null);
  const [liveUpMbps, setLiveUpMbps] = useState<number | null>(null);
  const [livePingMs, setLivePingMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortCtrlRef = useRef<AbortController | null>(null);
  const runningLockRef = useRef(false);

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;

  const cancelRunningTest = () => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }
    try {
      bridge?.cancelNativeSpeedTest?.();
    } catch {}
    runningLockRef.current = false;
    setIsRunning(false);
    setPhaseLabel('Cancelled');
  };

  useEffect(() => {
    if (isOpen && !isRunning) {
      setTestMode(vpnConnected ? 'vpn' : 'normal');
      setErrorMsg(null);
    }
    if (!isOpen && isRunning) {
      cancelRunningTest();
    }
  }, [isOpen, vpnConnected]);

  if (!isOpen) return null;

  const runTest = async () => {
    if (runningLockRef.current || isRunning) return;

    if (testMode === 'vpn' && !vpnConnected) {
      setErrorMsg('VPN is currently disconnected. Connect NABZ TUNNEL VPN first or switch to Normal Internet mode.');
      return;
    }

    runningLockRef.current = true;
    setIsRunning(true);
    setProgress(4);
    setPhaseLabel(testMode === 'vpn' ? 'Probing VPN-routed latency...' : 'Probing direct internet latency...');
    setLiveDownMbps(null);
    setLiveUpMbps(null);
    setLivePingMs(null);
    setMetrics(null);
    setErrorMsg(null);

    const testStartMs = performance.now();
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;

    try {
      if (typeof bridge?.runNativeSpeedTest === 'function') {
        const prevProgress = (window as any).onNativeSpeedTestProgress;
        (window as any).onNativeSpeedTestProgress = (phase: string, pct: number, mbps: number) => {
          setProgress(Math.max(0, Math.min(100, Number(pct) || 0)));
          if (phase === 'ping') {
            setPhaseLabel('Measuring real RTT, jitter & packet loss...');
          } else if (phase === 'download') {
            setPhaseLabel('Downloading test payload...');
            if (mbps > 0) setLiveDownMbps(Number(mbps.toFixed(2)));
          } else if (phase === 'upload') {
            setPhaseLabel('Uploading test payload...');
            if (mbps > 0) setLiveUpMbps(Number(mbps.toFixed(2)));
          }
        };

        const nativeResult = await new Promise<any>((resolve, reject) => {
          const prevComplete = (window as any).onNativeSpeedTestComplete;
          const timer = setTimeout(() => {
            (window as any).onNativeSpeedTestComplete = prevComplete;
            (window as any).onNativeSpeedTestProgress = prevProgress;
            reject(new Error('Native speed test timed out'));
          }, 45000);

          (window as any).onNativeSpeedTestComplete = (payload: any) => {
            clearTimeout(timer);
            (window as any).onNativeSpeedTestComplete = prevComplete;
            (window as any).onNativeSpeedTestProgress = prevProgress;
            resolve(payload);
          };

          bridge.runNativeSpeedTest(
            JSON.stringify({
              serverIp,
              serverPort,
              serverName: testMode === 'vpn' ? activeNodeName : 'Direct ISP Network',
              testMode,
            })
          );
        });

        if (!nativeResult?.ok) {
          throw new Error(nativeResult?.error || 'Speed test could not complete');
        }

        const rxTotal = Number(nativeResult.bytesTransferred || 0);
        const dlMbps = Number(nativeResult.downloadMbps);
        const upMbps = Number(nativeResult.uploadMbps);
        if (!Number.isFinite(dlMbps) || dlMbps <= 0 || !Number.isFinite(upMbps) || upMbps <= 0 || rxTotal <= 0) {
          throw new Error('Speed test failed to record valid transfer throughput.');
        }

        const outMetrics: SpeedTestMetrics = {
          mode: (nativeResult.mode === 'vpn' ? 'vpn' : testMode) as SpeedTestMode,
          pingMs: Number(nativeResult.pingMs),
          minPingMs: Number(nativeResult.minPingMs),
          jitterMs: Number(nativeResult.jitterMs),
          packetLossPct: Number(nativeResult.packetLossPct),
          downloadMbps: dlMbps,
          uploadMbps: upMbps,
          durationSec: Number(nativeResult.durationSec),
          serverName: String(nativeResult.serverName || (testMode === 'vpn' ? activeNodeName : 'Direct ISP Network')),
          vpnConnected: testMode === 'vpn' && Boolean(nativeResult.vpnConnected),
          vpnProtocol: String(nativeResult.vpnProtocol || vpnProtocol),
          vpnLatencyMs: typeof nativeResult.vpnLatencyMs === 'number' ? nativeResult.vpnLatencyMs : null,
          externalLatencyMs:
            typeof nativeResult.externalLatencyMs === 'number' ? nativeResult.externalLatencyMs : null,
          bytesTransferred: rxTotal,
          testedAt: new Date().toLocaleTimeString(),
        };
        setLivePingMs(outMetrics.pingMs);
        setLiveDownMbps(outMetrics.downloadMbps);
        setLiveUpMbps(outMetrics.uploadMbps);
        setMetrics(outMetrics);
        setProgress(100);
        setPhaseLabel('Completed');
        return;
      }

      const targetNode = nodeId === 'auto-select' ? 'super-speed' : nodeId;
      const samples: number[] = [];
      let failedSamples = 0;

      for (let i = 0; i < 4; i++) {
        if (ctrl.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        let gotSample = false;
        if (testMode === 'vpn') {
          try {
            const pingRes = await fetch('/api/nodes/ping', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ nodeId: targetNode }),
              signal: ctrl.signal,
            });
            const pingData = await pingRes.json().catch(() => ({}));
            if (pingRes.ok && typeof pingData.ping === 'number') {
              samples.push(Math.max(1, Math.round(pingData.ping)));
              gotSample = true;
            }
          } catch (err: any) {
            if (err?.name === 'AbortError') throw err;
          }
        }

        if (!gotSample) {
          try {
            const t0 = performance.now();
            const hRes = await fetch(`/health?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
            if (hRes.ok) {
              samples.push(Math.max(1, Math.round(performance.now() - t0)));
              gotSample = true;
            }
          } catch (err: any) {
            if (err?.name === 'AbortError') throw err;
          }
        }

        if (!gotSample) failedSamples++;
        setProgress(6 + (i + 1) * 5);
      }

      if (samples.length === 0) {
        throw new Error('Network unreachable during latency check.');
      }

      const avgPing = Math.max(1, Math.round(samples.reduce((a, b) => a + b, 0) / samples.length));
      const minPing = Math.min(...samples);
      let jitterSum = 0;
      for (let i = 1; i < samples.length; i++) {
        jitterSum += Math.abs(samples[i] - samples[i - 1]);
      }
      const jitterMs = samples.length > 1 ? Math.round(jitterSum / (samples.length - 1)) : 0;
      const packetLossPct = Math.round((failedSamples / 4) * 100);
      setLivePingMs(avgPing);

      let externalLatencyMs: number | null = null;
      try {
        const extT0 = performance.now();
        const extRes = await fetch('/api/ip', { cache: 'no-store', signal: ctrl.signal });
        if (extRes.ok) {
          externalLatencyMs = Math.max(1, Math.round(performance.now() - extT0));
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
      }

      setPhaseLabel('Downloading test payload...');
      const sessionQuery = testMode === 'vpn' && sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : '';
      const chunkBytes = 1572864; // 1.5 MB x 3 parallel streams = 4.5 MB
      const streamCount = 3;
      const totalExpectedDl = chunkBytes * streamCount;
      let dlBytes = 0;
      const dlStart = performance.now();

      await Promise.all(
        Array.from({ length: streamCount }).map(async (_unused, idx) => {
          const dlRes = await fetch(
            `/api/speedtest/chunk?size=${chunkBytes}&stream=${idx}${sessionQuery}`,
            { cache: 'no-store', signal: ctrl.signal }
          );
          if (!dlRes.ok) throw new Error(`Download failed (HTTP ${dlRes.status})`);
          if (dlRes.body && typeof dlRes.body.getReader === 'function') {
            const reader = dlRes.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                dlBytes += value.byteLength;
                const elSec = Math.max((performance.now() - dlStart) / 1000, 0.03);
                setLiveDownMbps(parseFloat(((dlBytes * 8) / elSec / (1024 * 1024)).toFixed(2)));
                setProgress(28 + Math.min(35, Math.round((dlBytes / totalExpectedDl) * 35)));
              }
            }
          } else {
            const dlBuf = await dlRes.arrayBuffer();
            dlBytes += dlBuf.byteLength;
          }
        })
      );

      if (dlBytes <= 0) {
        throw new Error('Download stream returned 0 bytes.');
      }

      const dlElapsedSec = Math.max((performance.now() - dlStart) / 1000, 0.02);
      const downloadMbps = parseFloat(((dlBytes * 8) / dlElapsedSec / (1024 * 1024)).toFixed(2));
      setLiveDownMbps(downloadMbps);
      setProgress(65);

      setPhaseLabel('Uploading test payload...');
      const uploadPayload = new Uint8Array(1048576); // 1 MB x 2 parallel streams = 2 MB
      for (let i = 0; i < uploadPayload.length; i += 4096) {
        uploadPayload[i] = (i >> 8) & 0xff;
      }
      const upStart = performance.now();
      const upQuery = testMode === 'vpn' && sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
      let upBytes = 0;
      await Promise.all(
        [0, 1].map(async () => {
          const upRes = await fetch(`/api/speedtest/upload${upQuery}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: uploadPayload,
            signal: ctrl.signal,
          });
          if (!upRes.ok) throw new Error(`Upload failed (HTTP ${upRes.status})`);
          const upData = await upRes.json();
          const confirmed = Number(upData.receivedBytes);
          if (!Number.isFinite(confirmed) || confirmed <= 0) {
            throw new Error('Upload endpoint did not acknowledge received bytes.');
          }
          upBytes += confirmed;
        })
      );

      if (upBytes <= 0) {
        throw new Error('Upload stream transferred 0 bytes.');
      }

      const upElapsedSec = Math.max((performance.now() - upStart) / 1000, 0.02);
      const uploadMbps = parseFloat(((upBytes * 8) / upElapsedSec / (1024 * 1024)).toFixed(2));
      setLiveUpMbps(uploadMbps);

      const durationSec = parseFloat(Math.max((performance.now() - testStartMs) / 1000, 0.1).toFixed(1));
      setMetrics({
        mode: testMode,
        pingMs: avgPing,
        minPingMs: minPing,
        jitterMs,
        packetLossPct,
        downloadMbps,
        uploadMbps,
        durationSec,
        serverName: testMode === 'vpn' ? activeNodeName : 'Normal Internet Connection',
        vpnConnected: testMode === 'vpn' && vpnConnected,
        vpnProtocol,
        vpnLatencyMs: testMode === 'vpn' ? avgPing : null,
        externalLatencyMs,
        bytesTransferred: dlBytes + upBytes,
        testedAt: new Date().toLocaleTimeString(),
      });
      setProgress(100);
      setPhaseLabel('Completed');
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setErrorMsg('Speed test cancelled.');
      } else {
        setErrorMsg(err?.message || 'Speed test failed due to network error.');
      }
    } finally {
      abortCtrlRef.current = null;
      runningLockRef.current = false;
      setIsRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md">
      <div className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden ${palette.modalSurface}`}>
        <div className={`flex items-center justify-between px-5 py-3.5 border-b ${palette.modalDivider} ${palette.modalHeaderGradient} text-white`}>
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl bg-white/15 ${palette.headerSubtleText} flex items-center justify-center`}>
              <Gauge className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight">Live Speed Test</h3>
              <p className="text-[11px] text-white/80">Real ping, jitter, loss &amp; transfer speed</p>
            </div>
          </div>
          <button
            onClick={() => {
              if (isRunning) cancelRunningTest();
              onClose();
            }}
            aria-label="Close Speed Test"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5">
          {/* Separate Testing Modes Selector */}
          <div className={`grid grid-cols-2 gap-2 p-1 rounded-xl ${palette.isDark ? 'bg-[#12071b]' : 'bg-slate-100'} mb-3`}>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => {
                setTestMode('normal');
                setErrorMsg(null);
              }}
              className={`py-2 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                testMode === 'normal'
                  ? `${palette.cardBg} ${palette.cardTitle} shadow-xs border ${palette.cardBorder}`
                  : `${palette.cardMuted} hover:opacity-90`
              }`}
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>Normal Internet</span>
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => {
                setTestMode('vpn');
                setErrorMsg(null);
              }}
              className={`py-2 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                testMode === 'vpn'
                  ? `${palette.cardBg} ${palette.isDark ? 'text-emerald-300' : 'text-emerald-700'} shadow-xs border ${palette.cardBorder}`
                  : `${palette.cardMuted} hover:opacity-90`
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>VPN-Connected</span>
            </button>
          </div>

          <div className={`p-3 rounded-xl ${palette.cardBg} border ${palette.cardBorder} flex items-center justify-between gap-2 mb-4`}>
            <div className="min-w-0">
              <span className={`text-[11px] ${palette.cardMuted} uppercase tracking-wider block font-semibold`}>
                {testMode === 'vpn' ? 'Active VPN Route' : 'Connection Mode'}
              </span>
              <span className={`text-xs font-bold ${palette.cardTitle} truncate block`}>
                {testMode === 'vpn' ? activeNodeName : 'Direct Physical Network'}
              </span>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                testMode === 'vpn' && vpnConnected
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                  : testMode === 'vpn'
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                  : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
              }`}
            >
              {testMode === 'vpn' ? <ShieldCheck className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              <span>
                {testMode === 'vpn'
                  ? vpnConnected
                    ? 'VPN Active'
                    : 'VPN Off'
                  : 'Direct ISP'}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-3">
            <div className={`p-3.5 rounded-xl border text-center ${palette.isDark ? 'bg-emerald-950/35 border-emerald-500/35' : 'bg-emerald-50 border-emerald-200'}`}>
              <div className={`flex items-center justify-center gap-1.5 text-xs font-bold mb-1 ${palette.isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                <SpeedCloudArrowIcon direction="down" className="w-5 h-4" />
                <span>Download</span>
              </div>
              <div className={`text-2xl font-bold font-mono tabular-nums ${palette.cardTitle}`}>
                {liveDownMbps !== null ? liveDownMbps.toFixed(2) : '--'}
              </div>
              <span className={`text-[11px] font-mono ${palette.isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>Mbps</span>
            </div>

            <div className={`p-3.5 rounded-xl border text-center ${palette.iconTileBg} ${palette.cardBorder}`}>
              <div className={`flex items-center justify-center gap-1.5 text-xs font-bold mb-1 ${palette.iconAccentText}`}>
                <SpeedCloudArrowIcon direction="up" className="w-5 h-4" />
                <span>Upload</span>
              </div>
              <div className={`text-2xl font-bold font-mono tabular-nums ${palette.cardTitle}`}>
                {liveUpMbps !== null ? liveUpMbps.toFixed(2) : '--'}
              </div>
              <span className={`text-[11px] font-mono ${palette.accentText}`}>Mbps</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-4 text-center">
            <div className={`p-2.5 rounded-xl ${palette.cardBg} border ${palette.cardBorder}`}>
              <span className={`text-[11px] ${palette.cardMuted} block`}>Ping / Min</span>
              <span className={`font-mono tabular-nums font-bold text-xs ${palette.isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                {livePingMs !== null ? `${livePingMs} ms` : '--'}
                {metrics ? ` / ${metrics.minPingMs}` : ''}
              </span>
            </div>
            <div className={`p-2.5 rounded-xl ${palette.cardBg} border ${palette.cardBorder}`}>
              <span className={`text-[11px] ${palette.cardMuted} block`}>Jitter</span>
              <span className={`font-mono tabular-nums font-bold text-xs ${palette.cardTitle}`}>
                {metrics ? `${metrics.jitterMs} ms` : '--'}
              </span>
            </div>
            <div className={`p-2.5 rounded-xl ${palette.cardBg} border ${palette.cardBorder}`}>
              <span className={`text-[11px] ${palette.cardMuted} block`}>Packet Loss</span>
              <span className={`font-mono tabular-nums font-bold text-xs ${palette.isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                {metrics ? `${metrics.packetLossPct}%` : '--'}
              </span>
            </div>
          </div>

          {metrics && (
            <div className={`mb-4 p-3 rounded-xl ${palette.cardBg} border ${palette.cardBorder} text-xs space-y-1 ${palette.cardBody}`}>
              <div className="flex justify-between">
                <span className={palette.cardMuted}>Mode &amp; Duration:</span>
                <span className="font-mono tabular-nums">
                  {metrics.mode === 'vpn' ? 'VPN-Connected' : 'Normal Internet'} &bull; {metrics.durationSec}s
                </span>
              </div>
              <div className="flex justify-between">
                <span className={palette.cardMuted}>Data Measured:</span>
                <span className="font-mono tabular-nums">
                  {(metrics.bytesTransferred / (1024 * 1024)).toFixed(2)} MB
                </span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className={`mb-3 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 ${palette.isDark ? 'text-rose-200' : 'text-rose-700'} text-xs flex items-start gap-2`}>
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {isRunning && (
            <div className="mb-3 space-y-1.5">
              <div className={`flex justify-between text-xs ${palette.cardMuted}`}>
                <span>{phaseLabel}</span>
                <span className="font-mono tabular-nums">{progress}%</span>
              </div>
              <div className={`w-full ${palette.isDark ? 'bg-[#12071b]' : 'bg-slate-200'} rounded-full h-2 overflow-hidden`}>
                <div
                  className={`${palette.progressGradient} h-2 rounded-full transition-all duration-200`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <button
              onClick={runTest}
              disabled={isRunning}
              className={`flex-1 py-3 rounded-xl ${palette.primaryButtonGradient} hover:opacity-95 text-white font-bold text-sm shadow-lg transition flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 cursor-pointer`}
            >
              {isRunning ? (
                <>
                  <RotateCw className="w-4 h-4 animate-spin" />
                  <span>Testing ({progress}%)...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>{metrics ? 'Run Speed Test Again' : 'Start Speed Test'}</span>
                </>
              )}
            </button>

            {isRunning && (
              <button
                onClick={cancelRunningTest}
                className="px-4 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Cancel</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
