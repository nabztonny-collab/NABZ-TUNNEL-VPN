import React, { useState } from 'react';
import { X, Wifi, Share2, Copy, Check, Shield, Smartphone, Laptop, Apple } from 'lucide-react';
import { HotshareConfig } from '../types/vpn';

interface HotshareModalProps {
  isOpen: boolean;
  onClose: () => void;
  isVpnConnected: boolean;
}

export const HotshareModal: React.FC<HotshareModalProps> = ({
  isOpen,
  onClose,
  isVpnConnected,
}) => {
  const [config, setConfig] = useState<HotshareConfig>({
    enabled: false,
    localIp: '192.168.43.1',
    port: 8080,
    authEnabled: false,
    socks5Port: 1080,
    connectedClients: 0,
  });

  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const toggleHotshare = () => {
    setConfig((prev) => ({
      ...prev,
      enabled: !prev.enabled,
      connectedClients: !prev.enabled ? 1 : 0,
    }));
  };

  const copyConfigString = () => {
    navigator.clipboard.writeText(`${config.localIp}:${config.port}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-3xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 dark:bg-[#13151f] dark:text-white dark:border-slate-800">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#181b28]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">Hotshare Proxy Tether</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Share VPN connection over WiFi Hotspot</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 dark:hover:bg-slate-800 dark:hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          
          {/* Status Switcher */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-500/10 via-purple-500/10 to-pink-500/10 border border-blue-500/20 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                config.enabled ? 'bg-emerald-500 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-500'
              }`}>
                <Wifi className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm">
                  Hotshare Server {config.enabled ? 'ACTIVE' : 'OFFLINE'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {config.enabled ? `${config.connectedClients} device connected` : 'Turn ON to share with Apple / PC'}
                </p>
              </div>
            </div>

            <button
              onClick={toggleHotshare}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm ${
                config.enabled
                  ? 'bg-red-500 hover:bg-red-600 text-white'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              }`}
            >
              {config.enabled ? 'Stop Server' : 'Start Server'}
            </button>
          </div>

          {!isVpnConnected && (
            <div className="text-xs p-3 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 flex items-center gap-2">
              <Shield className="w-4 h-4 shrink-0 text-amber-500" />
              <span>
                Tip: Connect NABZ Tunnel VPN first so shared devices get zero-rated tunneled traffic.
              </span>
            </div>
          )}

          {/* Proxy Addresses */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1a1e2d] border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 font-semibold uppercase block">HTTP Proxy Port</span>
              <span className="font-mono text-base font-bold text-slate-900 dark:text-white">8080</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1a1e2d] border border-slate-200 dark:border-slate-800">
              <span className="text-[10px] text-slate-400 font-semibold uppercase block">SOCKS5 Port</span>
              <span className="font-mono text-base font-bold text-slate-900 dark:text-white">1080</span>
            </div>
          </div>

          {/* Proxy IP Address card */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#1a1e2d] border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <div>
              <span className="text-[10px] text-slate-400 font-semibold uppercase block">Tether Gateway IP</span>
              <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">192.168.43.1</span>
            </div>

            <button
              onClick={copyConfigString}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-pink-600 flex items-center gap-1 font-semibold transition"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Device Setup Guides */}
          <div className="space-y-2.5 text-xs">
            <h4 className="font-bold text-slate-700 dark:text-slate-300">How to Connect Devices:</h4>

            {/* Apple iPhone guide */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 bg-white dark:bg-[#171926]">
              <div className="flex items-center gap-2 font-bold text-pink-600 dark:text-pink-400">
                <Apple className="w-4 h-4" />
                <span>Apple iPhone / iPad / Mac</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed text-[11px]">
                1. Connect iPhone to this Android phone's Personal Hotspot.<br />
                2. In iPhone Settings &gt; Wi-Fi &gt; tap (i) &gt; Configure Proxy &gt; Manual.<br />
                3. Server: <strong className="font-mono text-slate-900 dark:text-white">192.168.43.1</strong> &bull; Port: <strong className="font-mono text-slate-900 dark:text-white">8080</strong>.<br />
                4. Tap Save. All iPhone apps and Safari now bypass restrictions!
              </p>
            </div>

            {/* Laptop / Windows / Mac guide */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 bg-white dark:bg-[#171926]">
              <div className="flex items-center gap-2 font-bold text-indigo-600 dark:text-indigo-400">
                <Laptop className="w-4 h-4" />
                <span>PC & Laptop Browser Proxy</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed text-[11px]">
                Set Windows/Mac Network Settings &gt; Manual Proxy &gt; Address: 192.168.43.1, Port: 8080.
              </p>
            </div>

            {/* Android secondary phone */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 bg-white dark:bg-[#171926]">
              <div className="flex items-center gap-2 font-bold text-emerald-600 dark:text-emerald-400">
                <Smartphone className="w-4 h-4" />
                <span>Second Android Phone</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed text-[11px]">
                Wi-Fi &gt; Long press Network &gt; Modify Network &gt; Advanced &gt; Proxy Manual.
              </p>
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#181b28] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs shadow-md transition"
          >
            Close Hotshare
          </button>
        </div>
      </div>
    </div>
  );
};
