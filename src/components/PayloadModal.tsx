import React, { useState } from 'react';
import { X, Check, Lock } from 'lucide-react';
import type { AppTheme, NetworkPayload } from '../types/vpn';
import { OperatorIcon } from './OperatorIcon';
import { getThemePalette } from '../utils/theme';

interface PayloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPayload: NetworkPayload;
  payloads: NetworkPayload[];
  onSelectPayload: (payload: NetworkPayload) => void;
  isLocked?: boolean;
  theme?: AppTheme;
}

export const PayloadModal: React.FC<PayloadModalProps> = ({
  isOpen,
  onClose,
  selectedPayload,
  payloads,
  onSelectPayload,
  isLocked = false,
  theme = 'magenta',
}) => {
  const palette = getThemePalette(theme);
  const [customHost, setCustomHost] = useState('');
  const [customDnsIp, setCustomDnsIp] = useState('');
  const [customStrict, setCustomStrict] = useState(selectedPayload.strictEncryptedDns ?? true);

  if (!isOpen) return null;

  const handleApplyCustom = (base: NetworkPayload) => {
    if (isLocked) return;
    onSelectPayload({
      ...base,
      sniBugHost: customHost.trim() || base.sniBugHost || 'edge.nabz-shield.net',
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
        className={`w-full max-w-md max-h-[82vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden ${palette.modalSurface}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`px-4 py-3 ${palette.modalHeaderGradient} text-white flex items-center justify-between gap-2 shrink-0`}>
          <div>
            <h2 className="text-sm font-black tracking-tight">Select Service Profile</h2>
            <p className="text-[11px] font-semibold text-white/80">Encrypted DNS &amp; Network Profiles</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Payload List"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isLocked && (
          <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs font-bold text-amber-800">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>VPN is connected. Disconnect before switching services.</span>
          </div>
        )}

        <div className={`flex-1 overflow-y-auto divide-y ${palette.isDark ? 'divide-purple-900/50' : 'divide-slate-100'} p-2`}>
          {payloads.map((pld) => {
            const isSelected = pld.id === selectedPayload.id;
            const isCustom = pld.id === 'custom-dns-profile';

            return (
              <div
                key={pld.id}
                className={`rounded-lg transition ${
                  isLocked && isSelected
                    ? palette.isDark ? 'bg-emerald-950/60' : 'bg-emerald-50/70'
                    : isSelected
                    ? palette.cardSelectedBg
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
                      : palette.isDark ? 'hover:bg-purple-950/50 cursor-pointer' : 'hover:bg-slate-50 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <OperatorIcon kind={pld.iconType} sizeClass="w-10 h-10" />
                    <div className="min-w-0">
                      <div className={`font-extrabold text-[15px] ${palette.cardTitle} truncate`}>
                        {pld.name}
                      </div>
                      <div className={`text-xs font-bold ${palette.isDark ? 'text-emerald-300' : 'text-[#15803d]'} leading-snug mt-0.5`}>
                        {pld.description}
                      </div>
                    </div>
                  </div>
                  {isSelected ? (
                    <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : isLocked ? (
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : null}
                </button>

                {isCustom && isSelected && !isLocked && (
                  <div className={`px-3 pb-3 pt-1 space-y-2 border-t ${palette.modalDivider}`}>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={`text-[10px] ${palette.cardMuted} block mb-1`}>
                          SNI / DoH Host
                        </label>
                        <input
                          type="text"
                          value={customHost}
                          onChange={(e) => setCustomHost(e.target.value)}
                          className={`w-full px-2 py-1.5 rounded-lg border ${palette.isDark ? 'bg-[#12071b] text-white' : 'bg-white text-slate-900'} ${palette.cardBorder} font-mono text-xs`}
                        />
                      </div>
                      <div>
                        <label className={`text-[10px] ${palette.cardMuted} block mb-1`}>
                          Resolver IP
                        </label>
                        <input
                          type="text"
                          value={customDnsIp}
                          onChange={(e) => setCustomDnsIp(e.target.value)}
                          className={`w-full px-2 py-1.5 rounded-lg border ${palette.isDark ? 'bg-[#12071b] text-white' : 'bg-white text-slate-900'} ${palette.cardBorder} font-mono text-xs`}
                        />
                      </div>
                    </div>
                    <label className={`flex items-center justify-between text-[11px] ${palette.cardBody} cursor-pointer`}>
                      <span className="flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-emerald-500" />
                        <span>Strict Encrypted DNS</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={customStrict}
                        onChange={(e) => setCustomStrict(e.target.checked)}
                        className={palette.checkboxAccent}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleApplyCustom(pld)}
                      className={`w-full py-2 rounded-lg ${palette.primaryButtonSolid} hover:opacity-95 text-white font-bold text-xs cursor-pointer`}
                    >
                      Save Custom Endpoint
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className={`px-3 py-2 border-t ${palette.modalDivider} ${palette.modalSubBg} flex justify-end`}>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Payload List"
            className={`inline-flex items-center gap-1 text-xs font-bold ${palette.cardBody} px-2.5 py-1 rounded-lg hover:bg-black/10 transition cursor-pointer`}
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>
    </div>
  );
};
