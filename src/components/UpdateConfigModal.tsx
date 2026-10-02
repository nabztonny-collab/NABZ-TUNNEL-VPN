import React, { useState } from 'react';
import { X, RefreshCw, CheckCircle, ArrowDownCircle, ShieldCheck } from 'lucide-react';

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
  const [status, setStatus] = useState<'idle' | 'updating' | 'updated'>('idle');

  if (!isOpen) return null;

  const handleCheckUpdate = () => {
    setChecking(true);
    setStatus('updating');

    setTimeout(() => {
      setChecking(false);
      setStatus('updated');
      onUpdateSuccess('19.0.68');
    }, 1500);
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
                <span>Config Updated to v19.0.68!</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                10 Fresh Uganda &amp; Global CDN IPs + updated SNI bug hosts downloaded.
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Updates include zero-rate payload tweaks for Airtel Uganda, MTN UG, Safaricom KE, and new high-speed Hysteria 2 servers.
            </p>
          )}

          <button
            onClick={handleCheckUpdate}
            disabled={checking || status === 'updated'}
            className="w-full py-3 px-4 rounded-xl bg-pink-600 hover:bg-pink-700 disabled:opacity-60 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Downloading Updates...' : status === 'updated' ? 'Up to Date' : 'Check for Online Updates'}</span>
          </button>

          <a
            href="/api/download/apk"
            download="nabz-tunnel-vpn-v19.0.67.apk"
            className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs transition flex items-center justify-center gap-2"
          >
            <ArrowDownCircle className="w-4 h-4 text-emerald-500" />
            <span>Download APK Package (v{currentVersion})</span>
          </a>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>Nabz Technologies Verified Cloud Server</span>
          </div>
        </div>

      </div>
    </div>
  );
};
