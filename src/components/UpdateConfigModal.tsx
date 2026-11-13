import React, { useState } from 'react';
import { X, RefreshCw, CheckCircle, ArrowDownCircle, ShieldCheck, AlertCircle } from 'lucide-react';

interface UpdateConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentVersion: string;
  onUpdateSuccess: (newVersion: string) => void;
}

export const UpdateConfigModal: React.FC<UpdateConfigModalProps> = ({
  isOpen,
  onClose,
  currentVersion,
  onUpdateSuccess,
}) => {
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<'idle' | 'updating' | 'updated' | 'error'>('idle');
  const [nodeStats, setNodeStats] = useState<{ online: number; total: number } | null>(null);
  const [latestVer, setLatestVer] = useState<string>('19.0.68');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCheckUpdate = async () => {
    setChecking(true);
    setStatus('updating');
    setErrorMsg(null);

    try {
      const res = await fetch('/api/config/check', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const nextVer = data.latestVersion || '19.0.68';
      setLatestVer(nextVer);
      setNodeStats({
        online: Number(data.onlineNodes ?? 0),
        total: Number(data.totalNodes ?? 0),
      });
      setStatus('updated');
      onUpdateSuccess(nextVer);
    } catch (err: any) {
      setStatus('error');
      setErrorMsg(err?.message || 'Unable to reach Nabz Cloud config server.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-sm flex flex-col rounded-3xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 dark:bg-[#13151f] dark:text-white dark:border-slate-800">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#181b28]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center text-pink-600 dark:text-pink-400">
              <ArrowDownCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">Config Update</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Check Nabz Cloud for latest tweaks</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 dark:hover:bg-slate-800 dark:hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-tr from-pink-500 to-indigo-600 flex items-center justify-center text-white shadow-lg">
            <RefreshCw className={`w-8 h-8 ${checking ? 'animate-spin' : ''}`} />
          </div>

          <div>
            <div className="text-sm font-semibold text-slate-500">Current Local Version:</div>
            <div className="text-xl font-black font-mono tracking-wider text-pink-600 dark:text-pink-400">
              v{currentVersion}
            </div>
          </div>

          {status === 'updated' ? (
            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
              <div className="font-bold flex items-center justify-center gap-1.5">
                <CheckCircle className="w-4 h-4 text-emerald-500" />
                <span>Config Updated to v{latestVer}!</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {nodeStats
                  ? `${nodeStats.online}/${nodeStats.total} gateway endpoints verified reachable via live TCP probe.`
                  : 'Latest SNI bug host rules and endpoints synced.'}
              </p>
            </div>
          ) : status === 'error' ? (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-300 flex items-center justify-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Updates probe live VPN gateway reachability and sync zero-rate payload tweaks for Airtel Uganda, MTN UG, and Safaricom KE.
            </p>
          )}

          <button
            onClick={handleCheckUpdate}
            disabled={checking || status === 'updated'}
            className="w-full py-3 px-4 rounded-xl bg-pink-600 hover:bg-pink-700 disabled:opacity-60 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Probing Cloud & Gateways...' : status === 'updated' ? 'Up to Date' : 'Check for Online Updates'}</span>
          </button>

          <a
            href="/api/download/android-source"
            download="nabz-vpn-android-source.zip"
            className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs transition flex items-center justify-center gap-2"
          >
            <ArrowDownCircle className="w-4 h-4 text-emerald-500" />
            <span>Download Android Studio Project (v{currentVersion})</span>
          </a>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>Open in Android Studio to compile signed .APK</span>
          </div>
        </div>

      </div>
    </div>
  );
};
