import React, { useState } from 'react';
import { X, Check, Lock } from 'lucide-react';
import type { NetworkPayload } from '../types/vpn';
import { OperatorIcon } from './OperatorIcon';

interface PayloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPayload: NetworkPayload;
  payloads: NetworkPayload[];
  onSelectPayload: (payload: NetworkPayload) => void;
  isLocked?: boolean;
}

export const PayloadModal: React.FC<PayloadModalProps> = ({
  isOpen,
  onClose,
  selectedPayload,
  payloads,
  onSelectPayload,
  isLocked = false,
}) => {
  const [customHost, setCustomHost] = useState(
    selectedPayload.sniBugHost || 'security.cloudflare-dns.com'
  );
  const [customDnsIp, setCustomDnsIp] = useState(selectedPayload.dnsIp || '1.1.1.2');
  const [customStrict, setCustomStrict] = useState(selectedPayload.strictEncryptedDns ?? true);

  if (!isOpen) return null;

  const handleApplyCustom = (base: NetworkPayload) => {
    if (isLocked) return;
    onSelectPayload({
      ...base,
      sniBugHost: customHost.trim() || 'security.cloudflare-dns.com',
      dnsIp: customDnsIp.trim() || '1.1.1.2',
      strictEncryptedDns: customStrict,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[82vh] flex flex-col rounded-xl bg-white text-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {isLocked && (
          <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs font-bold text-amber-800">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>VPN is connected. Disconnect before switching services.</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
          {payloads.map((pld) => {
            const isSelected = pld.id === selectedPayload.id;
            const isCustom = pld.id === 'custom-dns-profile';

            return (
              <div
                key={pld.id}
                className={`rounded-lg transition ${
                  isLocked && isSelected
                    ? 'bg-emerald-50/70'
                    : isSelected
                    ? 'bg-pink-50/70'
                    : ''
                }`}
              >
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() => {
                    if (isLocked) return;
                    onSelectPayload(pld);
                    if (!isCustom) onClose();
                  }}
                  className={`w-full px-3 py-3 flex items-center justify-between gap-3 text-left rounded-lg transition ${
                    isLocked
                      ? isSelected
                        ? 'cursor-not-allowed'
                        : 'opacity-50 cursor-not-allowed'
                      : 'hover:bg-slate-50 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <OperatorIcon kind={pld.iconType} sizeClass="w-10 h-10" />
                    <div className="min-w-0">
                      <div className="font-extrabold text-[15px] text-slate-900 truncate">
                        {pld.name}
                      </div>
                      <div className="text-xs font-bold text-[#15803d] leading-snug mt-0.5">
                        {pld.description}
                      </div>
                    </div>
                  </div>
                  {isSelected ? (
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : isLocked ? (
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : null}
                </button>

                {isCustom && isSelected && !isLocked && (
                  <div className="px-3 pb-3 pt-1 space-y-2 border-t border-slate-100">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-1">
                          SNI / DoH Host
                        </label>
                        <input
                          type="text"
                          value={customHost}
                          onChange={(e) => setCustomHost(e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-300 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-1">
                          Resolver IP
                        </label>
                        <input
                          type="text"
                          value={customDnsIp}
                          onChange={(e) => setCustomDnsIp(e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-300 font-mono text-xs"
                        />
                      </div>
                    </div>
                    <label className="flex items-center justify-between text-[11px] text-slate-700 cursor-pointer">
                      <span className="flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-emerald-600" />
                        <span>Strict Encrypted DNS</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={customStrict}
                        onChange={(e) => setCustomStrict(e.target.checked)}
                        className="accent-pink-600"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleApplyCustom(pld)}
                      className="w-full py-2 rounded-lg bg-[#e6007a] hover:opacity-95 text-white font-bold text-xs cursor-pointer"
                    >
                      Save Custom Endpoint
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="px-3 py-2 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Payload List"
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg hover:bg-slate-200 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>
    </div>
  );
};
