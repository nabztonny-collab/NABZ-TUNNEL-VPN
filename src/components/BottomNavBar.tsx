import React from 'react';
import { ArrowDownToLine, Gauge, Radio, Network } from 'lucide-react';

interface BottomNavBarProps {
  onOpenUpdate: () => void;
  onOpenSpeedTest: () => void;
  onOpenHotshare: () => void;
  onOpenPrivacy: () => void;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  onOpenUpdate,
  onOpenSpeedTest,
  onOpenHotshare,
  onOpenPrivacy,
}) => {
  return (
    <nav className="w-full px-1 select-none" aria-label="Bottom Navigation">
      {/* Clean White Rounded Card matching TARGET IMAGE */}
      <div className="w-full bg-white rounded-3xl p-2.5 sm:p-3 shadow-2xl flex items-center justify-between border border-white/60">
        
        {/* 1. Update */}
        <button
          onClick={onOpenUpdate}
          className="flex-1 flex flex-col items-center justify-center py-1 hover:opacity-90 active:scale-95 transition group"
        >
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#df007a] to-[#ff3b9d] text-white flex items-center justify-center shadow-md shadow-pink-500/25 group-hover:scale-105 transition">
            <ArrowDownToLine className="w-6 h-6 stroke-[2.2]" />
          </div>
          <span className="text-xs font-bold text-slate-900 mt-1.5 tracking-tight font-sans">
            Update
          </span>
        </button>

        {/* 2. Speed Test */}
        <button
          onClick={onOpenSpeedTest}
          className="flex-1 flex flex-col items-center justify-center py-1 hover:opacity-90 active:scale-95 transition group"
        >
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#00b4d8] to-[#0077b6] text-white flex items-center justify-center shadow-md shadow-cyan-500/25 group-hover:scale-105 transition">
            <Gauge className="w-6 h-6 stroke-[2.2]" />
          </div>
          <span className="text-xs font-bold text-slate-900 mt-1.5 tracking-tight font-sans">
            Speed Test
          </span>
        </button>

        {/* 3. Hotshare */}
        <button
          onClick={onOpenHotshare}
          className="flex-1 flex flex-col items-center justify-center py-1 hover:opacity-90 active:scale-95 transition group"
        >
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#9d4edd] to-[#c77dff] text-white flex items-center justify-center shadow-md shadow-purple-500/25 group-hover:scale-105 transition">
            <Radio className="w-6 h-6 stroke-[2.2]" />
          </div>
          <span className="text-xs font-bold text-slate-900 mt-1.5 tracking-tight font-sans">
            Hotshare
          </span>
        </button>

        {/* 4. Privacy */}
        <button
          onClick={onOpenPrivacy}
          className="flex-1 flex flex-col items-center justify-center py-1 hover:opacity-90 active:scale-95 transition group"
        >
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#1d4ed8] to-[#3b82f6] text-white flex items-center justify-center shadow-md shadow-blue-500/25 group-hover:scale-105 transition">
            <Network className="w-6 h-6 stroke-[2.2]" />
          </div>
          <span className="text-xs font-bold text-slate-900 mt-1.5 tracking-tight font-sans">
            Privacy
          </span>
        </button>

      </div>
    </nav>
  );
};
