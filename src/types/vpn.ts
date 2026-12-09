export type TunnelProtocol =
  | 'NABZ Turbo Tunnel'
  | 'Encrypted Shield'
  | 'YouTube Ad-Shield'
  | 'NABZ Secure Tunnel'
  | 'NABZ Media Shield'
  | 'Hysteria Turbo Tunnel'
  | 'Hysteria2 QUIC-TLS'
  | 'Hysteria Http'
  | 'Encrypted DNS Shield (DoH/DoT)'
  | 'YouTube Ad-Shield (DoH + Filter)'
  | 'DNS-over-HTTPS'
  | 'DNS-over-TLS'
  | 'Safe Traffic Shield'
  | 'V2Ray VLESS-WS-TLS'
  | 'V2Ray VLESS-TLS'
  | 'V2Ray Trojan-TLS'
  | 'SOCKS5 Tunnel'
  | 'HTTP CONNECT Tunnel'
  | 'OpenVPN Secure Tunnel'
  | 'WireGuard (Authorized Gateway)'
  | 'WireGuard (Export Only)'
  | 'Hysteria 2 (Export Only)';

export type TunnelMode =
  | 'hysteria-http'
  | 'hysteria2'
  | 'dns-shield'
  | 'vless-ws-tls'
  | 'vless-tls'
  | 'trojan-tls'
  | 'socks5'
  | 'http-connect'
  | 'openvpn';

export type ConnectivityClassification =
  | 'NO_PHYSICAL_NETWORK'
  | 'NO_INTERNET'
  | 'RESTRICTED_OR_CAPTIVE'
  | 'FULL_INTERNET'
  | 'SERVER_UNAVAILABLE'
  | 'AUTH_FAILED'
  | 'UNKNOWN';

export interface VPNServer {
  id: string;
  name: string;
  subtitle?: string;
  badgeText?: string;
  badgeVariant?: 'random' | 'premium' | 'standard';
  iconKind?: 'nabz' | 'flag';
  country: string;
  countryCode: string;
  flag: string;
  host: string;
  ip: string;
  port: number;
  dns?: string;
  secondaryDns?: string;
  dohPath?: string;
  tunnelMode?: TunnelMode;
  tunnelPath?: string;
  authUser?: string;
  authSecret?: string;
  adBlockEnabled?: boolean;
  youtubeAdFreeRegion?: boolean;
  speedMbps?: number;
  ovpnBase64?: string;
  ovpnProto?: 'tcp' | 'udp';
  operator?: string;
  sessions?: number;
  isCustomTunnel?: boolean;
  category: 'hysteria-tunnel' | 'dns-shield' | 'vpn-gateway' | 'custom-dns' | 'v2ray-tunnel' | 'openvpn-relay';
  isFullVpnGateway: boolean;
  provisioned: boolean;
  regionLabel?: string;
  loadPct?: number | null;
  packetLossPct?: number | null;
  jitterMs?: number | null;
  latencyMs?: number | null;
  latencySource?: 'measured' | 'estimated' | 'unprobed';
  reachable?: boolean;
  supportedInNativeEngine: boolean;
  safetyFeature?: string;
  protocols: TunnelProtocol[];
}

export interface NetworkPayload {
  id: string;
  name: string;
  operator: string;
  country: string;
  iconType: 'nabz' | 'airtel' | 'mtn' | 'dns' | 'shield' | 'lock' | 'wireguard' | 'custom';
  description: string;
  sniBugHost: string;
  dnsIp?: string;
  dohPath?: string;
  protocol: TunnelProtocol;
  recommendedPort: number;
  strictEncryptedDns: boolean;
  killSwitchEnabled: boolean;
  adBlockEnabled?: boolean;
  supportedInNativeEngine: boolean;
  unsupportedReason?: string;
}

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'resolving_dns'
  | 'injecting_payload'
  | 'tls_handshake'
  | 'authenticating'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface ConnectionLog {
  id: string;
  timestamp: string;
  message: string;
  level: 'info' | 'success' | 'warn' | 'error';
}

export interface ConfigBundlePayload {
  version: string;
  issuedAt: string;
  servers: VPNServer[];
  payloads: NetworkPayload[];
  bundleSha256: string;
}

export interface UpdateManifest {
  latestVersion: string;
  latestVersionCode: number;
  configVersion: string;
  minSupportedSdk: number;
  minSupportedVersionCode?: number;
  mandatory?: boolean;
  publishedAt: string;
  releaseNotes: string[];
  apkAvailable: boolean;
  apkUrl: string;
  apkSizeBytes: number;
  apkSha256: string | null;
  signingCertSha256: string | null;
  onlineNodes: number;
  totalNodes: number;
  provisionedGateways: number;
  totalGatewaySlots: number;
  configBundle: ConfigBundlePayload;
}

export type SpeedTestMode = 'normal' | 'vpn';

export interface SpeedTestMetrics {
  mode: SpeedTestMode;
  pingMs: number;
  minPingMs: number;
  jitterMs: number;
  packetLossPct: number;
  downloadMbps: number;
  uploadMbps: number;
  durationSec: number;
  serverName: string;
  vpnConnected: boolean;
  vpnProtocol: string;
  vpnLatencyMs: number | null;
  externalLatencyMs: number | null;
  bytesTransferred: number;
  testedAt: string;
}

export interface HotshareClient {
  id: string;
  ip: string;
  protocol: 'HTTP' | 'SOCKS5';
  targetHost: string;
  bytesUp: number;
  bytesDown: number;
  connectedSec: number;
}

export interface HotshareStatus {
  running: boolean;
  supported: boolean;
  gatewayIp: string;
  httpPort: number;
  socks5Port: number;
  authEnabled: boolean;
  viaVpnDns: boolean;
  viaFullVpnTunnel?: boolean;
  vpnTunnelMode?: string;
  vpnConnected: boolean;
  stopOnVpnDrop: boolean;
  activeClients: number;
  totalConnections: number;
  bytesUp: number;
  bytesDown: number;
  uptimeSec: number;
  clients: HotshareClient[];
  error?: string | null;
  limitationNote?: string;
}

export interface HotshareConfig {
  enabled: boolean;
  localIp: string;
  port: number;
  socks5Port: number;
}

export type SecurityIndicatorStatus =
  | 'Protection active'
  | 'DNS Shield Only'
  | 'Protection unavailable'
  | 'Checking'
  | 'Unsupported'
  | 'Verification Failed';

export interface SecurityIndicator {
  key:
    | 'encryption'
    | 'dns'
    | 'ipv4'
    | 'ipv6'
    | 'killSwitch'
    | 'serverAuth'
    | 'connection'
    | 'configIntegrity'
    | 'privacyMode';
  label: string;
  status: SecurityIndicatorStatus;
  detail: string;
}

export interface PrivacyAuditReport {
  checkedAt: string;
  cipherSuite: string;
  tlsProtocol: string;
  serverHost: string;
  serverCertSha256: string;
  serverVerified: boolean;
  activeDns: string;
  strictEncryptedDns: boolean;
  dnsLeakDetected: boolean;
  dohWorking: boolean;
  isFullVpnGateway: boolean;
  tunnelMode: TunnelMode;
  publicIpv4: string | null;
  publicIpv6: string | null;
  ipv6LeakBlocked: boolean;
  killSwitchEngaged: boolean;
  configIntegrityVerified: boolean;
  zeroLogMode: boolean;
  indicators: SecurityIndicator[];
}

export type DeviceFrameType = 'none' | 'android' | 'ios';
export type AppTheme = 'magenta' | 'dark' | 'green' | 'blue';
