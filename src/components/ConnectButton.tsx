import React from 'react';
import { ConnectionState } from '../types/vpn';
import { Power, AlertCircle, Signal } from 'lucide-react';

interface ConnectButtonProps {
  status: ConnectionState;
  onToggle: () => void;
  errorMessage?: string | null;
  pingMs?: number | null;
}

export const ConnectButton: React.FC<ConnectButtonProps> = ({
  status,
  onToggle,
  errorMessage,
  pingMs = null,
}) => {
  // Map specific connection phases to high-level state machine
  const isConnecting =
    status === 'connecting' ||
    status === 'resolving_dns' ||
    status === 'injecting_payload' ||
    status === 'tls_handshake' ||
    status === 'authenticating' ||
    status === 'reconnecting';

  const isConnected = status === 'connected';
  const isDisconnecting = status === 'disconnecting';
  const isError = status === 'error';

  // Determine button accessibility label
  const ariaLabel = isConnected
    ? 'Disconnect VPN (STOP)'
    : isConnecting
    ? 'Connecting to VPN'
    : isDisconnecting
    ? 'Disconnecting VPN'
    : 'Connect to VPN (START)';

  // Disabled state while transitioning to prevent rapid re-clicks
  const isDisabled = isConnecting || isDisconnecting;

  return (
    <div className="w-full flex flex-col items-center justify-center select-none py-0.5 relative">
      {/* Outer Orbit Container */}
      <div className="relative flex items-center justify-center w-32 h-32 sm:w-36 sm:h-36">
        
        {/* 1. BLUE REVOLVING ORBIT RING (Active during Real Connecting process) */}
        <div
          className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ease-in-out ${
            isConnecting ? 'opacity-100' : 'opacity-0 scale-95'
          }`}
          aria-hidden="true"
        >
          {/* Subtle Outer Cyan Glow Aura */}
          <div className="absolute inset-0 rounded-full bg-cyan-400/15 blur-md" />

          {/* SVG Orbit Ring Track & Rotating Glow Head */}
          <svg
            className="w-full h-full"
            viewBox="0 0 200 200"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="nabzOrbitGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0284c7" stopOpacity="0" />
                <stop offset="35%" stopColor="#0ea5e9" stopOpacity="0.4" />
                <stop offset="70%" stopColor="#38bdf8" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
              </linearGradient>

              <filter id="nabzBlueGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Static faint guide track */}
            <circle
              cx="100"
              cy="100"
              r="94"
              stroke="rgba(255, 255, 255, 0.2)"
              strokeWidth="2"
              fill="none"
            />

            {/* Revolving Orbit Arc Group (Smooth 360° Hardware Accelerated Rotation) */}
            <g className="animate-orbit" style={{ transformOrigin: '100px 100px' }}>
              <circle
                cx="100"
                cy="100"
                r="94"
                fill="none"
                stroke="url(#nabzOrbitGrad)"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray="140 450"
                filter="url(#nabzBlueGlow)"
              />
              <circle
                cx="100"
                cy="6"
                r="4.5"
                fill="#ffffff"
                filter="url(#nabzBlueGlow)"
              />
            </g>
          </svg>
        </div>

        {/* 2. THE MAIN CIRCULAR BUTTON (Matching Screenshot) */}
        <button
          onClick={onToggle}
          disabled={isDisabled}
          aria-label={ariaLabel}
          className={`group relative z-10 w-[106px] h-[106px] sm:w-[118px] sm:h-[118px] rounded-full flex flex-col items-center justify-center text-white transition-all duration-300 ease-out active:scale-95 disabled:cursor-not-allowed cursor-pointer focus:outline-hidden ${
            isConnected
              ? 'bg-gradient-to-b from-[#22c55e] via-[#16a34a] to-[#15803d] shadow-[0_0_30px_rgba(34,197,94,0.6),0_10px_25px_rgba(0,0,0,0.5)] border-2 border-emerald-300/70'
              : isConnecting
              ? 'bg-gradient-to-b from-[#b30000] via-[#c40000] to-[#990000] shadow-[0_0_25px_rgba(56,189,248,0.4),0_10px_25px_rgba(0,0,0,0.5)] border-2 border-blue-400/40'
              : isDisconnecting
              ? 'bg-gradient-to-b from-[#d97706] via-[#b45309] to-[#92400e] shadow-[0_0_24px_rgba(217,119,6,0.4),0_10px_25px_rgba(0,0,0,0.5)] border-2 border-amber-300/40'
              : isError
              ? 'bg-gradient-to-b from-[#dc2626] via-[#b91c1c] to-[#7f1d1d] shadow-[0_0_25px_rgba(220,38,38,0.5),0_10px_25px_rgba(0,0,0,0.5)] border-2 border-red-300/50'
              : 'bg-gradient-to-b from-[#ff3333] via-[#d60000] to-[#a00000] shadow-[0_12px_30px_rgba(140,0,0,0.65),0_2px_8px_rgba(255,255,255,0.3)_inset] border-2 border-red-300/70 hover:shadow-[0_14px_34px_rgba(160,0,0,0.75)]'
          }`}
        >
          {/* Beveled Inner Depth Rings */}
          <div className="absolute inset-1.5 rounded-full border border-white/25 pointer-events-none" />
          <div className="absolute inset-3 rounded-full border border-black/15 pointer-events-none" />

          {/* Top-Arc Glossy Glass Reflection Highlight */}
          <div className="absolute top-1.5 inset-x-5 h-8 bg-gradient-to-b from-white/45 to-transparent rounded-t-full pointer-events-none blur-[0.6px]" />

          {/* Center Content: Power Icon + STOP / START Text */}
          <div className="relative z-10 flex flex-col items-center justify-center px-2 text-center select-none">
            {/* High-Quality Power Icon */}
            <Power
              className={`w-7 h-7 sm:w-8 sm:h-8 transition-all duration-300 drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)] ${
                isConnected
                  ? 'text-white stroke-[3] filter drop-shadow-[0_0_8px_rgba(255,255,255,0.7)]'
                  : isConnecting
                  ? 'text-white stroke-[2.75] animate-pulse'
                  : 'text-white stroke-[3]'
              }`}
            />

            {/* Clear State Text: STOP when connected, START when disconnected (matching Screenshot) */}
            <span className="font-black uppercase tracking-wider text-sm sm:text-base text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)] font-sans mt-0.5">
              {isConnecting ? (
                <span className="text-[11px] sm:text-xs tracking-widest">
                  CONNECTING
                  <span className="animate-pulse">...</span>
                </span>
              ) : isConnected ? (
                'STOP'
              ) : isDisconnecting ? (
                <span className="text-[11px] tracking-wider">STOPPING...</span>
              ) : (
                'START'
              )}
            </span>
          </div>
        </button>
      </div>

      {/* Ping indicator directly under button (matching Screenshot: 📶 Ping: 25ms) */}
      <div className="flex items-center justify-center gap-1.5 mt-1 text-white/95 font-sans drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]">
        <Signal className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-white" />
        <span className="text-xs font-bold tracking-tight">
          {typeof pingMs === 'number' ? `Ping: ${pingMs}ms` : 'Ping: --'}
        </span>
      </div>

      {/* Non-intrusive Connection Error Feedback */}
      {isError && errorMessage && (
        <div className="mt-1 flex items-center gap-1.5 px-2.5 py-0.5 bg-red-950/85 border border-red-500/60 rounded-full text-white text-[11px] font-semibold shadow-md max-w-full truncate">
          <AlertCircle className="w-3 h-3 text-red-400 shrink-0" />
          <span className="truncate">{errorMessage}</span>
        </div>
      )}
    </div>
  );
};
