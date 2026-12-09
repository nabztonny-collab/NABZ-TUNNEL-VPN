import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { AppTheme } from '../types/vpn';

interface HeaderBarProps {
  theme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  theme,
  onSelectTheme,
  soundEnabled,
  onToggleSound,
}) => {
  return (
    <header className="w-full flex flex-col items-center gap-1.5 pt-0.5 text-white select-none">
      <p className="text-[clamp(12px,1.9dvh,15px)] font-bold tracking-tight text-white text-center drop-shadow-xs">
        Developed By : Nabz Technologies
      </p>

      <div className="flex items-center justify-center gap-2.5">
        <div
          className="flex items-center bg-black/25 p-1 rounded-full border border-white/10"
          role="group"
          aria-label="Theme Mode"
        >
          <button
            type="button"
            onClick={() => onSelectTheme('magenta')}
            title="Magenta Theme (M)"
            className={`min-w-[34px] h-8 px-2.5 rounded-full text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
              theme === 'magenta'
                ? 'bg-[#ab1d96] text-white shadow-sm ring-1 ring-white/40'
                : 'text-white/85 hover:text-white'
            }`}
          >
            M
          </button>
          <button
            type="button"
            onClick={() => onSelectTheme('dark')}
            title="Dark Theme (D)"
            className={`min-w-[34px] h-8 px-2.5 rounded-full text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
              theme === 'dark'
                ? 'bg-[#22112e] text-white shadow-sm ring-1 ring-white/40'
                : 'text-white/85 hover:text-white'
            }`}
          >
            D
          </button>
          <button
            type="button"
            onClick={() => onSelectTheme('green')}
            title="Green Theme (G)"
            className={`min-w-[34px] h-8 px-2.5 rounded-full text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
              theme === 'green'
                ? 'bg-emerald-700 text-white shadow-sm ring-1 ring-white/40'
                : 'text-white/85 hover:text-white'
            }`}
          >
            G
          </button>
          <button
            type="button"
            onClick={() => onSelectTheme('blue')}
            title="Blue Theme (B)"
            className={`min-w-[34px] h-8 px-2.5 rounded-full text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
              theme === 'blue'
                ? 'bg-[#2014ba] text-white shadow-sm ring-1 ring-white/40'
                : 'text-white/85 hover:text-white'
            }`}
          >
            B
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleSound}
          title={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
          aria-label="Toggle sound"
          className="w-10 h-10 rounded-full bg-black/25 hover:bg-black/35 border border-white/10 text-white flex items-center justify-center transition cursor-pointer"
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
};
