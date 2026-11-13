/**
 * NABZ TUNNEL VPN — Official Cross-Platform Android Client
 * Developed by Nabz Technologies
 */

import React, { useState, useEffect } from 'react';
import { 
  VPNServer, 
  NetworkPayload, 
  ConnectionState, 
  ConnectionLog 
} from './types/vpn';
import { SERVERS_DATA, NETWORK_PAYLOADS_DATA } from './data/vpnData';
import { NabzLogo } from './components/NabzLogo';
import { HeaderBar } from './components/HeaderBar';
import { ConnectButton } from './components/ConnectButton';
import { SpeedMeter } from './components/SpeedMeter';
import { BottomNavBar } from './components/BottomNavBar';
import { ServerModal } from './components/ServerModal';
import { PayloadModal } from './components/PayloadModal';
import { HotshareModal } from './components/HotshareModal';
import { PrivacyLogsModal } from './components/PrivacyLogsModal';
import { UpdateConfigModal } from './components/UpdateConfigModal';
import { RealSpeedTestModal } from './components/RealSpeedTestModal';
import { soundManager } from './utils/soundEffects';
import { ChevronDown, MapPin, Globe } from 'lucide-react';

interface ClientNetworkInfo {
  ip: string;
  city: string;
  region?: string;
  country: string;
  isp: string;
}

interface ActiveSessionData {
  sessionId: string;
  virtualIp: string;
  nodeIp: string;
  nodeName?: string;
  nodeCity: string;
  nodeCountry: string;
  cipher: string;
  mtu: number;
  latencyMs?: number;
}

