import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Download, Smartphone, Apple, X } from 'lucide-react';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // If already running as an installed PWA, hide
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    return (
      <button
        onClick={install}
        className="flex items-center gap-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white px-3 py-1 text-xs font-bold shadow-sm backdrop-blur-md transition"
        title="Install NABZ Tunnel App"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  // iOS Safari flow
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white px-3 py-1 text-xs font-bold shadow-sm backdrop-blur-md transition"
        >
          <Apple className="w-3.5 h-3.5 fill-current" />
          <span>Install iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl dark:bg-[#151722] text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center text-pink-600">
                    <Apple className="w-4 h-4 fill-current" />
                  </div>
                  <h3 className="text-base font-bold">Install on iPhone / iPad</h3>
                </div>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-4 space-y-3 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#1a1e2d]">
                  <span className="w-6 h-6 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0">1</span>
                  <span>Tap the <strong>Share button</strong> (box with upward arrow) in the Safari toolbar at the bottom.</span>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#1a1e2d]">
                  <span className="w-6 h-6 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0">2</span>
                  <span>Scroll down and select <strong>Add to Home Screen</strong>.</span>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#1a1e2d]">
                  <span className="w-6 h-6 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0">3</span>
                  <span>Tap <strong>Add</strong>. NABZ Tunnel launches directly in fullscreen native mode!</span>
                </div>
              </div>

              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-pink-600 py-2.5 text-xs font-bold text-white hover:bg-pink-700 shadow-md transition"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Ambient Fallback button for desktop or non-detected
  return (
    <button
      onClick={() => setShowIOSGuide(true)}
      className="flex items-center gap-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white px-2.5 py-1 text-xs font-bold shadow-sm backdrop-blur-md transition"
      title="Add to Home Screen / Mobile"
    >
      <Smartphone className="w-3.5 h-3.5" />
      <span>Install PWA</span>
    </button>
  );
};
