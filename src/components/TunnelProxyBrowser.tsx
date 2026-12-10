import React, { useState } from 'react';
import { Globe, RotateCw, CheckCircle2, Lock, Zap } from 'lucide-react';
import type { AppTheme } from '../types/vpn';
import { getThemePalette } from '../utils/theme';

interface TunnelProxyBrowserProps {
  isConnected: boolean;
  activeNodeIp: string;
  activeNodeName: string;
  sessionId?: string | null;
  theme?: AppTheme;
}

export const TunnelProxyBrowser: React.FC<TunnelProxyBrowserProps> = ({
  isConnected,
  activeNodeName,
  sessionId = null,
  theme = 'magenta',
}) => {
  const palette = getThemePalette(theme);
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
    <div className={`w-full rounded-2xl border p-4 ${palette.cardBg} ${palette.cardBorder} ${palette.cardTitle}`}>
      <div className={`flex items-center gap-2.5 pb-3 border-b ${palette.modalDivider}`}>
        <div className={`w-8 h-8 rounded-xl ${palette.iconTileBg} ${palette.iconAccentText} border ${palette.cardBorder} flex items-center justify-center`}>
          <Lock className="w-4 h-4" />
        </div>
        <div>
          <h3 className="font-bold text-sm flex items-center gap-2 flex-wrap">
            <span>HTTPS Diagnostic Fetch</span>
            <span
              className={`text-[10px] px-2 py-0.5 rounded font-semibold border ${
                isConnected
                  ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-700 border-amber-500/30'
              }`}
            >
              {isConnected ? 'Tunnel Active' : 'Direct Check'}
            </span>
          </h3>
          <p className={`text-[11px] ${palette.cardMuted}`}>Test public HTTPS connectivity &amp; latency (SSRF-protected)</p>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <div className="flex-1 relative flex items-center">
          <Globe className={`w-4 h-4 absolute left-3 ${palette.cardMuted}`} />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleTestProxy()}
            placeholder="https://icanhazip.com"
            className={`w-full pl-9 pr-3 py-2 text-xs rounded-xl border ${palette.isDark ? 'bg-[#12071b] text-white' : 'bg-white text-slate-900'} ${palette.cardBorder} placeholder-slate-400 focus:outline-none focus:ring-2 ${palette.inputFocusRing} font-mono`}
          />
        </div>
        <button
          onClick={() => handleTestProxy()}
          disabled={isLoading}
          className={`px-4 py-2 rounded-xl ${palette.primaryButtonSolid} text-white text-xs font-bold transition flex items-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer shrink-0`}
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
            className={`text-[11px] font-medium px-2.5 py-1 rounded-lg border transition cursor-pointer ${palette.isDark ? 'bg-[#12071b] hover:bg-[#1e0d2e] text-purple-100' : 'bg-white hover:bg-slate-100 text-slate-700'} ${palette.cardBorder}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className={`mt-3 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 ${palette.isDark ? 'text-rose-200' : 'text-rose-700'} text-xs`}>
          <p className="font-bold">Fetch Error</p>
          <p className="mt-0.5">{error}</p>
        </div>
      )}

      {result && (
        <div className={`mt-3 p-3 rounded-xl border space-y-2 text-xs ${palette.isDark ? 'bg-[#12071b]' : 'bg-white'} ${palette.cardBorder}`}>
          <div className={`flex items-center justify-between text-xs font-mono border-b pb-2 ${palette.modalDivider}`}>
            <span className={`flex items-center gap-1.5 font-bold ${palette.isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>HTTP {result.status} OK</span>
            </span>
            <span className={`${palette.cardMuted} tabular-nums`}>
              RTT: <strong className={palette.cardTitle}>{result.responseTimeMs} ms</strong>
            </span>
          </div>
          <div className={`grid grid-cols-2 gap-2 text-[11px] ${palette.cardBody}`}>
            <div>
              <span className={`${palette.cardMuted} block`}>Proxied By</span>
              <span className={`font-mono font-semibold ${palette.accentText}`}>{result.proxiedBy}</span>
            </div>
            <div>
              <span className={`${palette.cardMuted} block`}>Target / Exit</span>
              <span className={`font-mono font-semibold truncate block ${palette.isDark ? 'text-emerald-300' : 'text-emerald-600'}`}>{result.exitIp}</span>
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