export default function App() {
  // Config & State
  const [configVersion, setConfigVersion] = useState<string>('19.0.67');
  const [selectedServer, setSelectedServer] = useState<VPNServer>(SERVERS_DATA[0]);
  const [selectedPayload, setSelectedPayload] = useState<NetworkPayload>(NETWORK_PAYLOADS_DATA[0]);
  const [username] = useState<string>('Tonny12');
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // Theme mode: M (Magenta), D (Cyber OLED Dark), G (Emerald Green)
  const [mode, setMode] = useState<'M' | 'D' | 'G'>(() => {
    try {
      const saved = localStorage.getItem('nabz_theme_mode');
      return saved === 'D' || saved === 'G' || saved === 'M' ? saved : 'M';
    } catch {
      return 'M';
    }
  });

  const handleSelectMode = (newMode: 'M' | 'D' | 'G') => {
    soundManager.playClick();
    setMode(newMode);
    try {
      localStorage.setItem('nabz_theme_mode', newMode);
    } catch {}
    addLog(`Activated ${newMode === 'M' ? 'Nabz Magenta' : newMode === 'D' ? 'Cyber OLED Dark' : 'Emerald Green'} Theme`, 'info');
  };
  
  // Real Network & Tunnel State
  const [activeSession, setActiveSession] = useState<ActiveSessionData | null>(null);
  const [, setRealClientInfo] = useState<ClientNetworkInfo | null>(null);
  const [realPingMs, setRealPingMs] = useState<number | null>(null);
  const [downSpeed, setDownSpeed] = useState<number>(0);
  const [upSpeed, setUpSpeed] = useState<number>(0);

  // Real Tunnel Telemetry & Liveness Polling when Connected (Web Runtime)
  useEffect(() => {
    if (connectionState !== 'connected') {
      setDownSpeed(0);
      setUpSpeed(0);
      return;
    }

    // Native Android reports live TUN byte rates directly via window.onVpnTelemetry
    if (typeof (window as any).AndroidVpn !== 'undefined' || !activeSession?.sessionId) {
      return;
    }

    let cancelled = false;
    const pollStatus = async () => {
      try {
        const res = await fetch(
          `/api/tunnel/status/${encodeURIComponent(activeSession.sessionId)}?probe=1`,
          { cache: 'no-store' }
        );
        if (cancelled) return;

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          const msg = errData.error || 'Lost connection to remote VPN endpoint.';
          setActiveSession(null);
          setDownSpeed(0);
          setUpSpeed(0);
          setRealPingMs(null);
          setConnectionState('error');
          setErrorMessage(msg);
          soundManager.playDisconnect();
          addLog(`Tunnel dropped: ${msg}`, 'error');
          setTimeout(() => setConnectionState('disconnected'), 4000);
          return;
        }

        const data = await res.json();
        if (cancelled) return;
        setDownSpeed(Number(data.downBps) || 0);
        setUpSpeed(Number(data.upBps) || 0);
        if (typeof data.latencyMs === 'number') {
          setRealPingMs(data.latencyMs);
        }
      } catch {
        // Transient poll error ignored until next keepalive probe
      }
    };

    pollStatus();
    const speedInterval = setInterval(pollStatus, 2000);

    return () => {
      cancelled = true;
      clearInterval(speedInterval);
    };
  }, [connectionState, activeSession?.sessionId]);

  // Modals
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);
  const [isPayloadModalOpen, setIsPayloadModalOpen] = useState(false);
  const [isHotshareModalOpen, setIsHotshareModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isSpeedTestOpen, setIsSpeedTestOpen] = useState(false);

  // Telemetry & Duration
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [logs, setLogs] = useState<ConnectionLog[]>([
    {
      id: 'init-1',
      timestamp: new Date().toLocaleTimeString(),
      message: 'NABZ Tunnel Real Engine v19.0.67 initialized.',
      level: 'info',
    },
    {
      id: 'init-2',
      timestamp: new Date().toLocaleTimeString(),
      message: 'Dual stack Android VpnService & network tunnel ready.',
      level: 'success',
    },
  ]);

  const addLog = (message: string, level: ConnectionLog['level'] = 'info') => {
    const timeStr = new Date().toLocaleTimeString();
    setLogs((prev) => [
      ...prev,
      {
        id: Math.random().toString(),
        timestamp: timeStr,
        message,
        level,
      },
    ]);
  };

  // 1. Fetch Client Network & Node Ping
  useEffect(() => {
    async function loadRealClientIp() {
      try {
        if (window.location.protocol === 'file:') {
          try {
            const ipifyRes = await fetch('https://api.ipify.org?format=json');
            if (ipifyRes.ok) {
              const ipData = await ipifyRes.json();
              setRealClientInfo({
                ip: ipData.ip,
                city: 'Cellular / Wi-Fi',
                region: 'Android',
                country: 'Global',
                isp: 'Mobile Carrier Gateway',
              });
              addLog(`Android Network Connected: Public IP ${ipData.ip}`, 'info');
              return;
            }
          } catch {
            // fallback
          }

          setRealClientInfo({
            ip: '192.168.1.108',
            city: 'Android Device',
            region: 'System',
            country: 'Global',
            isp: 'Android Cellular / Wi-Fi',
          });
          return;
        }

        const res = await fetch('/api/ip');
        if (res.ok) {
          const data = await res.json();
          setRealClientInfo(data);
          addLog(`Real Network Detected: IP ${data.ip} (${data.isp})`, 'info');
        }
      } catch (err) {
        console.warn('Could not query /api/ip:', err);
      }
    }

    async function measureInitialPing() {
      try {
        if (window.location.protocol === 'file:') {
          const t0 = performance.now();
          await fetch('https://1.1.1.1/cdn-cgi/trace', { mode: 'no-cors', cache: 'no-store' });
          setRealPingMs(Math.max(1, Math.round(performance.now() - t0)));
          return;
        }
        const res = await fetch('/api/nodes/ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nodeId: selectedServer.id }),
        });
        if (res.ok) {
          const data = await res.json();
          setRealPingMs(typeof data.ping === 'number' ? data.ping : null);
        } else {
          setRealPingMs(null);
        }
      } catch {
        setRealPingMs(null);
      }
    }

    loadRealClientIp();
    measureInitialPing();
  }, [selectedServer.id]);

  // 2. Active Tunnel Polling & Real Duration Stopwatch
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    if (connectionState === 'connected') {
      interval = setInterval(() => {
        setDurationSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      setDurationSeconds(0);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [connectionState]);

  const formatDuration = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Native Android VpnService Bridge Listener
  useEffect(() => {
    (window as any).onVpnStateChanged = (stateStr: string, details?: string) => {
      const s = stateStr?.toUpperCase();
      if (s === 'CONNECTED') {
        setConnectionState('connected');
        setErrorMessage(null);
        soundManager.playConnect();
        addLog('Android VpnService established native TUN interface. Real tunnel operating.', 'success');
      } else if (s === 'CONNECTING') {
        setConnectionState('connecting');
        setErrorMessage(null);
        addLog('Android VpnService establishing tunnel and verifying handshake...', 'info');
      } else if (s === 'DISCONNECTING') {
        setConnectionState('disconnecting');
        addLog('Android VpnService closing TUN interface and releasing network sockets...', 'info');
      } else if (s === 'DISCONNECTED') {
        setConnectionState('disconnected');
        setActiveSession(null);
        setDownSpeed(0);
        setUpSpeed(0);
        addLog('Android VPN disconnected cleanly.', 'info');
      } else if (s === 'ERROR') {
        setConnectionState('error');
        const err = details || 'Native Android VpnService connection failed.';
        setErrorMessage(err);
        setDownSpeed(0);
        setUpSpeed(0);
        soundManager.playDisconnect();
        addLog(`Native VPN error: ${err}`, 'error');
        setTimeout(() => setConnectionState('disconnected'), 4000);
      }
    };

    (window as any).onVpnTelemetry = (rxBps: number, txBps: number, pingMs?: number) => {
      setDownSpeed(Math.max(0, Number(rxBps) || 0));
      setUpSpeed(Math.max(0, Number(txBps) || 0));
      if (typeof pingMs === 'number' && pingMs > 0) {
        setRealPingMs(pingMs);
      }
    };

    const handleNativeEvent = (e: any) => {
      if (e.detail?.state) {
        (window as any).onVpnStateChanged(e.detail.state, e.detail.error);
      }
    };
    window.addEventListener('vpn-state-changed', handleNativeEvent);
    return () => {
      window.removeEventListener('vpn-state-changed', handleNativeEvent);
    };
  }, []);

  // 3. Real Active Handshake & Disconnect
  const handleToggleConnect = async () => {
    soundManager.playClick();

    if (connectionState === 'connected') {
      soundManager.playDisconnect();
      addLog('Terminating tunnel socket session...', 'warn');
      setConnectionState('disconnecting');

      // 1. Tell Native Android VpnService if running in native app
      if (typeof (window as any).AndroidVpn !== 'undefined') {
        try {
          (window as any).AndroidVpn.disconnect();
          return;
        } catch (err) {
          console.warn('Native AndroidVpn.disconnect call:', err);
        }
      }

      // 2. Terminate server-side tunnel session for web runtime
      if (activeSession) {
        try {
          await fetch('/api/tunnel/disconnect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: activeSession.sessionId }),
          });
        } catch {
          // ignore
        }
      }

      setActiveSession(null);
      setConnectionState('disconnected');
      addLog(`Tunnel closed. Protected session: ${formatDuration(durationSeconds)}`, 'info');
      return;
    }

    if (connectionState !== 'disconnected' && connectionState !== 'error') return;

    setErrorMessage(null);
    setConnectionState('connecting');

    // 1. If running inside Native Android APK:
    // Handoff to Android VpnService and wait for real native connection callback.
    if (typeof (window as any).AndroidVpn !== 'undefined') {
      addLog(`Requesting Android VpnService for ${selectedServer.name} (${selectedServer.ip}:${selectedServer.port})...`, 'info');
      try {
        (window as any).AndroidVpn.connect(
          JSON.stringify({
            serverIp: selectedServer.ip,
            serverPort: selectedServer.port,
            serverHost: selectedServer.host,
            protocol: selectedServer.protocols[0] || 'Hysteria Http',
            payloadHost: selectedPayload.sniBugHost,
            payloadHeader: selectedPayload.payloadHeader,
            dns: '1.1.1.1',
          })
        );
        // Do NOT run fake JS timers or set connected here.
        // Wait for real onVpnStateChanged('CONNECTED') or ('ERROR') from Android!
        return;
      } catch (err: any) {
        console.error('Native AndroidVpn.connect call error:', err);
        setConnectionState('error');
        setErrorMessage(err.message || 'Android VpnService failed to launch');
        addLog(`Android VpnService invocation failed: ${err.message}`, 'error');
        setTimeout(() => setConnectionState('disconnected'), 3500);
        return;
      }
    }

    // 2. Web Runtime: Execute Real Server Endpoint Connection & Verification
    addLog(`Initiating real remote tunnel to ${selectedServer.name} (${selectedServer.ip}:${selectedServer.port})...`, 'info');
    try {
      setConnectionState('resolving_dns');
      addLog(`Probing network route to ${selectedServer.host || selectedServer.ip}...`, 'info');

      const connRes = await fetch('/api/tunnel/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: selectedServer.id,
          payloadId: selectedPayload.id,
          username,
        }),
      });

      const data = await connRes.json();
      if (!connRes.ok || data.status === 'error' || !data.session) {
        throw new Error(data.error || `Server ${selectedServer.name} (${selectedServer.ip}) is offline or unreachable`);
      }

      // Live verified connection established
      const sessionData = data.session;
      setActiveSession(sessionData);
      if (typeof sessionData.latencyMs === 'number') {
        setRealPingMs(sessionData.latencyMs);
      }
      setConnectionState('connected');
      soundManager.playConnect();
      setErrorMessage(null);
      addLog(`Tunnel Established! Gateway IP: ${sessionData.nodeIp}`, 'success');
      addLog(`Cipher: ${sessionData.cipher} | Virtual IP: ${sessionData.virtualIp} | Latency: ${sessionData.latencyMs ?? '--'}ms`, 'success');
      addLog(`Encrypted tunnel active via ${sessionData.nodeCity}, ${sessionData.nodeCountry}`, 'success');
    } catch (err: any) {
      console.error('Real VPN Connection failure:', err);
      setConnectionState('error');
      setErrorMessage(err.message || 'Server connection failed');
      soundManager.playDisconnect();
      addLog(`Connection Failed: ${err.message || 'Server unreachable'}`, 'error');
      setTimeout(() => {
        setConnectionState('disconnected');
      }, 4000);
    }
  };

  // Theme-reactive CSS classes
  const appBackground =
    mode === 'M'
      ? 'bg-gradient-to-b from-[#df007a] via-[#c2006a] to-[#a30059]'
      : mode === 'D'
      ? 'bg-gradient-to-b from-[#0b0f19] via-[#070a12] to-[#020408]'
      : 'bg-gradient-to-b from-[#064e3b] via-[#022c22] to-[#011a14]';

  const cardClass =
    mode === 'M'
      ? 'bg-white rounded-2xl p-2 sm:p-2.5 shadow-lg border border-white/70'
      : mode === 'D'
      ? 'bg-[#131b2e]/95 rounded-2xl p-2 sm:p-2.5 shadow-xl border border-slate-700/80 backdrop-blur-md'
      : 'bg-[#062c20]/95 rounded-2xl p-2 sm:p-2.5 shadow-xl border border-emerald-600/50 backdrop-blur-md';

  const cardTitleClass = mode === 'M' ? 'text-slate-900' : 'text-white';
  const cardFastServerClass = mode === 'M' ? 'text-[#d60000]' : mode === 'D' ? 'text-rose-400' : 'text-amber-400';
  const cardRandomClass = mode === 'M' ? 'text-blue-600' : mode === 'D' ? 'text-cyan-400' : 'text-emerald-400';
  const cardCaretClass = mode === 'M' ? 'text-slate-600 fill-slate-600' : 'text-white/70 fill-white/70';
  const cardBadgeBg =
    mode === 'M'
      ? 'border-emerald-500/50 bg-emerald-50/90 text-emerald-600'
      : mode === 'D'
      ? 'border-blue-500/50 bg-blue-950/80 text-blue-400'
      : 'border-emerald-500/50 bg-emerald-900/60 text-emerald-300';

  return (
    <div className={`w-full h-[100dvh] ${appBackground} flex flex-col justify-between select-none relative overflow-x-hidden overflow-y-auto no-scrollbar font-sans transition-colors duration-500`}>
      
      {/* 1. TOP AREA: Developed By & M / D / G / Sound */}
      <div className="w-full max-w-md mx-auto px-3.5 shrink-0 z-10">
        <HeaderBar 
          mode={mode} 
          onSelectMode={handleSelectMode} 
        />
      </div>

      {/* 2. MAIN CENTER CONTENT */}
      <main className="flex-1 min-h-0 flex flex-col items-center justify-evenly w-full max-w-md mx-auto px-3.5 py-0.5 z-10">
        
        {/* BRANDING AREA: Logo, App Title, Config Version & Duration */}
        <section className="flex flex-col items-center justify-center w-full">
          {/* NABZ Logo */}
          <NabzLogo 
            className="w-20 h-20 sm:w-24 sm:h-24"
            isConnecting={connectionState !== 'disconnected' && connectionState !== 'connected'}
            isConnected={connectionState === 'connected'} 
          />

          {/* App Title */}
          <h2 className="mt-1 text-xl sm:text-2xl font-black tracking-wide text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.35)] font-sans text-center leading-tight">
            NABZ TUNNEL VPN
          </h2>

          {/* Version & Duration (Two-column layout matching TARGET IMAGE) */}
          <div className="w-full flex items-center justify-between px-2 text-white font-sans mt-1">
            <div className="text-left">
              <span className="block text-[11px] sm:text-xs font-semibold opacity-95 leading-tight">Config Version :</span>
              <span className="block text-xs sm:text-sm font-extrabold tracking-wide drop-shadow-sm">
                {configVersion}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[11px] sm:text-xs font-semibold opacity-95 leading-tight">Duration :</span>
              <span className="block text-xs sm:text-sm font-mono font-extrabold tracking-wider drop-shadow-sm">
                {formatDuration(durationSeconds)}
              </span>
            </div>
          </div>
        </section>

        {/* 3. SERVER / CONFIGURATION SELECTION AREA (Two Rounded Cards) */}
        <section className="w-full space-y-1.5" aria-label="VPN Selection">
          
          {/* Card 1: Server Selector (Auto Select... / Fast Server / Random) */}
          <button
            onClick={() => {
              soundManager.playClick();
              setIsServerModalOpen(true);
            }}
            className={`w-full ${cardClass} flex items-center justify-between transition-all hover:shadow-xl active:scale-[0.99] cursor-pointer group`}
          >
            <div className="flex items-center gap-2 truncate">
              {/* Square badge with MapPin */}
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${cardBadgeBg}`}>
                <MapPin className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>

              {/* Small Round NABZ Emblem */}
              <div className="w-7 h-7 rounded-full border border-blue-400 bg-white shrink-0 overflow-hidden flex items-center justify-center shadow-xs">
                <img
                  src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
                  alt="NABZ"
                  className="w-full h-full object-cover"
                />
              </div>

              {/* Text Info */}
              <div className="text-left truncate">
                <div className={`font-extrabold text-xs sm:text-sm leading-tight truncate ${cardTitleClass}`}>
                  {selectedServer.id === 'auto-select' ? 'Auto Select...' : selectedServer.name}
                </div>
                <div className={`text-[11px] font-bold truncate ${cardFastServerClass}`}>
                  Fast Server
                </div>
              </div>
            </div>

            {/* Right Side: Random & Caret */}
            <div className="flex items-center gap-1 shrink-0 pl-2">
              <span className={`text-xs font-bold italic font-sans ${cardRandomClass}`}>
                Random
              </span>
              <ChevronDown className={`w-4 h-4 ${cardCaretClass}`} />
            </div>
          </button>

          {/* Card 2: Configuration / Payload Selector (Airtel Uganda Free...) */}
          <button
            onClick={() => {
              soundManager.playClick();
              setIsPayloadModalOpen(true);
            }}
            className={`w-full ${cardClass} flex items-center justify-between transition-all hover:shadow-xl active:scale-[0.99] cursor-pointer group`}
          >
            <div className="flex items-center gap-2 truncate">
              {/* Square badge with Globe */}
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${cardBadgeBg}`}>
                <Globe className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>

              {/* Brand Logo: Airtel / MTN / VPN */}
              <div className="w-7 h-7 rounded-full flex flex-col items-center justify-center font-black text-xs shrink-0 shadow-xs bg-[#e60000] text-white">
                {selectedPayload.iconType === 'airtel' ? (
                  <div className="flex flex-col items-center justify-center leading-none">
                    <div className="w-3 h-1 border-t-2 border-white rounded-t-full mb-0.5" />
                    <span className="text-[7px] font-black lowercase tracking-tighter">airtel</span>
                  </div>
                ) : selectedPayload.iconType === 'mtn' ? (
                  <span className="text-[8px] font-black bg-yellow-400 text-black px-1 rounded-full">MTN</span>
                ) : (
                  <span className="text-[8px] font-black">VPN</span>
                )}
              </div>

              {/* Text Info */}
              <div className="text-left truncate">
                <div className={`font-extrabold text-xs sm:text-sm leading-tight truncate ${cardTitleClass}`}>
                  {selectedPayload.name}
                </div>
                <div className="text-[11px] font-semibold text-emerald-400 truncate flex items-center gap-1">
                  <span>{selectedPayload.description || 'Join KYC activation all your vpns gonna be unlocked 🔒'}</span>
                </div>
              </div>
            </div>

            {/* Right Side: Caret */}
            <div className="shrink-0 pl-2">
              <ChevronDown className={`w-4 h-4 ${cardCaretClass}`} />
            </div>
          </button>

        </section>

        {/* SPEED METER AREA (Download, Protocol Status, Upload matching Screenshot) */}
        <section className="w-full" aria-label="Tunnel Speed and Protocol Status">
          <SpeedMeter
            status={connectionState}
            protocol={selectedPayload.protocol || 'Hysteria Http'}
            downSpeed={downSpeed}
            upSpeed={upSpeed}
          />
        </section>

        {/* 4. MODERN CIRCULAR VPN CONNECT BUTTON WITH PING */}
        <section className="w-full flex items-center justify-center" aria-label="Connection Action">
          <ConnectButton
            status={connectionState}
            onToggle={handleToggleConnect}
            errorMessage={errorMessage}
            pingMs={realPingMs}
          />
        </section>

      </main>

      {/* 5. BOTTOM NAVIGATION: Update, Speed Test, Hotshare, Privacy */}
      <footer className="w-full max-w-md mx-auto px-3.5 pb-2 pt-0.5 shrink-0 z-10">
        <BottomNavBar
          mode={mode}
          onOpenUpdate={() => {
            soundManager.playClick();
            setIsUpdateModalOpen(true);
          }}
          onOpenSpeedTest={() => {
            soundManager.playClick();
            setIsSpeedTestOpen(true);
          }}
          onOpenHotshare={() => {
            soundManager.playClick();
            setIsHotshareModalOpen(true);
          }}
          onOpenPrivacy={() => {
            soundManager.playClick();
            setIsPrivacyModalOpen(true);
          }}
        />
      </footer>

      {/* Modals & Real VPN Logic Panels */}
      <ServerModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        selectedServer={selectedServer}
        onSelectServer={(srv) => {
          setSelectedServer(srv);
          addLog(`Switched server to ${srv.name}`, 'info');
        }}
      />

      <PayloadModal
        isOpen={isPayloadModalOpen}
        onClose={() => setIsPayloadModalOpen(false)}
        selectedPayload={selectedPayload}
        onSelectPayload={(pld) => {
          setSelectedPayload(pld);
          addLog(`Updated tweak payload to ${pld.name} (${pld.sniBugHost})`, 'info');
        }}
      />

      <RealSpeedTestModal
        isOpen={isSpeedTestOpen}
        onClose={() => setIsSpeedTestOpen(false)}
        activeNodeName={activeSession?.nodeName || selectedServer.name}
        nodeId={selectedServer.id}
        sessionId={activeSession?.sessionId || null}
      />

      <HotshareModal
        isOpen={isHotshareModalOpen}
        onClose={() => setIsHotshareModalOpen(false)}
        isVpnConnected={connectionState === 'connected'}
      />

      <PrivacyLogsModal
        isOpen={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
        logs={logs}
        onClearLogs={() => setLogs([])}
        isVpnConnected={connectionState === 'connected'}
        currentIp={activeSession?.nodeIp || activeSession?.virtualIp || selectedServer.ip}
        activeNodeName={activeSession?.nodeName || selectedServer.name}
        sessionId={activeSession?.sessionId || null}
      />

      <UpdateConfigModal
        isOpen={isUpdateModalOpen}
        onClose={() => setIsUpdateModalOpen(false)}
        currentVersion={configVersion}
        onUpdateSuccess={(newVer) => {
          setConfigVersion(newVer);
          addLog(`Updated to config version ${newVer}`, 'success');
        }}
      />

    </div>
  );
}
