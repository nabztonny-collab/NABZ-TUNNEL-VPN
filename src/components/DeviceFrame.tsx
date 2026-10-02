import React from 'react';
import { DeviceFrameType } from '../types/vpn';
import { Wifi, BatteryMedium, BatteryCharging, Signal } from 'lucide-react';

interface DeviceFrameProps {
  deviceType: DeviceFrameType;
  children: React.ReactNode;
}

export const DeviceFrame: React.FC<DeviceFrameProps> = ({ deviceType, children }) => {
  if (deviceType === 'none') {
    return <div className="w-full min-h-screen flex justify-center">{children}</div>;
  }

  if (deviceType === 'ios') {
    return (
      <div className="min-h-screen flex items-center justify-center p-2 sm:p-6 bg-slate-900/60">
        {/* iPhone Body */}
        <div className="w-full max-w-[410px] h-[870px] bg-black rounded-[52px] p-3.5 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.8),0_0_0_12px_#27272a,0_0_0_14px_#3f3f46] relative flex flex-col overflow-hidden border-[4px] border-[#18181b]">
          
          {/* iOS Dynamic Island */}
          <div className="absolute top-3.5 left-1/2 -translate-x-1/2 z-40 w-28 h-7 bg-black rounded-full flex items-center justify-between px-3 border border-white/5 shadow-md">
            <div className="w-2.5 h-2.5 rounded-full bg-[#1c1c1e] flex items-center justify-center">
              <div className="w-1.5 h-1.5 rounded-full bg-blue-950" />
            </div>
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/80 animate-pulse" />
          </div>

          {/* iOS Status Bar */}
          <div className="h-10 pt-1 px-6 flex items-center justify-between text-xs text-white font-medium select-none z-30 shrink-0">
            <span>11:21</span>
            <div className="flex items-center gap-1.5">
              <Signal className="w-3.5 h-3.5" />
              <span className="text-[10px] font-bold">5G</span>
              <Wifi className="w-3.5 h-3.5" />
              <BatteryMedium className="w-4 h-4" />
            </div>
          </div>

          {/* Screen Content */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col relative rounded-[38px]">
            {children}
          </div>

          {/* iOS Bottom Home Bar */}
          <div className="h-6 flex items-center justify-center shrink-0 z-30">
            <div className="w-32 h-1 bg-white/70 rounded-full" />
          </div>
        </div>
      </div>
    );
  }

  // Android Samsung Galaxy Frame (Matching Screenshot)
  return (
    <div className="min-h-screen flex items-center justify-center p-2 sm:p-6 bg-slate-900/60">
      {/* Galaxy Body */}
      <div className="w-full max-w-[420px] h-[885px] bg-[#0c0c0e] rounded-[44px] p-2.5 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.8),0_0_0_10px_#1e1e24,0_0_0_13px_#2e2e38] relative flex flex-col overflow-hidden border-[3px] border-[#18181b]">
        
        {/* Front Camera Punch Hole */}
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-40 w-3.5 h-3.5 bg-black rounded-full border border-zinc-800 flex items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-blue-950" />
        </div>

        {/* Samsung Android Status Bar (Matching screenshot: 11:21, 32% battery) */}
        <div className="h-7 px-4 flex items-center justify-between text-[11px] font-semibold text-white/95 select-none z-30 shrink-0 bg-transparent">
          <div className="flex items-center gap-1.5">
            <span>11:21</span>
            <span className="w-3.5 h-3.5 rounded-full border border-white/80 flex items-center justify-center text-[9px] font-bold">
              -
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px]">&#9200;</span>
            <Wifi className="w-3.5 h-3.5" />
            <Signal className="w-3.5 h-3.5" />
            <span className="text-[10px]">32%</span>
            <BatteryCharging className="w-3.5 h-3.5 text-white fill-current" />
          </div>
        </div>

        {/* Screen Content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col relative rounded-[32px]">
          {children}
        </div>

        {/* Samsung Android 3-Button Nav Bar (Matching screenshot ||| O < ) */}
        <div className="h-10 flex items-center justify-around px-8 select-none shrink-0 text-white/80 z-30">
          {/* Recents Button */}
          <div className="flex items-center gap-1">
            <div className="w-[3px] h-3.5 bg-white/70 rounded-full" />
            <div className="w-[3px] h-3.5 bg-white/70 rounded-full" />
            <div className="w-[3px] h-3.5 bg-white/70 rounded-full" />
          </div>
          {/* Home Button */}
          <div className="w-4 h-4 rounded-md border-2 border-white/70" />
          {/* Back Button */}
          <div className="text-sm font-bold opacity-80 leading-none">&lt;</div>
        </div>
      </div>
    </div>
  );
};
