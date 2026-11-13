import React, { useState } from 'react';
import { 
  X, 
  Gauge, 
  Play, 
  RotateCw, 
  ArrowDown, 
  ArrowUp, 
  AlertCircle
} from 'lucide-react';

interface RealSpeedTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeNodeName: string;
  nodeId?: string;
  sessionId?: string | null;
}

export const RealSpeedTestModal: React.FC<RealSpeedTestModalProps> = ({
  isOpen,
  onClose,
  activeNodeName,
  nodeId = 'auto-select',
  sessionId = null,
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [downloadSpeed, setDownloadSpeed] = useState<number | null>(null);
  const [uploadSpeed, setUploadSpeed] = useState<number | null>(null);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const runTest = async () => {
    setIsRunning(true);
    setProgress(10);
    setDownloadSpeed(null);
    setUploadSpeed(null);
    setPingMs(null);
    setErrorMsg(null);

    try {
      // 1. Real TCP latency probe
      const targetNode = nodeId === 'auto-select' ? 'de-fra-01' : nodeId;
      const pingRes = await fetch('/api/nodes/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId: targetNode }),
      });
      const pingData = await pingRes.json();
      if (!pingRes.ok || typeof pingData.ping !== 'number') {
        throw new Error(pingData.error || `Node ${activeNodeName} is unreachable`);
      }
      setPingMs(pingData.ping);
      setProgress(35);

      // 2. Real Download Test (Stream 2MB binary payload)
      const sessionQuery = sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : '';
      const dlStart = performance.now();
      const dlRes = await fetch(`/api/speedtest/chunk?size=2097152${sessionQuery}`, {
        cache: 'no-store',
      });
      if (!dlRes.ok) {
        throw new Error(`Download stream failed (HTTP ${dlRes.status})`);
      }
      const dlBuf = await dlRes.arrayBuffer();
      const dlDurationSeconds = Math.max((performance.now() - dlStart) / 1000, 0.01);
      const dlMbps = parseFloat(((dlBuf.byteLength * 8) / dlDurationSeconds / (1024 * 1024)).toFixed(2));
      setDownloadSpeed(dlMbps);
      setProgress(70);

      // 3. Real Upload Test (Stream 1MB binary payload to /api/speedtest/upload)
      const uploadPayload = new Uint8Array(1048576);
      for (let i = 0; i < uploadPayload.length; i += 4096) {
        uploadPayload[i] = (i >> 8) & 0xff;
      }
      const upStart = performance.now();
      const upQuery = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
      const upRes = await fetch(`/api/speedtest/upload${upQuery}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: uploadPayload,
      });
      if (!upRes.ok) {
        throw new Error(`Upload stream failed (HTTP ${upRes.status})`);
      }
      const upData = await upRes.json();
      const upDurationSeconds = Math.max((performance.now() - upStart) / 1000, 0.01);
      const bytesUploaded = Number(upData.receivedBytes) || uploadPayload.byteLength;
      const upMbps = parseFloat(((bytesUploaded * 8) / upDurationSeconds / (1024 * 1024)).toFixed(2));
      setUploadSpeed(upMbps);
      setProgress(100);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Speed test failed due to network error.');
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-md rounded-3xl bg-[#121420] text-white p-6 border border-slate-800 shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 flex items-center justify-center">
            <Gauge className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-extrabold text-base tracking-tight">Real Network Speed Test</h3>
            <p className="text-xs text-slate-400">Live TCP probe &amp; binary throughput check</p>
          </div>
        </div>

        {/* Server & Status */}
        <div className="p-3 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center justify-between mb-5">
          <div>
            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">Testing Server</span>
            <span className="text-xs font-bold text-slate-200">{activeNodeName}</span>
          </div>
          <div className="text-right">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">Latency</span>
            <span className="text-xs font-bold text-emerald-400 font-mono">
              {pingMs !== null ? `${pingMs} ms` : '--'}
            </span>
          </div>
        </div>

        {/* Speeds Metric Cards */}
        <div className="grid grid-cols-2 gap-3 mb-5">
          <div className="p-4 rounded-2xl bg-gradient-to-br from-pink-900/30 to-purple-900/20 border border-pink-500/20 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs text-pink-400 font-bold mb-1">
              <ArrowDown className="w-4 h-4" />
              <span>Download</span>
            </div>
            <div className="text-3xl font-black font-mono tracking-tight text-white">
              {downloadSpeed !== null ? downloadSpeed : '--'}
            </div>
            <span className="text-[10px] font-bold text-pink-300">Mbps</span>
          </div>

          <div className="p-4 rounded-2xl bg-gradient-to-br from-cyan-900/30 to-blue-900/20 border border-cyan-500/20 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs text-cyan-400 font-bold mb-1">
              <ArrowUp className="w-4 h-4" />
              <span>Upload</span>
            </div>
            <div className="text-3xl font-black font-mono tracking-tight text-white">
              {uploadSpeed !== null ? uploadSpeed : '--'}
            </div>
            <span className="text-[10px] font-bold text-cyan-300">Mbps</span>
          </div>
        </div>

        {/* Real Error Banner */}
        {errorMsg && (
          <div className="mb-4 p-3 rounded-xl bg-red-950/70 border border-red-500/40 text-red-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Progress Bar */}
        {isRunning && (
          <div className="w-full bg-slate-800 rounded-full h-2 mb-4 overflow-hidden">
            <div
              className="bg-gradient-to-r from-pink-500 to-cyan-400 h-2 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        {/* Start Button */}
        <button
          onClick={runTest}
          disabled={isRunning}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-pink-600 via-purple-600 to-cyan-500 hover:opacity-95 text-white font-extrabold text-sm shadow-xl transition flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
        >
          {isRunning ? (
            <>
              <RotateCw className="w-4 h-4 animate-spin" />
              <span>Testing Live Stream ({progress}%)...</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span>Start Real Speed Test</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
