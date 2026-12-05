import React, { useState } from 'react';
import { Globe, RotateCw, CheckCircle2, Lock, Zap } from 'lucide-react';

interface TunnelProxyBrowserProps {
  isConnected: boolean;
  activeNodeIp: string;
  activeNodeName: string;
  sessionId?: string | null;
}

export const TunnelProxyBrowser: React.FC<TunnelProxyBrowserProps> = ({
  isConnected,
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
    { label: 'IP Geo API', url: 'https://ipapi.co/json/' },
    { label: 'Edge Trace', url: 'https://1.1.1.1/cdn-cgi/trace' },
    { label: 'Example.com', url: 'https://example.com' },
  ];

  const handleTestProxy = async (targetUrl?: string) => {
    const urlToTest = targetUrl || urlInput;
    setIsLoading(true);
    setError(null);
    const start = performance.now();

    try {
      const isNativeApk = typeof (window as any).AndroidVpn?.diagnosticFetch === 'function';
      if (isNativeApk) {
        const data = await new Promise<any>((resolve, reject) => {
          const timer = setTimeout(() => {
            delete (window as any).onDiagnosticFetchResult;
            reject(new Error('Native diagnostic fetch timed out'));
          }, 12000);

          (window as any).onDiagnosticFetchResult = (payload: any) => {
            clearTimeout(timer);
            delete (window as any).onDiagnosticFetchResult;
            if (!payload || payload.error) {
              reject(new Error(payload?.error || 'Native diagnostic fetch failed'));
              return;
            }
            resolve(payload);
          };

          (window as any).AndroidVpn.diagnosticFetch(urlToTest);
        });

        const timeMs = Math.round(performance.now() - start);
        setResult({
          content: String(data.bodyPreview || '').slice(0, 1500),
          status: Number(data.status) || 200,
          proxiedBy: data.proxiedBy || 'NABZ-ANDROID-FETCH',
          exitIp: isConnected ? `${activeNodeName} (Shielded)` : 'Android Network',
          responseTimeMs: timeMs,
        });
        return;
      }

      const sessionQuery = sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : '';
      const response = await fetch(`/api/proxy?url=${encodeURIComponent(urlToTest)}${sessionQuery}`);
      const timeMs = Math.round(performance.now() - start);

      if (!response.ok) {
        const errBody = await response.json().catch(() => null);
        throw new Error(errBody?.error || `Diagnostic fetch returned HTTP ${response.status}`);
      }

      const data = await response.json();
      setResult({
        content: String(data.bodyPreview || '').slice(0, 1500),
        status: Number(data.status) || response.status,
        proxiedBy: data.proxiedBy || 'NABZ-DIAGNOSTIC-FETCH',
        exitIp: isConnected ? `${activeNodeName} (Shielded)` : String(data.exitIp || 'Server-Egress'),
        responseTimeMs: timeMs,
      });
    } catch (err: any) {
      setError(err.message || 'Failed to execute HTTPS diagnostic fetch.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-slate-900 dark:text-white">
      <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-700">
        <div className="w-8 h-8 rounded-xl bg-pink-600/15 text-pink-600 dark:text-pink-400 border border-pink-500/30 flex items-center justify-center">
          <Lock className="w-4 h-4" />
        </div>
        <div>
          <h3 className="font-bold text-sm flex items-center gap-2 flex-wrap">
            <span>HTTPS Diagnostic Fetch</span>
            <span
              className={`text-[10px] px-2 py-0.5 rounded font-semibold border ${
                isConnected
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
              }`}
            >
              {isConnected ? 'Tunnel Active' : 'Direct Check'}
            </span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Test public HTTPS connectivity &amp; latency (SSRF-protected)</p>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <div className="flex-1 relative flex items-center">
          <Globe className="w-4 h-4 absolute left-3 text-slate-400" />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleTestProxy()}
            placeholder="https://icanhazip.com"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-500 font-mono"
          />
        </div>
        <button
          onClick={() => handleTestProxy()}
          disabled={isLoading}
          className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold transition flex items-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer shrink-0"
        >
          {isLoading ? <RotateCw className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
          <span>{isLoading ? 'Probing...' : 'Fetch'}</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 mt-2.5">
        {testUrls.map((t) => (
          <button
            key={t.url}
            onClick={() => {
              setUrlInput(t.url);
              handleTestProxy(t.url);
            }}
            className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 transition cursor-pointer"
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-3 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-700 dark:text-rose-200 text-xs">
          <p className="font-bold">Fetch Error</p>
          <p className="mt-0.5">{error}</p>
        </div>
      )}

      {result && (
        <div className="mt-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
          <div className="flex items-center justify-between text-xs font-mono border-b border-slate-200 dark:border-slate-800 pb-2">
            <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>HTTP {result.status} OK</span>
            </span>
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              RTT: <strong className="text-slate-900 dark:text-white">{result.responseTimeMs} ms</strong>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-700 dark:text-slate-300">
            <div>
              <span className="text-slate-500 block">Proxied By</span>
              <span className="font-mono text-pink-600 dark:text-pink-300 font-semibold">{result.proxiedBy}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Target / Exit</span>
              <span className="font-mono text-emerald-600 dark:text-emerald-300 font-semibold truncate block">{result.exitIp}</span>
            </div>
          </div>
          <pre className="p-2.5 rounded-lg bg-slate-950 font-mono text-[11px] text-slate-200 max-h-36 overflow-y-auto overflow-x-auto border border-slate-800">
            {result.content}
          </pre>
        </div>
      )}
    </div>
  );
};
