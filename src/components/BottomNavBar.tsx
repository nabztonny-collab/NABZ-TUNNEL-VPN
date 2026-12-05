import React from 'react';
import { RefreshCw, Gauge, Radio, Network } from 'lucide-react';

interface BottomNavBarProps {
  onOpenUpdate: () => void;
  onOpenSpeedTest: () => void;
  onOpenHotshare: () => void;
  onOpenPrivacy: () => void;
  hasUpdateBadge?: boolean;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  onOpenUpdate,
  onOpenSpeedTest,
  onOpenHotshare,
  onOpenPrivacy,
  hasUpdateBadge = false,
}) => {
  const items = [
    {
      label: 'Update',
      icon: RefreshCw,
      bg: 'bg-[#e6007a]',
      onClick: onOpenUpdate,
      badge: hasUpdateBadge,
    },
    {
      label: 'Speed Test',
      icon: Gauge,
      bg: 'bg-[#0099db]',
      onClick: onOpenSpeedTest,
      badge: false,
    },
    {
      label: 'Hotshare',
      icon: Radio,
      bg: 'bg-[#8b00e8]',
      onClick: onOpenHotshare,
      badge: false,
    },
    {
      label: 'Privacy',
      icon: Network,
      bg: 'bg-[#1066e5]',
      onClick: onOpenPrivacy,
      badge: false,
    },
  ];

  return (
    <div className="w-full px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0">
      <nav
        aria-label="Tools Navigation"
        className="w-full rounded-[28px] bg-white shadow-[0_8px_24px_rgba(0,0,0,0.28)] px-3 py-2 grid grid-cols-4 gap-1"
      >
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="flex flex-col items-center justify-center py-0.5 rounded-2xl hover:bg-slate-100 active:scale-95 transition cursor-pointer relative"
            >
              <div
                className={`relative w-[clamp(38px,5.5dvh,46px)] h-[clamp(38px,5.5dvh,46px)] rounded-2xl ${item.bg} text-white flex items-center justify-center shadow-sm mb-0.5`}
              >
                <Icon className="w-[clamp(18px,2.6dvh,22px)] h-[clamp(18px,2.6dvh,22px)] stroke-[2.2]" />
                {item.badge && (
                  <span
                    aria-label="Update available"
                    className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow-xs animate-pulse"
                  />
                )}
              </div>
              <span className="text-[clamp(10px,1.4dvh,11.5px)] font-bold tracking-tight text-slate-900 whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
