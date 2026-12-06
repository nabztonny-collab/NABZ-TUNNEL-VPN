import React from 'react';
import { Settings } from 'lucide-react';

interface OperatorIconProps {
  kind: 'nabz' | 'airtel' | 'mtn' | 'dns' | 'shield' | 'lock' | 'wireguard' | 'custom' | 'flag';
  flag?: string;
  countryCode?: string;
  sizeClass?: string;
}

const VectorFlag: React.FC<{ countryCode?: string; flag?: string; sizeClass: string }> = ({
  countryCode,
  flag,
  sizeClass,
}) => {
  const code = (countryCode || '').toUpperCase();

  if (code === 'DE') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex flex-col shrink-0`}
        aria-label="Germany Flag"
      >
        <div className="flex-1 bg-black" />
        <div className="flex-1 bg-[#dd0000]" />
        <div className="flex-1 bg-[#ffce00]" />
      </div>
    );
  }

  if (code === 'US') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="United States Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#ffffff" />
          {[0, 4, 8, 12, 16, 20, 24].map((y) => (
            <rect key={y} y={y} width="36" height="2" fill="#b91c1c" />
          ))}
          <rect width="16" height="14" fill="#1e3a8a" />
          <g fill="#ffffff">
            {[3, 6.5, 10].map((y) =>
              [3, 6.5, 10, 13.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.7" />)
            )}
          </g>
        </svg>
      </div>
    );
  }

  if (code === 'GB') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="United Kingdom Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#012169" />
          <path d="M0,0 L36,26 M36,0 L0,26" stroke="#ffffff" strokeWidth="5" />
          <path d="M0,0 L36,26 M36,0 L0,26" stroke="#c8102e" strokeWidth="2.4" />
          <path d="M18,0 V26 M0,13 H36" stroke="#ffffff" strokeWidth="7.5" />
          <path d="M18,0 V26 M0,13 H36" stroke="#c8102e" strokeWidth="4.2" />
        </svg>
      </div>
    );
  }

  if (code === 'NL') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex flex-col shrink-0`}
        aria-label="Netherlands Flag"
      >
        <div className="flex-1 bg-[#ae1c28]" />
        <div className="flex-1 bg-white" />
        <div className="flex-1 bg-[#21468b]" />
      </div>
    );
  }

  if (code === 'CA') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Canada Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#ffffff" />
          <rect x="0" y="0" width="9" height="26" fill="#d80621" />
          <rect x="27" y="0" width="9" height="26" fill="#d80621" />
          <path
            d="M18 5l1.5 3.6 3.1-.7-1.4 3.4 2.7 1.4-.7 1.5 1.8.8-.8 1.5-2.6-.3.3 2h-3.1v3.3h-1.6v-3.3h-3.1l.3-2-2.6.3-.8-1.5 1.8-.8-.7-1.5 2.7-1.4-1.4-3.4 3.1.7z"
            fill="#d80621"
          />
        </svg>
      </div>
    );
  }

  if (code === 'SG') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Singapore Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="13" fill="#ef3340" />
          <rect y="13" width="36" height="13" fill="#ffffff" />
          <circle cx="9.2" cy="6.5" r="4.2" fill="#ffffff" />
          <circle cx="10.8" cy="6.5" r="3.6" fill="#ef3340" />
          <circle cx="11.5" cy="4.2" r="0.6" fill="#ffffff" />
          <circle cx="13.5" cy="5.8" r="0.6" fill="#ffffff" />
          <circle cx="12.7" cy="8.4" r="0.6" fill="#ffffff" />
          <circle cx="10.3" cy="8.4" r="0.6" fill="#ffffff" />
        </svg>
      </div>
    );
  }

  if (code === 'UG') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex flex-col shrink-0`}
        aria-label="Uganda Flag"
      >
        <div className="flex-1 bg-black" />
        <div className="flex-1 bg-[#fcdc04]" />
        <div className="flex-1 bg-[#d90000]" />
        <div className="flex-1 bg-black" />
        <div className="flex-1 bg-[#fcdc04]" />
        <div className="flex-1 bg-[#d90000]" />
      </div>
    );
  }

  if (code === 'KE') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex flex-col shrink-0`}
        aria-label="Kenya Flag"
      >
        <div className="flex-1 bg-black" />
        <div className="h-[1.5px] bg-white" />
        <div className="flex-1 bg-[#bb0000]" />
        <div className="h-[1.5px] bg-white" />
        <div className="flex-1 bg-[#006600]" />
      </div>
    );
  }

  if (code === 'MD') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Moldova Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect x="0" y="0" width="12" height="26" fill="#0046ae" />
          <rect x="12" y="0" width="12" height="26" fill="#ffd200" />
          <rect x="24" y="0" width="12" height="26" fill="#cc092f" />
          <circle cx="18" cy="13" r="3.4" fill="#8b5a2b" />
          <rect x="16.4" y="11" width="3.2" height="4" rx="0.6" fill="#cc092f" />
        </svg>
      </div>
    );
  }

  if (code === 'AL') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Albania Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#e41e20" />
          <path
            d="M18 6l2.3 3.3 3.2-.8-1.6 3.2 2.4 2.8-3.6.5-.7 4.4L18 17.5l-2 1.9-.7-4.4-3.6-.5 2.4-2.8-1.6-3.2 3.2.8z"
            fill="#111111"
          />
        </svg>
      </div>
    );
  }

  if (code === 'RO') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex shrink-0`}
        aria-label="Romania Flag"
      >
        <div className="flex-1 bg-[#002b7f]" />
        <div className="flex-1 bg-[#fcd116]" />
        <div className="flex-1 bg-[#ce1126]" />
      </div>
    );
  }

  if (code === 'RU') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex flex-col shrink-0`}
        aria-label="Russia Flag"
      >
        <div className="flex-1 bg-white" />
        <div className="flex-1 bg-[#0039a6]" />
        <div className="flex-1 bg-[#d52b1e]" />
      </div>
    );
  }

  if (code === 'JP') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Japan Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#ffffff" />
          <circle cx="18" cy="13" r="6.5" fill="#bc002d" />
        </svg>
      </div>
    );
  }

  if (code === 'KR') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="South Korea Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#ffffff" />
          <path d="M12.5,13 A5.5,5.5 0 0,1 23.5,13 Z" fill="#cd2e3a" />
          <path d="M12.5,13 A5.5,5.5 0 0,0 23.5,13 Z" fill="#0047a0" />
          <rect x="5" y="5" width="5" height="1.2" transform="rotate(-35 7.5 5.6)" fill="#111" />
          <rect x="26" y="5" width="5" height="1.2" transform="rotate(35 28.5 5.6)" fill="#111" />
          <rect x="5" y="19" width="5" height="1.2" transform="rotate(35 7.5 19.6)" fill="#111" />
          <rect x="26" y="19" width="5" height="1.2" transform="rotate(-35 28.5 19.6)" fill="#111" />
        </svg>
      </div>
    );
  }

  if (code === 'TH') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex flex-col shrink-0`}
        aria-label="Thailand Flag"
      >
        <div className="h-[16%] bg-[#a51931]" />
        <div className="h-[16%] bg-[#f4f5f8]" />
        <div className="h-[36%] bg-[#2d2a4a]" />
        <div className="h-[16%] bg-[#f4f5f8]" />
        <div className="h-[16%] bg-[#a51931]" />
      </div>
    );
  }

  if (code === 'VN') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Vietnam Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#da251d" />
          <polygon
            points="18,6 19.9,11.4 25.6,11.4 21,14.7 22.7,20.2 18,16.9 13.3,20.2 15,14.7 10.4,11.4 16.1,11.4"
            fill="#ffff00"
          />
        </svg>
      </div>
    );
  }

  if (code === 'FR') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs flex shrink-0`}
        aria-label="France Flag"
      >
        <div className="flex-1 bg-[#0055a4]" />
        <div className="flex-1 bg-white" />
        <div className="flex-1 bg-[#ef4135]" />
      </div>
    );
  }

  if (code === 'SE') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Sweden Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#006aa7" />
          <rect x="10" y="0" width="5" height="26" fill="#fecc00" />
          <rect x="0" y="10.5" width="36" height="5" fill="#fecc00" />
        </svg>
      </div>
    );
  }

  if (code === 'CH') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="Switzerland Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="26" fill="#d52b1e" />
          <rect x="15.5" y="5" width="5" height="16" fill="#ffffff" />
          <rect x="10" y="10.5" width="16" height="5" fill="#ffffff" />
        </svg>
      </div>
    );
  }

  if (code === 'ZA') {
    return (
      <div
        className={`${sizeClass} rounded-sm overflow-hidden border border-slate-200 shadow-xs shrink-0`}
        aria-label="South Africa Flag"
      >
        <svg viewBox="0 0 36 26" className="w-full h-full block">
          <rect width="36" height="13" fill="#e03c31" />
          <rect y="13" width="36" height="13" fill="#001489" />
          <polygon points="0,0 16,13 0,26" fill="#007749" />
          <polygon points="0,3 12.5,13 0,23" fill="#ffb81c" />
          <polygon points="0,5 10,13 0,21" fill="#000000" />
          <rect x="14" y="10.5" width="22" height="5" fill="#007749" />
          <rect x="15" y="9" width="21" height="1.5" fill="#ffffff" />
          <rect x="15" y="15.5" width="21" height="1.5" fill="#ffffff" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-lg shrink-0`}
    >
      {flag || '🌐'}
    </div>
  );
};

export const OperatorIcon: React.FC<OperatorIconProps> = ({
  kind,
  flag,
  countryCode,
  sizeClass = 'w-9 h-9',
}) => {
  if (kind === 'airtel') {
    return (
      <div
        className={`${sizeClass} rounded-full bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden shadow-xs p-0.5`}
      >
        <img
          src="./assets/aistudio/image_f640916e.png"
          alt="Airtel"
          className="w-full h-full object-contain"
          draggable={false}
        />
      </div>
    );
  }

  if (kind === 'mtn') {
    return (
      <div
        className={`${sizeClass} rounded-full bg-[#ffcb05] border border-amber-500 flex items-center justify-center shrink-0 shadow-xs`}
      >
        <span className="px-1.5 py-0.5 rounded-full border border-slate-900 text-[9px] font-black text-slate-950 tracking-tight leading-none">
          MTN
        </span>
      </div>
    );
  }

  if (kind === 'flag') {
    return <VectorFlag countryCode={countryCode} flag={flag} sizeClass={sizeClass} />;
  }

  if (kind === 'custom') {
    return (
      <div
        className={`${sizeClass} rounded-full bg-slate-100 border border-slate-300 flex items-center justify-center text-slate-700 shrink-0`}
      >
        <Settings className="w-4 h-4" />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full overflow-hidden flex items-center justify-center shrink-0`}
    >
      <img
        src="./nabz-badge-circle.png"
        alt="NABZ"
        className="w-full h-full object-contain"
        draggable={false}
      />
    </div>
  );
};
