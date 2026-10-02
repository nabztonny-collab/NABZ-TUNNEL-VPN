import React from 'react';

interface NabzLogoProps {
  size?: number;
  isConnecting?: boolean;
  isConnected?: boolean;
}

export const NabzLogo: React.FC<NabzLogoProps> = ({ 
  size = 130, 
  isConnecting = false, 
  isConnected = false 
}) => {
  return (
    <div 
      className="relative flex items-center justify-center select-none"
      style={{ width: size, height: size }}
    >
      {/* Dynamic Animated Pulse Rings */}
      {(isConnecting || isConnected) && (
        <div 
          className={`absolute inset-0 rounded-full ${
            isConnected ? 'bg-emerald-400/20 animate-ping' : 'bg-pink-500/25 animate-pulse'
          }`}
          style={{ animationDuration: isConnected ? '3s' : '1s' }}
        />
      )}

      {/* Main Circular Badge */}
      <div 
        className="w-full h-full rounded-full p-[5px] shadow-[0_8px_30px_rgba(0,0,0,0.35)] relative overflow-hidden transition-transform duration-300 hover:scale-105 active:scale-95"
        style={{
          background: 'linear-gradient(135deg, #00c6ff 0%, #0072ff 40%, #9b51e0 70%, #ff007f 100%)',
        }}
      >
        {/* Inner White / Shaded Disc */}
        <div className="w-full h-full rounded-full bg-gradient-to-b from-white via-[#f0f4ff] to-[#d9e6ff] flex flex-col items-center justify-center relative shadow-inner overflow-hidden border border-white/60">
          
          {/* Subtle Cyber Grid Lines inside */}
          <div className="absolute inset-0 opacity-[0.06] bg-[radial-gradient(#0072ff_1px,transparent_1px)] [background-size:8px_8px]" />

          {/* Sound Wave Frequency Pulse Crest (matching screenshot) */}
          <div className="relative z-10 -mt-2">
            <svg width="68" height="42" viewBox="0 0 68 42" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path 
                d="M4 21 H16 L22 35 L30 6 L38 38 L46 16 L52 28 H64" 
                stroke="url(#pulseGrad)" 
                strokeWidth="4" 
                strokeLinecap="round" 
                strokeLinejoin="round" 
              />
              <defs>
                <linearGradient id="pulseGrad" x1="4" y1="21" x2="64" y2="21" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#00c6ff" />
                  <stop offset="0.5" stopColor="#0072ff" />
                  <stop offset="1" stopColor="#ff007f" />
                </linearGradient>
              </defs>
            </svg>
          </div>

          {/* Bold NABZ 3D Italic Logo Text */}
          <div className="relative z-10 -mt-2.5">
            <span 
              className="text-3xl font-black italic tracking-wide font-sans block"
              style={{
                background: 'linear-gradient(180deg, #ffffff 0%, #b8d9ff 35%, #0052cc 85%, #002e7a 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                textShadow: '0 2px 4px rgba(0,25,80,0.4)',
                filter: 'drop-shadow(0 2px 2px #0a1931)',
                letterSpacing: '-0.5px'
              }}
            >
              NABZ
            </span>
          </div>

          {/* Floating Sparkle / Particles */}
          <div className="absolute top-2 right-4 w-1.5 h-1.5 rounded-full bg-[#00c6ff] opacity-80" />
          <div className="absolute bottom-3 left-4 w-1 h-1 rounded-full bg-[#ff007f] opacity-75" />
          <div className="absolute top-4 left-5 w-1 h-1 rounded-full bg-[#0072ff] opacity-60" />
        </div>
      </div>
    </div>
  );
};
