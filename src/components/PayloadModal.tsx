import React, { useState } from 'react';
import { X, Network, Lock, Check, Edit3, ShieldCheck } from 'lucide-react';
import { NetworkPayload } from '../types/vpn';
import { NETWORK_PAYLOADS_DATA } from '../data/vpnData';

interface PayloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPayload: NetworkPayload;
  onSelectPayload: (payload: NetworkPayload) => void;
}

export const PayloadModal: React.FC<PayloadModalProps> = ({
  isOpen,
  onClose,
  selectedPayload,
  onSelectPayload,
}) => {
  const [customSni, setCustomSni] = useState(selectedPayload.sniBugHost || 'kyc.airtel.co.ug');
  const [customHeader, setCustomHeader] = useState(selectedPayload.payloadHeader || '');
  const [isEditingCustom, setIsEditingCustom] = useState(selectedPayload.id === 'custom-sni-payload');

  if (!isOpen) return null;

  const handleSelect = (payload: NetworkPayload) => {
    if (payload.id === 'custom-sni-payload') {
      setIsEditingCustom(true);
    } else {
      setIsEditingCustom(false);
      onSelectPayload(payload);
      onClose();
    }
  };

  const handleApplyCustom = () => {
    const updatedCustom: NetworkPayload = {
      id: 'custom-sni-payload',
      name: 'Custom SNI / Bug Host (Active)',
      operator: 'User Custom',
      country: 'Custom',
      iconType: 'custom',
      description: `SNI: ${customSni}`,
      sniBugHost: customSni,
      payloadHeader: customHeader,
      protocol: 'Hysteria Http',
      recommendedPort: 443,
    };
    onSelectPayload(updatedCustom);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-2xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 dark:bg-[#151722] dark:text-white dark:border-slate-800">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#1a1d2b]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center text-pink-600 dark:text-pink-400">
              <Network className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">Network / Tweaks Payload</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Carrier zero-rate and bypass methods</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 dark:hover:bg-slate-800 dark:hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* KYC notice banner (matching screenshot text) */}
        <div className="bg-gradient-to-r from-amber-500/15 via-pink-500/15 to-purple-500/15 border-b border-amber-500/20 px-4 py-2.5 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
          <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
          <span>
            <strong>Airtel & MTN Users:</strong> KYC activation ensures your VPN remains unthrottled on high-speed CDN routes.
          </span>
        </div>

        {/* Payload List or Custom Editor */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {!isEditingCustom ? (
            NETWORK_PAYLOADS_DATA.map((payload) => {
              const isSelected = selectedPayload.id === payload.id;
              return (
                <button
                  key={payload.id}
                  onClick={() => handleSelect(payload)}
                  className={`w-full flex items-start justify-between p-3.5 rounded-xl transition text-left ${
                    isSelected
                      ? 'bg-pink-50 dark:bg-pink-950/30 border border-pink-300 dark:border-pink-800/70 shadow-sm'
                      : 'hover:bg-slate-50 dark:hover:bg-[#1a1d2b] border border-slate-200/60 dark:border-slate-800/80'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                      payload.iconType === 'airtel'
                        ? 'bg-red-500 text-white shadow-sm'
                        : payload.iconType === 'mtn'
                        ? 'bg-amber-400 text-slate-900 font-black'
                        : payload.iconType === 'safaricom'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-indigo-600 text-white'
                    }`}>
                      {payload.iconType === 'airtel' && 'airtel'}
                      {payload.iconType === 'mtn' && 'MTN'}
                      {payload.iconType === 'safaricom' && 'SAF'}
                      {payload.iconType === 'cloud' && 'VPN'}
                      {payload.iconType === 'custom' && 'SNI'}
                    </div>

                    <div className="pr-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white leading-tight">
                          {payload.name}
                        </span>
                        {payload.requiresKYC && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.2 rounded">
                            <Lock className="w-2.5 h-2.5" />
                            KYC
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                        {payload.description}
                      </p>

                      <div className="flex items-center gap-2 mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono bg-slate-100 dark:bg-[#202436] px-1.5 py-0.5 rounded">
                          {payload.protocol}
                        </span>
                        <span>•</span>
                        <span className="font-mono">SNI: {payload.sniBugHost}</span>
                      </div>
                    </div>
                  </div>

                  <div className={`w-6 h-6 rounded-full flex items-center justify-center border transition mt-0.5 shrink-0 ${
                    isSelected
                      ? 'bg-pink-600 border-pink-600 text-white'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}>
                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </div>
                </button>
              );
            })
          ) : (
            <div className="p-2 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                  <span className="font-bold text-sm">Custom Bug Host & Header</span>
                </div>
                <button
                  onClick={() => setIsEditingCustom(false)}
                  className="text-xs text-pink-600 dark:text-pink-400 hover:underline"
                >
                  Back to List
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  SNI / Bug Host (Front Domain)
                </label>
                <input
                  type="text"
                  value={customSni}
                  onChange={(e) => setCustomSni(e.target.value)}
                  placeholder="e.g. kyc.airtel.co.ug or pulse.mtn.co.ug"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1c1f30] text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-pink-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Zero-rated host or free CDN reverse-proxy used to bypass ISP billing firewalls.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  HTTP Injection Payload Header
                </label>
                <textarea
                  rows={4}
                  value={customHeader}
                  onChange={(e) => setCustomHeader(e.target.value)}
                  placeholder="GET / HTTP/1.1[crlf]Host: [host][crlf]Upgrade: websocket[crlf]Connection: Upgrade[crlf][crlf]"
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1c1f30] text-slate-900 dark:text-white focus:ring-2 focus:ring-pink-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  onClick={() => setIsEditingCustom(false)}
                  className="flex-1 py-2 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  onClick={handleApplyCustom}
                  className="flex-1 py-2 text-xs font-bold rounded-xl bg-pink-600 hover:bg-pink-700 text-white shadow-sm"
                >
                  Save & Apply Custom SNI
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#1a1d2b] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Config Version: 19.0.67</span>
          <button
            onClick={() => setIsEditingCustom(!isEditingCustom)}
            className="text-pink-600 dark:text-pink-400 hover:underline font-semibold flex items-center gap-1"
          >
            <Edit3 className="w-3 h-3" />
            {isEditingCustom ? 'Show Presets' : 'Custom Bug Host'}
          </button>
        </div>
      </div>
    </div>
  );
};
