import React from 'react';
import { ConnectionState } from '../types/vpn';
import { Power, AlertCircle, Wifi } from 'lucide-react';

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
  const isConnecting =
    status === 'connecting' ||
    status === 'resolving_dns' ||
    status === 'injecting_payload' ||
    status === 'tls_handshake' ||
    status === 'authenticating' ||
    status === 'reconnecting';

  const isConnected = status === 'connected';
  const isError = status === 'error';

  const statusText =
    status === 'reconnecting'
      ? 'WAIT'
      : isConnecting
      ? 'WAIT'
      : isConnected
      ? 'STOP'
      : isError
      ? 'RETRY'
      : 'START';

  return (
    <div className="w-full flex flex-col items-center justify-center select-none">
      {/* Outer translucent bezel ring */}
      <div className="relative flex items-center justify-center w-[128px] h-[128px] rounded-full bg-black/22 p-[6px] shadow-[inset_0_2px_6px_rgba(0,0,0,0.45)]">
        {isConnecting && (
          <div className="absolute inset-0 rounded-full border-2 border-white/80 border-t-transparent animate-spin pointer-events-none" />
        )}

        <button
          type="button"
          onClick={onToggle}
          aria-label={isConnected ? 'Stop VPN' : 'Start VPN'}
          className={`group relative w-full h-full rounded-full flex flex-col items-center justify-center transition-transform duration-150 active:scale-95 cursor-pointer focus:outline-none border-[2px] overflow-hidden ${
            isConnected
              ? 'bg-gradient-to-b from-[#49c628] via-[#269908] to-[#126b00] border-[#b7ff9e]/90 shadow-[0_6px_20px_rgba(0,0,0,0.42),inset_0_2px_4px_rgba(255,255,255,0.48),inset_0_-6px_10px_rgba(0,60,0,0.45)]'
              : isConnecting
              ? 'bg-gradient-to-b from-[#fbbf24] via-[#d97706] to-[#92400e] border-[#fde68a]/90 shadow-[0_6px_20px_rgba(0,0,0,0.42),inset_0_2px_4px_rgba(255,255,255,0.45)]'
              : 'bg-gradient-to-b from-[#ef4444] via-[#c81616] to-[#7f0c0c] border-[#fca5a5]/85 shadow-[0_6px_20px_rgba(0,0,0,0.42),inset_0_2px_4px_rgba(255,255,255,0.42),inset_0_-6px_10px_rgba(80,0,0,0.45)]'
          }`}
        >
          {/* Glossy Top Crescent Highlight */}
          <span
            aria-hidden="true"
            className="absolute top-[3px] left-2.5 right-2.5 h-[48%] rounded-full bg-gradient-to-b from-white/35 via-white/10 to-transparent pointer-events-none"
          />

          <div className="relative z-10 flex flex-col items-center justify-center pt-0.5">
            <Power
              className={`w-10 h-10 text-white stroke-[2.5] drop-shadow-xs ${
                isConnecting ? 'animate-pulse' : 'group-hover:scale-105 transition-transform'
              }`}
            />
            <span className="mt-0.5 font-bold uppercase tracking-wider text-[15px] leading-tight text-white drop-shadow-xs">
              {statusText}
            </span>
          </div>
        </button>
      </div>

      {/* Signal bars + Ping */}
      <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-white/95 tabular-nums">
        <Wifi className="w-3.5 h-3.5 text-white" />
        <span>Ping: {typeof pingMs === 'number' && pingMs > 0 ? `${pingMs}ms` : '--ms'}</span>
      </div>

      {isError && errorMessage && (
        <div className="mt-1 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-950/90 border border-rose-300/40 text-rose-100 text-[11px] max-w-xs">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-300" />
          <span className="truncate">{errorMessage}</span>
        </div>
      )}
    </div>
  );
};
