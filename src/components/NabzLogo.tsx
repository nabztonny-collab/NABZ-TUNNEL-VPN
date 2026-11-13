import React from 'react';

interface NabzLogoProps {
  size?: number;
  className?: string;
  isConnecting?: boolean;
  isConnected?: boolean;
}

export const NabzLogo: React.FC<NabzLogoProps> = ({ 
  size,
  className = 'w-20 h-20 sm:w-24 sm:h-24',
  isConnecting = false, 
  isConnected = false 
}) => {
  return (
    <div 
      className={`relative flex items-center justify-center select-none shrink-0 ${size ? '' : className}`}
      style={size ? { width: size, height: size } : undefined}
    >
      {/* Dynamic Animated Pulse Rings */}
      {(isConnecting || isConnected) && (
        <div 
          className={`absolute -inset-1.5 rounded-full pointer-events-none ${
            isConnected ? 'bg-emerald-400/25 animate-ping' : 'bg-sky-400/30 animate-pulse'
          }`}
          style={{ animationDuration: isConnected ? '3s' : '1.1s' }}
        />
      )}

      {/* Main Circular Uploaded Brand Logo */}
      <div 
        className={`w-full h-full rounded-full p-[3px] shadow-[0_8px_28px_rgba(0,0,0,0.4)] relative overflow-hidden transition-all duration-300 hover:scale-105 active:scale-95 ${
          isConnected
            ? 'ring-2 ring-emerald-400/70'
            : isConnecting
            ? 'ring-2 ring-sky-400/80'
            : ''
        }`}
        style={{
          background: 'linear-gradient(135deg, #00c6ff 0%, #0072ff 40%, #9b51e0 70%, #ff007f 100%)',
        }}
      >
        <div className="w-full h-full rounded-full bg-white overflow-hidden flex items-center justify-center">
          <img
            src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
            alt="NABZ TUNNEL VPN Logo"
            className="w-full h-full object-cover rounded-full scale-[1.03]"
            draggable={false}
          />
        </div>
      </div>
    </div>
  );
};
