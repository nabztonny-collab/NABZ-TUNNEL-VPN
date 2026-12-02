import React from 'react';

interface NabzLogoProps {
  size?: number;
  className?: string;
  isConnecting?: boolean;
  isConnected?: boolean;
}

export const NabzLogo: React.FC<NabzLogoProps> = ({
  size,
  className = 'w-28 h-28',
  isConnecting = false,
  isConnected = false,
}) => {
  return (
    <div
      className={`relative flex items-center justify-center select-none shrink-0 ${size ? '' : className}`}
      style={size ? { width: size, height: size } : undefined}
    >
      {(isConnecting || isConnected) && (
        <div
          className={`absolute -inset-2 rounded-full pointer-events-none ${
            isConnected ? 'bg-white/20 animate-ping' : 'bg-white/30 animate-pulse'
          }`}
          style={{ animationDuration: isConnected ? '3.5s' : '1.1s' }}
        />
      )}

      <div className="w-full h-full rounded-full bg-white border-[3px] border-slate-200 shadow-[0_8px_24px_rgba(0,0,0,0.35)] overflow-hidden flex items-center justify-center">
        <img
          src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
          alt="NABZ TUNNEL VPN Emblem"
          className="w-full h-full object-cover rounded-full"
          draggable={false}
        />
      </div>
    </div>
  );
};
