import React, { useState } from 'react';
import { X, ShieldCheck, Terminal, Trash2, CheckCircle2, Globe, Activity } from 'lucide-react';
import { ConnectionLog } from '../types/vpn';
import { TunnelProxyBrowser } from './TunnelProxyBrowser';

interface PrivacyLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
  logs: ConnectionLog[];
  onClearLogs: () => void;
  isVpnConnected: boolean;
  currentIp: string;
  activeNodeName?: string;
  sessionId?: string | null;
}

export const PrivacyLogsModal: React.FC<PrivacyLogsModalProps> = ({
  isOpen,
  onClose,
  logs,
  onClearLogs,
  isVpnConnected,
  currentIp,
  activeNodeName = 'Nabz Gateway',
  sessionId = null,
}) => {
  const [activeTab, setActiveTab] = useState<'logs' | 'privacy' | 'tunnel'>('logs');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-3xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 dark:bg-[#13151f] dark:text-white dark:border-slate-800">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#181b28]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">Privacy &amp; Logs</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Tunnel diagnostics, logs &amp; live proxy</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 dark:hover:bg-slate-800 dark:hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Buttons */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#181c2c] p-1 gap-1 text-xs">
          <button
            onClick={() => setActiveTab('logs')}
            className={`flex-1 py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1 transition ${
              activeTab === 'logs'
                ? 'bg-white dark:bg-[#202538] text-pink-600 dark:text-pink-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Logs ({logs.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('tunnel')}
            className={`flex-1 py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1 transition ${
              activeTab === 'tunnel'
                ? 'bg-white dark:bg-[#202538] text-pink-600 dark:text-pink-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Web Tunnel</span>
          </button>
          <button
            onClick={() => setActiveTab('privacy')}
            className={`flex-1 py-1.5 rounded-lg font-semibold flex items-center justify-center gap-1 transition ${
              activeTab === 'privacy'
                ? 'bg-white dark:bg-[#202538] text-pink-600 dark:text-pink-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Security</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {activeTab === 'logs' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs pb-1">
                <span className="text-slate-500">Live Handshake Console:</span>
                <button
                  onClick={onClearLogs}
                  className="flex items-center gap-1 text-red-500 hover:text-red-600 font-medium"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>

              <div className="bg-[#0b0e14] rounded-2xl p-3 font-mono text-xs text-slate-300 space-y-1.5 max-h-[360px] overflow-y-auto border border-slate-800 shadow-inner">
                {logs.length === 0 ? (
                  <div className="text-slate-500 py-6 text-center italic">
                    No active logs. Tap START on the main screen to initiate tunnel handshake.
                  </div>
                ) : (
                  logs.map((log) => (
                    <div key={log.id} className="leading-relaxed flex items-start gap-2">
                      <span className="text-slate-500 shrink-0 text-[10px] select-none">
                        [{log.timestamp}]
                      </span>
                      <span className={`break-all ${
                        log.level === 'success'
                          ? 'text-emerald-400 font-bold'
                          : log.level === 'warn'
                          ? 'text-amber-400'
                          : log.level === 'error'
                          ? 'text-red-400 font-bold'
                          : 'text-slate-300'
                      }`}>
                        {log.message}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : activeTab === 'tunnel' ? (
            <div className="-mt-3">
              <TunnelProxyBrowser
                isConnected={isVpnConnected}
                activeNodeIp={currentIp}
                activeNodeName={activeNodeName}
                sessionId={sessionId}
              />
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#1a1e2d] border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                    <span className="font-bold">Tunnel Virtual IP</span>
                  </div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {currentIp}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-500" />
                    <span>Tunnel Status</span>
                  </div>
                  <span className={`font-semibold ${isVpnConnected ? 'text-emerald-500' : 'text-slate-400'}`}>
                    {isVpnConnected ? 'Encrypted (AES-256)' : 'Disconnected'}
                  </span>
                </div>
              </div>

              {/* Security Badges */}
              <div className="space-y-2">
                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white dark:bg-[#171a27] border border-slate-200 dark:border-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <div>
                    <span className="font-bold block text-slate-900 dark:text-white">Zero Log Policy</span>
                    <span className="text-slate-500 text-[11px]">No browsing history or payload headers stored on server.</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white dark:bg-[#171a27] border border-slate-200 dark:border-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <div>
                    <span className="font-bold block text-slate-900 dark:text-white">DNS Leak Protection (DoH)</span>
                    <span className="text-slate-500 text-[11px]">Queries routed exclusively through 1.1.1.1 encrypted resolvers.</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white dark:bg-[#171a27] border border-slate-200 dark:border-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <div>
                    <span className="font-bold block text-slate-900 dark:text-white">Anti-Deep Packet Inspection</span>
                    <span className="text-slate-500 text-[11px]">Hysteria HTTP obfuscates ISP deep packet filters.</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#181b28] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white font-semibold text-xs hover:bg-slate-300 dark:hover:bg-slate-600 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
