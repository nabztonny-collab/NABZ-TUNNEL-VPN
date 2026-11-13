import React from 'react';
import { ArrowDownToLine, Gauge, Radio, Network } from 'lucide-react';

interface BottomNavBarProps {
  onOpenUpdate: () => void;
  onOpenSpeedTest: () => void;
  onOpenHotshare: () => void;
  onOpenPrivacy: () => void;
  mode?: 'M' | 'D' | 'G';
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  onOpenUpdate,
  onOpenSpeedTest,
  onOpenHotshare,
  onOpenPrivacy,
  mode = 'M',
}) => {
  // Theme styling for the bottom floating bar
  const navBg =
    mode === 'M'
      ? 'bg-white border-white/70 shadow-2xl'
      : mode === 'D'
      ? 'bg-[#0f172a]/95 border-slate-700/60 shadow-2xl shadow-black/80'
      : 'bg-[#022117]/95 border-emerald-800/60 shadow-2xl shadow-emerald-950/80';

  const labelColor =
    mode === 'M'
      ? 'text-slate-900'
      : mode === 'D'
      ? 'text-slate-100'
      : 'text-emerald-100';

  return (
    <nav className="w-full px-1 select-none" aria-label="Bottom Navigation">
      {/* Clean Rounded Card matching Screenshot */}
      <div className={`w-full rounded-2xl sm:rounded-3xl p-1.5 sm:p-2 flex items-center justify-between border transition-colors duration-300 ${navBg}`}>
        
        {/* 1. Update */}
        <button
          onClick={onOpenUpdate}
          className="flex-1 flex flex-col items-center justify-center py-0.5 hover:opacity-90 active:scale-95 transition group cursor-pointer"
        >
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-[#df007a] to-[#ff3b9d] text-white flex items-center justify-center shadow-md shadow-pink-500/25 group-hover:scale-105 transition">
            <ArrowDownToLine className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.2]" />
          </div>
          <span className={`text-[11px] sm:text-xs font-black mt-1 tracking-tight font-sans ${labelColor}`}>
            Update
          </span>
        </button>

        {/* 2. Speed Test */}
        <button
          onClick={onOpenSpeedTest}
          className="flex-1 flex flex-col items-center justify-center py-0.5 hover:opacity-90 active:scale-95 transition group cursor-pointer"
        >
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-[#00b4d8] to-[#0077b6] text-white flex items-center justify-center shadow-md shadow-cyan-500/25 group-hover:scale-105 transition">
            <Gauge className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.2]" />
          </div>
          <span className={`text-[11px] sm:text-xs font-black mt-1 tracking-tight font-sans ${labelColor}`}>
            Speed Test
          </span>
        </button>

        {/* 3. Hotshare */}
        <button
          onClick={onOpenHotshare}
          className="flex-1 flex flex-col items-center justify-center py-0.5 hover:opacity-90 active:scale-95 transition group cursor-pointer"
        >
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-[#9d4edd] to-[#c77dff] text-white flex items-center justify-center shadow-md shadow-purple-500/25 group-hover:scale-105 transition">
            <Radio className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.2]" />
          </div>
          <span className={`text-[11px] sm:text-xs font-black mt-1 tracking-tight font-sans ${labelColor}`}>
            Hotshare
          </span>
        </button>

        {/* 4. Privacy */}
        <button
          onClick={onOpenPrivacy}
          className="flex-1 flex flex-col items-center justify-center py-0.5 hover:opacity-90 active:scale-95 transition group cursor-pointer"
        >
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-[#1d4ed8] to-[#3b82f6] text-white flex items-center justify-center shadow-md shadow-blue-500/25 group-hover:scale-105 transition">
            <Network className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.2]" />
          </div>
          <span className={`text-[11px] sm:text-xs font-black mt-1 tracking-tight font-sans ${labelColor}`}>
            Privacy
          </span>
        </button>

      </div>
    </nav>
  );
};
