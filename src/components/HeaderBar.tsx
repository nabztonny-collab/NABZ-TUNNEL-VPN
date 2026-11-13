import React, { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { soundManager } from '../utils/soundEffects';

interface HeaderBarProps {
  mode: 'M' | 'D' | 'G';
  onSelectMode: (mode: 'M' | 'D' | 'G') => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({ mode, onSelectMode }) => {
  const [soundEnabled, setSoundEnabled] = useState(soundManager.enabled);

  const toggleSound = () => {
    soundManager.enabled = !soundManager.enabled;
    setSoundEnabled(soundManager.enabled);
    if (soundManager.enabled) {
      soundManager.playClick();
    }
  };

  // Capsule styling based on active theme mode
  const capsuleBg =
    mode === 'M'
      ? 'bg-[#700038]/75 border-pink-300/25'
      : mode === 'D'
      ? 'bg-slate-900/80 border-slate-700/60'
      : 'bg-emerald-950/80 border-emerald-500/35';

  const activePillBg =
    mode === 'M'
      ? 'bg-[#df007a] text-white shadow-[0_2px_8px_rgba(223,0,122,0.6)]'
      : mode === 'D'
      ? 'bg-blue-600 text-white shadow-[0_2px_8px_rgba(37,99,235,0.6)]'
      : 'bg-emerald-500 text-white shadow-[0_2px_8px_rgba(16,185,129,0.6)]';

  return (
    <header className="w-full flex flex-col items-center justify-center pt-1.5 sm:pt-2 pb-0.5 select-none">
      {/* Developed By : Nabz Technologies (Matching Screenshot) */}
      <h1 className="text-white font-black text-sm sm:text-base tracking-wide drop-shadow-[0_1px_3px_rgba(0,0,0,0.4)] font-sans text-center leading-tight">
        Developed By : <span className="font-black">Nabz Technologies</span>
      </h1>

      {/* Mode Controls & Sound Pill (matching Screenshot: [ M   D | G ]   ( 🔊 )) */}
      <div className="flex items-center justify-center gap-2.5 mt-1">
        {/* Capsule with M, D, G and vertical divider */}
        <div
          className={`backdrop-blur-md rounded-full px-1.5 py-0.5 flex items-center gap-1 border shadow-inner transition-colors duration-300 ${capsuleBg}`}
        >
          {/* M - Nabz Magenta Theme */}
          <button
            onClick={() => onSelectMode('M')}
            className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-black text-[11px] sm:text-xs transition-all active:scale-90 cursor-pointer ${
              mode === 'M'
                ? activePillBg
                : 'text-white/80 hover:text-white'
            }`}
            title="Nabz Magenta Theme (M)"
          >
            M
          </button>

          {/* D - Cyber OLED Dark Theme */}
          <button
            onClick={() => onSelectMode('D')}
            className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-black text-[11px] sm:text-xs transition-all active:scale-90 cursor-pointer ${
              mode === 'D'
                ? activePillBg
                : 'text-white/80 hover:text-white'
            }`}
            title="Cyber OLED Dark Theme (D)"
          >
            D
          </button>

          {/* Vertical Divider matching Screenshot: D | G */}
          <div className="w-[1px] h-3 bg-white/30 mx-0.5" />

          {/* G - Emerald Green Tunnel Theme */}
          <button
            onClick={() => onSelectMode('G')}
            className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-black text-[11px] sm:text-xs transition-all active:scale-90 cursor-pointer ${
              mode === 'G'
                ? activePillBg
                : 'text-white/80 hover:text-white'
            }`}
            title="Emerald Glow Tunnel Theme (G)"
          >
            G
          </button>
        </div>

        {/* Circular Sound Toggle Button */}
        <button
          onClick={toggleSound}
          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full backdrop-blur-md border flex items-center justify-center text-white shadow-inner transition-all active:scale-90 cursor-pointer ${capsuleBg}`}
          title={soundEnabled ? 'Mute Sounds' : 'Unmute Sounds'}
        >
          {soundEnabled ? (
            <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white drop-shadow" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white/50" />
          )}
        </button>
      </div>
    </header>
  );
};
