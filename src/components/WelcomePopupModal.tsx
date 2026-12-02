import React from 'react';
import { Lock, Gauge, Zap, Shield, Rocket, Star } from 'lucide-react';

interface WelcomePopupModalProps {
  isOpen: boolean;
  onClose: () => void;
  version: string;
}

export const WelcomePopupModal: React.FC<WelcomePopupModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-[240px] rounded-2xl overflow-hidden bg-white text-slate-900 border border-cyan-300/80 shadow-2xl">
        {/* Compact Navy Hero Section */}
        <div className="relative bg-gradient-to-b from-[#06133a] via-[#0a236b] to-[#0f348a] px-2.5 pt-2 pb-1.5 text-center text-white overflow-hidden">
          <div className="flex items-center justify-between gap-1.5 relative z-10">
            {/* Left Tilted Badge */}
            <div className="-rotate-6 w-11 rounded-lg bg-[#0b1f5c]/90 border border-cyan-300/40 px-1 py-1 flex flex-col items-center shadow-sm">
              <div className="w-4 h-4 rounded-full bg-white overflow-hidden border border-white/80 mb-0.5">
                <img
                  src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
                  alt="NABZ"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="text-[5px] font-extrabold leading-none tracking-tight text-white uppercase">
                NABZ VPN
              </span>
            </div>

            {/* Center Emblem */}
            <div className="w-11 h-11 rounded-full bg-white border-2 border-white ring-1 ring-cyan-300/80 shadow-md overflow-hidden shrink-0">
              <img
                src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
                alt="NABZ TUNNEL VPN"
                className="w-full h-full object-cover"
              />
            </div>

            {/* Right Lock Badge */}
            <div className="w-11 rounded-lg bg-[#0d276b]/90 border border-cyan-300/40 px-1 py-1 flex flex-col items-center justify-center shadow-sm">
              <Lock className="w-3 h-3 text-cyan-200 mb-0.5" />
              <span className="text-[7px] font-extrabold tracking-wider text-white leading-none">
                VPN
              </span>
            </div>
          </div>

          <div className="mt-1.5 rounded-md bg-gradient-to-r from-[#1e3a8a]/90 via-[#3b2f8f]/90 to-[#1e3a8a]/90 border border-white/25 py-0.5 px-2 shadow-inner">
            <span className="text-xs font-black italic tracking-wide text-white">
              NABZ TUNNEL <span className="text-cyan-300">VPN</span>
            </span>
          </div>

          <p className="text-[8.5px] text-cyan-100 font-semibold mt-0.5 tracking-wide leading-none">
            Connect &bull; Browse &bull; Enjoy
          </p>
        </div>

        {/* Compact White Body */}
        <div className="px-2.5 pt-1.5 pb-2 text-center space-y-1">
          <div>
            <h3 className="text-sm font-extrabold text-[#0b1d51] leading-tight">👋 Welcome!</h3>
            <p className="text-[9.5px] font-bold text-[#0b1d51] leading-tight">
              Dear Valued User,
            </p>
          </div>

          <div className="flex items-center justify-center gap-1.5 text-[9.5px] font-extrabold text-[#0b1d51]">
            <span>ENSURE YOU&apos;RE</span>
            <span className="px-2 py-0.5 rounded-full bg-[#ef233c] text-white text-[8.5px] font-extrabold tracking-wide leading-none">
              UP TO DATE
            </span>
          </div>

          <div className="rounded-full bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] text-white py-1 px-2 flex items-center justify-center gap-1 text-[9.5px] font-bold italic shadow-xs">
            <Gauge className="w-3 h-3 shrink-0 text-cyan-200" />
            <span>super fast better performance!</span>
          </div>

          <div className="flex items-center gap-1.5 text-slate-300">
            <div className="flex-1 h-px bg-slate-200" />
            <Star className="w-2.5 h-2.5 text-[#0b1d51] fill-current" />
            <div className="flex-1 h-px bg-slate-200" />
          </div>

          <div className="grid grid-cols-3 gap-1">
            <div className="flex flex-col items-center">
              <div className="w-6 h-6 rounded-full bg-[#0ea5e9] text-white flex items-center justify-center shadow-xs mb-0.5">
                <Zap className="w-3 h-3 fill-current" />
              </div>
              <span className="text-[8.5px] font-bold text-[#0b1d51] leading-[1.1]">
                Faster Connection
              </span>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-6 h-6 rounded-full bg-[#2563eb] text-white flex items-center justify-center shadow-xs mb-0.5">
                <Shield className="w-3 h-3 fill-current" />
              </div>
              <span className="text-[8.5px] font-bold text-[#0b1d51] leading-[1.1]">
                More Security
              </span>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-6 h-6 rounded-full bg-[#8b5cf6] text-white flex items-center justify-center shadow-xs mb-0.5">
                <Rocket className="w-3 h-3" />
              </div>
              <span className="text-[8.5px] font-bold text-[#0b1d51] leading-[1.1]">
                Smoother Browsing
              </span>
            </div>
          </div>

          <div className="rounded-lg bg-[#0a1b4d] text-white py-1 px-2 shadow-inner">
            <p className="text-[8.5px] font-semibold leading-tight">
              Thank you for using NABZ Tunnel VPN.
            </p>
            <p className="text-[8.5px] font-extrabold tracking-wide text-cyan-100 leading-tight">
              Developed By : NABZ TECHNOLOGIES
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="mx-auto mt-0.5 px-6 py-1 rounded-full bg-gradient-to-r from-[#38bdf8] via-[#6366f1] to-[#a855f7] hover:opacity-95 text-white font-extrabold text-[11px] tracking-wide shadow-md transition active:scale-95 cursor-pointer"
          >
            OKAY &gt;&gt;
          </button>
        </div>
      </div>
    </div>
  );
};
