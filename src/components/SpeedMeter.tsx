import React from 'react';
import { ConnectionState, TunnelProtocol } from '../types/vpn';
import { Cloud, ArrowDown, ArrowUp, Activity } from 'lucide-react';

interface SpeedMeterProps {
  status: ConnectionState;
  protocol: TunnelProtocol;
  downSpeed: number; // in bytes per sec
  upSpeed: number;   // in bytes per sec
  pingMs: number;
}

export const SpeedMeter: React.FC<SpeedMeterProps> = ({
  status,
  protocol,
  downSpeed,
  upSpeed,
  pingMs,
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
          color: 'text-green-400 dark:text-green-400', // In screenshot it's green "Disconnected" text!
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
      case 'connected':
        return {
          title: protocol,
          subtitle: 'Connected',
          color: 'text-emerald-300 font-black tracking-wide',
        };
      case 'reconnecting':
        return {
          title: protocol,
          subtitle: 'Reconnecting...',
          color: 'text-red-400 animate-pulse',
        };
    }
  };

  const statusInfo = getStatusDisplay();

  return (
    <div className="w-full flex items-center justify-between px-2 sm:px-4 py-2 select-none">
      
      {/* Download Speed */}
      <div className="flex items-center gap-1.5 shrink-0 min-w-[70px]">
        <span className="font-extrabold text-sm sm:text-base tracking-tight font-mono text-white drop-shadow">
          {formatSpeed(downSpeed)}
        </span>
        <div className="relative">
          <Cloud className="w-6 h-6 text-white fill-white/80" />
          <ArrowDown className={`w-3 h-3 absolute inset-0 m-auto text-pink-600 stroke-[3] ${
            status === 'connected' ? 'animate-bounce' : ''
          }`} />
        </div>
      </div>

      {/* Center Status (Matching Screenshot: Hysteria Http / Disconnected) */}
      <div className="text-center px-2 flex-1">
        <div className="text-xs sm:text-sm font-black text-white/95 tracking-wide drop-shadow-sm">
          {statusInfo.title}
        </div>
        <div 
          className={`text-base sm:text-lg font-black leading-tight drop-shadow-md ${statusInfo.color}`}
          style={{ textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}
        >
          {statusInfo.subtitle}
        </div>
        {status === 'connected' && (
          <div className="flex items-center justify-center gap-1 text-[11px] font-mono text-white/90 mt-0.5">
            <Activity className="w-3 h-3 text-emerald-400" />
            <span>Ping: {pingMs}ms</span>
          </div>
        )}
      </div>

      {/* Upload Speed */}
      <div className="flex items-center gap-1.5 shrink-0 min-w-[70px] justify-end">
        <div className="relative">
          <Cloud className="w-6 h-6 text-white fill-white/80" />
          <ArrowUp className={`w-3 h-3 absolute inset-0 m-auto text-pink-600 stroke-[3] ${
            status === 'connected' ? 'animate-bounce' : ''
          }`} />
        </div>
        <span className="font-extrabold text-sm sm:text-base tracking-tight font-mono text-white drop-shadow">
          {formatSpeed(upSpeed)}
        </span>
      </div>

    </div>
  );
};
