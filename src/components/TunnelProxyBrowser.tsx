import React, { useState } from 'react';
import { 
  Globe, 
  ArrowRight, 
  ShieldCheck, 
  RotateCw, 
  ExternalLink, 
  CheckCircle2, 
  Lock, 
  Server,
  Zap
} from 'lucide-react';

interface TunnelProxyBrowserProps {
  isConnected: boolean;
  activeNodeIp: string;
  activeNodeName: string;
  sessionId?: string | null;
}

export const TunnelProxyBrowser: React.FC<TunnelProxyBrowserProps> = ({
  isConnected,
  activeNodeIp,
  activeNodeName,
  sessionId = null,
}) => {
  const [urlInput, setUrlInput] = useState('https://icanhazip.com');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<{
    content: string;
    status: number;
    proxiedBy: string;
    exitIp: string;
    responseTimeMs: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const testUrls = [
    { label: 'Check Exit IP', url: 'https://icanhazip.com' },
    { label: 'IP Geolocation API', url: 'https://ipapi.co/json/' },
    { label: 'Cloudflare Trace', url: 'https://1.1.1.1/cdn-cgi/trace' },
    { label: 'Example.com', url: 'https://example.com' },
  ];

  const handleTestProxy = async (targetUrl?: string) => {
    const urlToTest = targetUrl || urlInput;
    setIsLoading(true);
    setError(null);
    const start = performance.now();

    try {
      const sessionQuery = sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : '';
      const endpoint = `/api/proxy?url=${encodeURIComponent(urlToTest)}${sessionQuery}`;
      const response = await fetch(endpoint);
      const timeMs = Math.round(performance.now() - start);

      if (!response.ok) {
        throw new Error(`Proxy returned HTTP ${response.status}: ${response.statusText}`);
      }

      const text = await response.text();
      setResult({
        content: text.slice(0, 1500),
        status: response.status,
        proxiedBy: response.headers.get('x-proxied-by') || 'NABZ-TUNNEL-ACTIVE-GATEWAY',
        exitIp: response.headers.get('x-exit-ip') || activeNodeIp,
        responseTimeMs: timeMs,
      });
    } catch (err: any) {
      setError(err.message || 'Failed to route request through tunnel proxy.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full rounded-2xl bg-black/40 backdrop-blur-md border border-white/15 p-4 text-white shadow-xl mt-3">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-white/10">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-pink-600/30 text-pink-400 border border-pink-500/30 flex items-center justify-center">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-extrabold text-sm tracking-tight flex items-center gap-1.5">
              <span>Active Tunnel Web Proxy</span>
              {isConnected ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30">
                  Tunnel Active
                </span>
              ) : (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                  Direct Gateway
                </span>
              )}
            </h3>
            <p className="text-[11px] text-white/70">
              Test real encrypted web requests routed through the VPN server
            </p>
          </div>
        </div>
      </div>

      {/* URL Input Bar */}
      <div className="mt-3 flex gap-1.5">
        <div className="flex-1 relative flex items-center">
          <Globe className="w-4 h-4 absolute left-3 text-white/40" />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleTestProxy()}
            placeholder="https://icanhazip.com"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-pink-500 font-mono"
          />
        </div>
        <button
          onClick={() => handleTestProxy()}
          disabled={isLoading}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md active:scale-95 disabled:opacity-50"
        >
          {isLoading ? (
            <RotateCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Zap className="w-3.5 h-3.5" />
          )}
          <span>{isLoading ? 'Routing...' : 'Route & Test'}</span>
        </button>
      </div>

      {/* Quick Test Links */}
      <div className="flex flex-wrap gap-1.5 mt-2">
        {testUrls.map((t) => (
          <button
            key={t.url}
            onClick={() => {
              setUrlInput(t.url);
              handleTestProxy(t.url);
            }}
            className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 transition"
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Result Display */}
      {error && (
        <div className="mt-3 p-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs">
          <p className="font-bold">Tunnel Error:</p>
          <p>{error}</p>
        </div>
      )}

      {result && (
        <div className="mt-3 p-3 rounded-xl bg-black/60 border border-white/20 space-y-2 text-xs">
          <div className="flex items-center justify-between text-[11px] font-mono border-b border-white/10 pb-1.5">
            <span className="flex items-center gap-1 text-emerald-400 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>HTTP {result.status} OK</span>
            </span>
            <span className="text-white/60">
              Latency: <strong className="text-white">{result.responseTimeMs} ms</strong>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10px] text-white/70">
            <div>
              <span className="text-white/40 block">Proxied By:</span>
              <span className="font-mono text-pink-300 font-bold">{result.proxiedBy}</span>
            </div>
            <div>
              <span className="text-white/40 block">Exit Server IP:</span>
              <span className="font-mono text-cyan-300 font-bold">{result.exitIp}</span>
            </div>
          </div>

          <div className="mt-2">
            <span className="text-[10px] text-white/40 block mb-1">Decrypted Payload Data:</span>
            <pre className="p-2 rounded-lg bg-slate-950 font-mono text-[11px] text-emerald-300 max-h-36 overflow-y-auto overflow-x-auto border border-white/10">
              {result.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
