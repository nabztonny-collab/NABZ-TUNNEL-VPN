export type TunnelProtocol = 
  | 'Hysteria Http'
  | 'SSH Direct'
  | 'SSL / TLS SNI'
  | 'V2Ray VMess'
  | 'V2Ray VLESS'
  | 'WireGuard UDP'
  | 'SlowDNS';

export interface VPNServer {
  id: string;
  name: string;
  country: string;
  countryCode: string; // ISO 2 letter
  flag: string;
  host: string;
  ip: string;
  port: number;
  protocols: TunnelProtocol[];
  pingMs: number;
  loadPercent: number;
  premiumOnly?: boolean;
}

export interface NetworkPayload {
  id: string;
  name: string;
  operator: string;
  country: string;
  iconType: 'airtel' | 'mtn' | 'safaricom' | 'vodacom' | 'cloud' | 'custom';
  description: string;
  sniBugHost: string;
  payloadHeader: string;
  protocol: TunnelProtocol;
  recommendedPort: number;
  requiresKYC?: boolean;
}

export type ConnectionState = 
  | 'disconnected'
  | 'connecting'
  | 'resolving_dns'
  | 'injecting_payload'
  | 'tls_handshake'
  | 'authenticating'
  | 'connected'
  | 'disconnecting'
  | 'reconnecting'
  | 'error';

export interface ConnectionLog {
  id: string;
  timestamp: string;
  message: string;
  level: 'info' | 'success' | 'warn' | 'error';
}

export interface HotshareConfig {
  enabled: boolean;
  localIp: string;
  port: number;
  authEnabled: boolean;
  socks5Port: number;
  connectedClients: number;
}

export type DeviceFrameType = 'none' | 'android' | 'ios';
export type AppTheme = 'nabz-magenta' | 'cyber-oled' | 'ios-glass';
