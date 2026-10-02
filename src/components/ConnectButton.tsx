import React from 'react';
import { ConnectionState } from '../types/vpn';
import { Power, Loader2 } from 'lucide-react';

interface ConnectButtonProps {
  status: ConnectionState;
  onToggle: () => void;
}

export const ConnectButton: React.FC<ConnectButtonProps> = ({ status, onToggle }) => {
  const isConnected = status === 'connected';
  const isTransitioning = status !== 'disconnected' && status !== 'connected';

  return (
    <div className="w-full flex items-center justify-center select-none py-1">
      {/* Semicircular Dome START Button matching TARGET IMAGE */}
      <button
        onClick={onToggle}
        disabled={isTransitioning}
        className={`w-52 sm:w-56 h-26 sm:h-28 rounded-t-full transition-all duration-300 relative flex flex-col items-center justify-center pt-3 pb-1 text-white active:scale-95 disabled:opacity-90 overflow-hidden cursor-pointer shadow-[0_14px_30px_rgba(150,0,0,0.55)] border-t-2 border-red-300/60 ${
          isConnected
            ? 'bg-gradient-to-t from-[#990000] via-[#c40000] to-[#e60000]'
            : isTransitioning
            ? 'bg-gradient-to-t from-[#b35900] via-[#d97706] to-[#f59e0b]'
            : 'bg-gradient-to-t from-[#b30000] via-[#d60000] to-[#ff2b2b]'
        }`}
        style={{
          boxShadow: isConnected
            ? '0 -3px 20px rgba(220, 0, 0, 0.4), 0 14px 28px rgba(140, 0, 0, 0.6)'
            : '0 -3px 20px rgba(255, 40, 40, 0.45), 0 14px 28px rgba(150, 0, 0, 0.6)',
        }}
      >
        {/* Curved Glossy Glass Top Highlight */}
        <div className="absolute top-1 left-6 right-6 h-2 bg-gradient-to-b from-white/45 to-transparent rounded-full blur-[0.6px] pointer-events-none" />

        {/* Inner Content: Power Icon & START / STOP Text */}
        <div className="flex flex-col items-center justify-center -mt-1 z-10">
          {isTransitioning ? (
            <>
              <Loader2 className="w-8 h-8 animate-spin text-white mb-1 drop-shadow" />
              <span className="text-[11px] font-black uppercase tracking-widest text-white drop-shadow">
                CONNECTING...
              </span>
            </>
          ) : isConnected ? (
            <>
              <Power className="w-8 h-8 text-white stroke-[3] mb-1 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]" />
              <span className="text-base font-black uppercase tracking-wider text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)] font-sans">
                STOP
              </span>
            </>
          ) : (
            <>
              <Power className="w-8 h-8 text-white stroke-[3] mb-1 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]" />
              <span className="text-base font-black uppercase tracking-wider text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)] font-sans">
                START
              </span>
            </>
          )}
        </div>
      </button>
    </div>
  );
};
