import React, { useId } from 'react';
import type { ConnectionState, ConnectivityClassification } from '../types/vpn';

interface SpeedMeterProps {
  downBps: number;
  upBps: number;
  protocol: string;
  status: ConnectionState;
  networkClass?: ConnectivityClassification;
}

function formatRate(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0.0 B/s';
  if (bps < 1024) return `${bps.toFixed(1)} B/s`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
}

const ShadedCloudIcon: React.FC<{ direction: 'down' | 'up'; active: boolean }> = ({
  direction,
  active,
}) => {
  const uid = useId().replace(/:/g, '');
  const maskId = `nabz-cloud-${direction}-${uid}`;
  const isInverted = direction === 'up';
  const arrowD = 'M14.5 11.2v5.4h-2.1l3.6 3.7 3.6-3.7h-2.1v-5.4h-3z';

  return (
    <svg
      viewBox="0 0 32 24"
      className="w-[clamp(22px,3.4dvh,28px)] h-[clamp(16px,2.5dvh,20px)] shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={`${maskId}-grad`}
          x1="0"
          y1={isInverted ? '1' : '0'}
          x2="0"
          y2={isInverted ? '0' : '1'}
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="72%" stopColor="#f1f5f9" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
        <mask id={maskId}>
          <rect x="0" y="0" width="32" height="24" fill="white" />
          <g transform={isInverted ? 'rotate(180 16 12)' : undefined}>
            <g className={active ? (isInverted ? 'animate-arrow-up' : 'animate-arrow-down') : ''}>
              {active && (
                <animateTransform
                  attributeName="transform"
                  type="translate"
                  values="0 -2.2; 0 2.5; 0 -2.2"
                  dur="0.95s"
                  repeatCount="indefinite"
                />
              )}
              <path d={arrowD} fill="black" />
            </g>
          </g>
        </mask>
      </defs>
      <path
        transform={isInverted ? 'rotate(180 16 12)' : undefined}
        d="M9.5 21.5h13.8c3.1 0 5.7-2.4 5.7-5.5 0-2.7-1.9-4.9-4.5-5.4-.7-4-4.2-7.1-8.5-7.1-3.8 0-7 2.4-8.1 5.9-.3-.1-.7-.1-1-.1-3.1 0-5.6 2.5-5.6 5.6 0 3.4 2.8 6.6 8.2 6.6z"
        fill={`url(#${maskId}-grad)`}
        mask={`url(#${maskId})`}
      />
    </svg>
  );
};

export const SpeedMeter: React.FC<SpeedMeterProps> = ({
  downBps,
  upBps,
  protocol,
  status,
}) => {
  const isConnecting =
    status === 'connecting' ||
    status === 'resolving_dns' ||
    status === 'injecting_payload' ||
    status === 'tls_handshake' ||
    status === 'authenticating' ||
    status === 'reconnecting';

  const isConnected = status === 'connected';

  const statusLabel = isConnected
    ? 'Connected'
    : status === 'reconnecting'
    ? 'Reconnecting...'
    : isConnecting
    ? 'Connecting...'
    : 'Disconnected';

  const statusClass = isConnected
    ? 'text-[#27e23d]'
    : isConnecting
    ? 'text-amber-300'
    : 'text-white/95';

  return (
    <div className="w-full text-center text-white select-none">
      <div className="text-[clamp(11px,1.6dvh,13px)] font-semibold text-white/95 tracking-wide drop-shadow-xs truncate px-2">
        {protocol}
      </div>

      <div className="flex items-center justify-between gap-2 px-2 mt-0.5">
        <div className="flex items-center gap-1 min-w-0">
          <ShadedCloudIcon direction="down" active={isConnected} />
          <span className="text-[clamp(10.5px,1.5dvh,12px)] font-semibold tabular-nums whitespace-nowrap">
            {formatRate(downBps)}
          </span>
        </div>

        <span className={`text-[clamp(17px,2.6dvh,21px)] font-extrabold tracking-tight leading-none ${statusClass}`}>
          {statusLabel}
        </span>

        <div className="flex items-center gap-1 min-w-0 justify-end">
          <ShadedCloudIcon direction="up" active={isConnected} />
          <span className="text-[clamp(10.5px,1.5dvh,12px)] font-semibold tabular-nums whitespace-nowrap">
            {formatRate(upBps)}
          </span>
        </div>
      </div>
    </div>
  );
};
