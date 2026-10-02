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

  return (
    <header className="w-full flex flex-col items-center justify-center pt-3 pb-2 select-none">
      {/* Developed By : Nabz Technologies */}
      <h1 className="text-white font-extrabold text-base sm:text-lg tracking-wide drop-shadow-sm font-sans text-center">
        Developed By : <span className="font-black">Nabz Technologies</span>
      </h1>

      {/* Mode Controls & Sound Pill (matching TARGET IMAGE) */}
      <div className="flex items-center justify-center gap-3 mt-2.5">
        {/* Capsule with M, D, G */}
        <div className="bg-[#b50063]/70 backdrop-blur-md rounded-full px-2 py-1 flex items-center gap-2 border border-white/20 shadow-inner">
          {/* M - Mobile / Nabz Magenta mode */}
          <button
            onClick={() => onSelectMode('M')}
            className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs transition active:scale-95 ${
              mode === 'M'
                ? 'border-2 border-white text-white bg-transparent shadow-sm'
                : 'text-white/80 hover:text-white'
            }`}
            title="Mobile Tweak Mode"
          >
            M
          </button>

          {/* D - Direct / Dark mode */}
          <button
            onClick={() => onSelectMode('D')}
            className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs transition active:scale-95 ${
              mode === 'D'
                ? 'border-2 border-white text-white bg-transparent shadow-sm'
                : 'text-white/80 hover:text-white'
            }`}
            title="Direct Tunnel Mode"
          >
            D
          </button>

          {/* G - Gaming / UDP mode */}
          <button
            onClick={() => onSelectMode('G')}
            className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs transition active:scale-95 ${
              mode === 'G'
                ? 'border-2 border-white text-white bg-transparent shadow-sm'
                : 'text-white/80 hover:text-white'
            }`}
            title="Gaming Low Latency UDP Mode"
          >
            G
          </button>
        </div>

        {/* Circular Sound Toggle Button */}
        <button
          onClick={toggleSound}
          className="w-9 h-9 rounded-full bg-[#b50063]/70 backdrop-blur-md border border-white/20 flex items-center justify-center text-white shadow-inner hover:bg-[#b50063]/90 transition active:scale-95"
          title={soundEnabled ? 'Mute Sounds' : 'Unmute Sounds'}
        >
          {soundEnabled ? (
            <Volume2 className="w-4 h-4 text-white" />
          ) : (
            <VolumeX className="w-4 h-4 text-white/60" />
          )}
        </button>
      </div>
    </header>
  );
};
