import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Download, Smartphone, Apple, X } from 'lucide-react';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white px-2.5 py-1 text-[11px] font-bold transition cursor-pointer"
        title="Install NABZ TUNNEL VPN App"
      >
        <Download className="w-3 h-3" />
        <span>Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white px-2.5 py-1 text-[11px] font-bold transition cursor-pointer"
        >
          <Apple className="w-3 h-3 fill-current" />
          <span>iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-slate-900 p-5 shadow-2xl text-white border border-slate-700">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-pink-600/20 border border-pink-500/40 flex items-center justify-center text-pink-400">
                    <Apple className="w-4 h-4 fill-current" />
                  </div>
                  <h3 className="text-base font-bold">Install on iPhone / iPad</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-4 space-y-2.5 text-xs text-slate-300">
                <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700">
                  <span className="w-6 h-6 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0">1</span>
                  <span>Tap the <strong>Share</strong> icon in the Safari toolbar.</span>
                </div>
                <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700">
                  <span className="w-6 h-6 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0">2</span>
                  <span>Select <strong>Add to Home Screen</strong>.</span>
                </div>
                <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700">
                  <span className="w-6 h-6 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0">3</span>
                  <span>Tap <strong>Add</strong> to launch NABZ TUNNEL VPN in standalone mode.</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl bg-pink-600 hover:bg-pink-700 py-2.5 text-xs font-bold text-white transition cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setShowIOSGuide(true)}
      className="flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer"
      title="Install as Standalone App"
    >
      <Smartphone className="w-3 h-3" />
      <span>App</span>
    </button>
  );
};
