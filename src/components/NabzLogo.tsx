import React from 'react';

interface NabzLogoProps {
  size?: number;
  className?: string;
  isConnecting?: boolean;
  isConnected?: boolean;
}

export const NabzLogo: React.FC<NabzLogoProps> = ({
  size,
  className = 'w-[clamp(72px,11.5dvh,112px)] h-[clamp(72px,11.5dvh,112px)]',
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

      <div className="w-full h-full rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.35)] overflow-hidden flex items-center justify-center">
        <img
          src="./nabz-badge-circle.png"
          alt="NABZ TUNNEL VPN Emblem"
          className="w-full h-full object-contain rounded-full"
          draggable={false}
        />
      </div>
    </div>
  );
};
