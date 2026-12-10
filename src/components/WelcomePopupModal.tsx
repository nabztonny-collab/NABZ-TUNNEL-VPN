import React from 'react';
import { Lock, Gauge, Zap, Shield, Rocket, Star } from 'lucide-react';
import type { AppTheme } from '../types/vpn';
import { getThemePalette } from '../utils/theme';

interface WelcomePopupModalProps {
  isOpen: boolean;
  onClose: () => void;
  version: string;
  theme?: AppTheme;
}

export const WelcomePopupModal: React.FC<WelcomePopupModalProps> = ({
  isOpen,
  onClose,
  theme = 'magenta',
}) => {
  if (!isOpen) return null;
  const palette = getThemePalette(theme);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div className={`w-full max-w-[240px] rounded-2xl overflow-hidden ${palette.isDark ? 'bg-[#1b0e26] text-white' : 'bg-white text-slate-900'} border ${palette.welcomeCardBorder} shadow-2xl`}>
        {/* Compact Theme-Matched Hero Section */}
        <div className={`relative ${palette.welcomeHeroGradient} px-2.5 pt-2 pb-1.5 text-center text-white overflow-hidden`}>
          <div className="flex items-center justify-between gap-1.5 relative z-10">
            {/* Left Tilted Badge */}
            <div className={`-rotate-6 w-11 rounded-lg ${palette.welcomeBadgeBg} border ${palette.welcomeBadgeBorder} px-1 py-1 flex flex-col items-center shadow-sm`}>
              <div className="w-4 h-4 rounded-full overflow-hidden mb-0.5">
                <img
                  src="./nabz-badge-circle.png"
                  alt="NABZ"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-[5px] font-extrabold leading-none tracking-tight text-white uppercase">
                NABZ VPN
              </span>
            </div>

            {/* Center Emblem */}
            <div className="w-11 h-11 rounded-full shadow-md overflow-hidden shrink-0">
              <img
                src="./nabz-badge-circle.png"
                alt="NABZ TUNNEL VPN"
                className="w-full h-full object-contain"
              />
            </div>

            {/* Right Lock Badge */}
            <div className={`w-11 rounded-lg ${palette.welcomeBadgeBg} border ${palette.welcomeBadgeBorder} px-1 py-1 flex flex-col items-center justify-center shadow-sm`}>
              <Lock className={`w-3 h-3 ${palette.welcomeAccentSpan} mb-0.5`} />
              <span className="text-[7px] font-extrabold tracking-wider text-white leading-none">
                VPN
              </span>
            </div>
          </div>

          <div className={`mt-1.5 rounded-md ${palette.welcomeBannerGradient} border border-white/25 py-0.5 px-2 shadow-inner`}>
            <span className="text-xs font-black italic tracking-wide text-white">
              NABZ TUNNEL <span className={palette.welcomeAccentSpan}>VPN</span>
            </span>
          </div>

          <p className={`text-[8.5px] ${palette.welcomeSubtext} font-semibold mt-0.5 tracking-wide leading-none`}>
            Connect &bull; Browse &bull; Enjoy
          </p>
        </div>

        {/* Compact Body */}
        <div className="px-2.5 pt-1.5 pb-2 text-center space-y-1">
          <div>
            <h3 className={`text-sm font-extrabold ${palette.welcomeTextDark} leading-tight`}>👋 Welcome!</h3>
            <p className={`text-[9.5px] font-bold ${palette.welcomeTextDark} leading-tight`}>
              Dear Valued User,
            </p>
          </div>

          <div className={`flex items-center justify-center gap-1.5 text-[9.5px] font-extrabold ${palette.welcomeTextDark}`}>
            <span>ENSURE YOU&apos;RE</span>
            <span className="px-2 py-0.5 rounded-full bg-[#ef233c] text-white text-[8.5px] font-extrabold tracking-wide leading-none">
              UP TO DATE
            </span>
          </div>

          <div className={`rounded-full ${palette.welcomeStripGradient} text-white py-1 px-2 flex items-center justify-center gap-1 text-[9.5px] font-bold italic shadow-xs`}>
            <Gauge className="w-3 h-3 shrink-0 text-white/90" />
            <span>super fast better performance!</span>
          </div>

          <div className="flex items-center gap-1.5 text-slate-300">
            <div className={`flex-1 h-px ${palette.isDark ? 'bg-purple-800/70' : 'bg-slate-200'}`} />
            <Star className={`w-2.5 h-2.5 ${palette.welcomeTextDark} fill-current`} />
            <div className={`flex-1 h-px ${palette.isDark ? 'bg-purple-800/70' : 'bg-slate-200'}`} />
          </div>

          <div className="grid grid-cols-3 gap-1">
            <div className="flex flex-col items-center">
              <div className={`w-6 h-6 rounded-full ${palette.primaryBadgeBg} text-white flex items-center justify-center shadow-xs mb-0.5`}>
                <Zap className="w-3 h-3 fill-current" />
              </div>
              <span className={`text-[8.5px] font-bold ${palette.welcomeTextDark} leading-[1.1]`}>
                Faster Connection
              </span>
            </div>
            <div className="flex flex-col items-center">
              <div className={`w-6 h-6 rounded-full ${palette.primaryButtonSolid} text-white flex items-center justify-center shadow-xs mb-0.5`}>
                <Shield className="w-3 h-3 fill-current" />
              </div>
              <span className={`text-[8.5px] font-bold ${palette.welcomeTextDark} leading-[1.1]`}>
                More Security
              </span>
            </div>
            <div className="flex flex-col items-center">
              <div className={`w-6 h-6 rounded-full ${palette.primaryBadgeBg} text-white flex items-center justify-center shadow-xs mb-0.5`}>
                <Rocket className="w-3 h-3" />
              </div>
              <span className={`text-[8.5px] font-bold ${palette.welcomeTextDark} leading-[1.1]`}>
                Smoother Browsing
              </span>
            </div>
          </div>

          <div className={`rounded-lg ${palette.welcomeFooterBg} text-white py-1 px-2 shadow-inner`}>
            <p className="text-[8.5px] font-semibold leading-tight">
              Thank you for using NABZ Tunnel VPN.
            </p>
            <p className={`text-[8.5px] font-extrabold tracking-wide ${palette.welcomeSubtext} leading-tight`}>
              Developed By : NABZ TECHNOLOGIES
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`mx-auto mt-0.5 px-6 py-1 rounded-full ${palette.welcomeOkGradient} hover:opacity-95 text-white font-extrabold text-[11px] tracking-wide shadow-md transition active:scale-95 cursor-pointer`}
          >
            OKAY &gt;&gt;
          </button>
        </div>
      </div>
    </div>
  );
};
