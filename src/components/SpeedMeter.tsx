import React from 'react';
import { ConnectionState, TunnelProtocol } from '../types/vpn';
import { Cloud, ArrowDown, ArrowUp } from 'lucide-react';

interface SpeedMeterProps {
  status: ConnectionState;
  protocol: TunnelProtocol;
  downSpeed: number; // in bytes per sec
  upSpeed: number;   // in bytes per sec
}

export const SpeedMeter: React.FC<SpeedMeterProps> = ({
  status,
  protocol,
  downSpeed,
  upSpeed,
}) => {
  const formatSpeed = (bytes: number): string => {
    if (bytes === 0) return '0.0 B/s';
    if (bytes < 1024) return `${bytes.toFixed(0)} B/s`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB/s`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB/s`;
  };

  const getStatusDisplay = () => {
    switch (status) {
      case 'disconnected':
        return {
          title: protocol,
          subtitle: 'Disconnected',
          color: 'text-[#22c55e]', // Matches screenshot green Disconnected / Connected
        };
      case 'resolving_dns':
        return {
          title: protocol,
          subtitle: 'Resolving DNS...',
          color: 'text-amber-300 animate-pulse',
        };
      case 'injecting_payload':
        return {
          title: protocol,
          subtitle: 'Injecting Payload...',
          color: 'text-cyan-300 animate-pulse',
        };
      case 'tls_handshake':
        return {
          title: protocol,
          subtitle: 'TLS Handshake...',
          color: 'text-purple-300 animate-pulse',
        };
      case 'authenticating':
        return {
          title: protocol,
          subtitle: 'Authenticating...',
          color: 'text-yellow-300 animate-pulse',
        };
      case 'connecting':
        return {
          title: protocol,
          subtitle: 'Connecting...',
          color: 'text-cyan-300 animate-pulse',
        };
      case 'disconnecting':
        return {
          title: protocol,
          subtitle: 'Disconnecting...',
          color: 'text-amber-400 animate-pulse',
        };
      case 'error':
        return {
          title: protocol,
          subtitle: 'Connection Failed',
          color: 'text-red-400 font-bold',
        };
      case 'connected':
        return {
          title: protocol,
          subtitle: 'Connected',
          color: 'text-[#22c55e] font-black tracking-wide',
        };
      case 'reconnecting':
        return {
          title: protocol,
          subtitle: 'Reconnecting...',
          color: 'text-red-400 animate-pulse',
        };
      default:
        return {
          title: protocol,
          subtitle: 'Disconnected',
          color: 'text-[#22c55e]',
        };
    }
  };

  const statusInfo = getStatusDisplay();

  return (
    <div className="w-full flex items-center justify-between px-3 sm:px-5 py-0.5 select-none">
      {/* 1. Download Speed (Left) */}
      <div className="flex items-center gap-1.5 shrink-0 min-w-[76px]">
        <div className="relative">
          <Cloud className="w-6 h-6 text-white fill-white/90 drop-shadow-sm" />
          <ArrowDown className={`w-3 h-3 absolute inset-0 m-auto text-[#df007a] stroke-[3.5] ${
            status === 'connected' ? 'animate-bounce' : ''
          }`} />
        </div>
        <span className="font-black text-xs sm:text-sm tracking-tight font-sans text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)]">
          {formatSpeed(downSpeed)}
        </span>
      </div>

      {/* 2. Center Status (Protocol & Connected / Disconnected matching screenshot) */}
      <div className="text-center px-2 flex-1">
        <div className="text-[11px] sm:text-xs font-extrabold text-white tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] leading-tight">
          {statusInfo.title}
        </div>
        <div 
          className={`text-sm sm:text-base font-black leading-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)] ${statusInfo.color}`}
        >
          {statusInfo.subtitle}
        </div>
      </div>

      {/* 3. Upload Speed (Right) */}
      <div className="flex items-center gap-1.5 shrink-0 min-w-[76px] justify-end">
        <div className="relative">
          <Cloud className="w-6 h-6 text-white fill-white/90 drop-shadow-sm" />
          <ArrowUp className={`w-3 h-3 absolute inset-0 m-auto text-[#df007a] stroke-[3.5] ${
            status === 'connected' ? 'animate-bounce' : ''
          }`} />
        </div>
        <span className="font-black text-xs sm:text-sm tracking-tight font-sans text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)]">
          {formatSpeed(upSpeed)}
        </span>
      </div>
    </div>
  );
};
