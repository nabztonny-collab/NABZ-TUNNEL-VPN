import type { TunnelProtocol, VPNServer } from '../types/vpn';
import { isPrivateIpv4Browser } from './configValidation';

const YOUTUBE_AD_FREE_COUNTRIES = new Set(['MD', 'AL', 'RU', 'BY', 'MM']);

const COUNTRY_NAME_MAP: Record<string, { name: string; flag: string }> = {
  MD: { name: 'Moldova', flag: '🇲🇩' },
  AL: { name: 'Albania', flag: '🇦🇱' },
  RU: { name: 'Russia', flag: '🇷🇺' },
  RO: { name: 'Romania', flag: '🇷🇴' },
  DE: { name: 'Germany', flag: '🇩🇪' },
  GB: { name: 'United Kingdom', flag: '🇬🇧' },
  US: { name: 'United States', flag: '🇺🇸' },
  NL: { name: 'Netherlands', flag: '🇳🇱' },
  CA: { name: 'Canada', flag: '🇨🇦' },
  SG: { name: 'Singapore', flag: '🇸🇬' },
  JP: { name: 'Japan', flag: '🇯🇵' },
  KR: { name: 'South Korea', flag: '🇰🇷' },
  FR: { name: 'France', flag: '🇫🇷' },
  CH: { name: 'Switzerland', flag: '🇨🇭' },
  SE: { name: 'Sweden', flag: '🇸🇪' },
  BY: { name: 'Belarus', flag: '🇧🇾' },
  UG: { name: 'Uganda', flag: '🇺🇬' },
  KE: { name: 'Kenya', flag: '🇰🇪' },
  ZA: { name: 'South Africa', flag: '🇿🇦' },
  NG: { name: 'Nigeria', flag: '🇳🇬' },
  AE: { name: 'United Arab Emirates', flag: '🇦🇪' },
  TR: { name: 'Turkey', flag: '🇹🇷' },
  PL: { name: 'Poland', flag: '🇵🇱' },
  FI: { name: 'Finland', flag: '🇫🇮' },
  AU: { name: 'Australia', flag: '🇦🇺' },
  BR: { name: 'Brazil', flag: '🇧🇷' },
};

export function isYouTubeAdFreeCountryCode(code: string): boolean {
  return YOUTUBE_AD_FREE_COUNTRIES.has((code || '').toUpperCase());
}

export function inferCountryFromText(text: string): {
  code: string;
  name: string;
  flag: string;
} {
  const upper = String(text || '').toUpperCase();
  if (upper.includes('MOLDOVA') || /\bMD\b/.test(upper)) {
    return { code: 'MD', ...COUNTRY_NAME_MAP.MD };
  }
  if (upper.includes('ALBANIA') || /\bAL\b/.test(upper)) {
    return { code: 'AL', ...COUNTRY_NAME_MAP.AL };
  }
  if (upper.includes('RUSSIA') || /\bRU\b/.test(upper)) {
    return { code: 'RU', ...COUNTRY_NAME_MAP.RU };
  }
  if (upper.includes('ROMANIA') || /\bRO\b/.test(upper)) {
    return { code: 'RO', ...COUNTRY_NAME_MAP.RO };
  }
  if (upper.includes('UGANDA') || upper.includes('KAMPALA') || /\bUG\b/.test(upper)) {
    return { code: 'UG', ...COUNTRY_NAME_MAP.UG };
  }
  if (upper.includes('KENYA') || upper.includes('NAIROBI') || /\bKE\b/.test(upper)) {
    return { code: 'KE', ...COUNTRY_NAME_MAP.KE };
  }
  if (upper.includes('SOUTH AFRICA') || upper.includes('JOHANNESBURG') || /\bZA\b/.test(upper)) {
    return { code: 'ZA', ...COUNTRY_NAME_MAP.ZA };
  }
  if (upper.includes('GERMANY') || /\bDE\b/.test(upper)) {
    return { code: 'DE', ...COUNTRY_NAME_MAP.DE };
  }
  if (upper.includes('NETHERLANDS') || /\bNL\b/.test(upper)) {
    return { code: 'NL', ...COUNTRY_NAME_MAP.NL };
  }
  if (upper.includes('UNITED KINGDOM') || /\bUK\b|\bGB\b/.test(upper)) {
    return { code: 'GB', ...COUNTRY_NAME_MAP.GB };
  }
  if (upper.includes('SINGAPORE') || /\bSG\b/.test(upper)) {
    return { code: 'SG', ...COUNTRY_NAME_MAP.SG };
  }
  if (upper.includes('JAPAN') || /\bJP\b/.test(upper)) {
    return { code: 'JP', ...COUNTRY_NAME_MAP.JP };
  }
  if (upper.includes('CANADA') || /\bCA\b/.test(upper)) {
    return { code: 'CA', ...COUNTRY_NAME_MAP.CA };
  }
  if (upper.includes('FRANCE') || /\bFR\b/.test(upper)) {
    return { code: 'FR', ...COUNTRY_NAME_MAP.FR };
  }
  if (upper.includes('UNITED STATES') || /\bUSA\b|\bUS\b/.test(upper)) {
    return { code: 'US', ...COUNTRY_NAME_MAP.US };
  }
  return { code: 'NL', name: 'Custom Region', flag: '🌐' };
}

export function parseTunnelUriToServer(
  rawInput: string,
  fallbackCountryCode?: string
): { ok: true; server: VPNServer } | { ok: false; error: string } {
  const raw = rawInput.trim();
  if (!raw) {
    return { ok: false, error: 'Paste a valid hy2://, hysteria2://, vless://, trojan://, socks5://, or https:// URI.' };
  }

  const lower = raw.toLowerCase();
  let scheme: 'hysteria2' | 'vless' | 'trojan' | 'socks5' | 'http' | null = null;
  if (lower.startsWith('hy2://') || lower.startsWith('hysteria2://') || lower.startsWith('hysteria://')) {
    scheme = 'hysteria2';
  } else if (lower.startsWith('vless://')) scheme = 'vless';
  else if (lower.startsWith('trojan://')) scheme = 'trojan';
  else if (lower.startsWith('socks5://') || lower.startsWith('socks://')) scheme = 'socks5';
  else if (lower.startsWith('https://') || lower.startsWith('http://')) scheme = 'http';

  if (!scheme) {
    return {
      ok: false,
      error: 'Unsupported tunnel scheme. Supported: hy2://, hysteria2://, vless://, trojan://, socks5://, https://',
    };
  }

  let parsed: URL;
  try {
    const normalized = raw
      .replace(/^(hy2|hysteria2|hysteria):\/\//i, 'https://')
      .replace(/^vless:\/\//i, 'https://')
      .replace(/^trojan:\/\//i, 'https://')
      .replace(/^socks5?:\/\//i, 'https://');
    parsed = new URL(normalized);
  } catch {
    return { ok: false, error: 'Malformed tunnel URI syntax.' };
  }

  const host = parsed.hostname.trim();
  const port = Number(parsed.port || (scheme === 'socks5' ? 1080 : 443));
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'Local or internal addresses are blocked for security.' };
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) && isPrivateIpv4Browser(host)) {
    return { ok: false, error: 'Private or loopback IPv4 endpoints are blocked.' };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'Port must be between 1 and 65535.' };
  }

  const hashLabel = decodeURIComponent(parsed.hash.replace(/^#/, '')).trim();
  const authUser = decodeURIComponent(parsed.username || '').trim();
  const authPass = decodeURIComponent(parsed.password || '').trim();
  const params = parsed.searchParams;

  const inferred = fallbackCountryCode
    ? {
        code: fallbackCountryCode.toUpperCase(),
        ...(COUNTRY_NAME_MAP[fallbackCountryCode.toUpperCase()] || {
          name: fallbackCountryCode.toUpperCase(),
          flag: '🌐',
        }),
      }
    : inferCountryFromText(`${hashLabel} ${host}`);

  const adFreeRegion = isYouTubeAdFreeCountryCode(inferred.code);

  if (scheme === 'hysteria2') {
    const authSecret = decodeURIComponent(parsed.username ? (authPass ? `${authUser}:${authPass}` : authUser) : (params.get('auth') || '')).trim();
    if (!authSecret) {
      return { ok: false, error: 'Hysteria2 URI must include an auth token/password before @host:port.' };
    }
    const sni = (params.get('sni') || params.get('peer') || host).trim();
    return {
      ok: true,
      server: {
        id: `custom-hy2-${Date.now().toString(36)}`,
        name: hashLabel || `Hysteria2 ${inferred.name} (${host})`,
        subtitle: adFreeRegion ? 'Hysteria2 • No YouTube Ads Region' : 'Hysteria2 QUIC-TLS High-Speed Tunnel',
        badgeText: adFreeRegion ? 'Ad-Free YT' : 'Hysteria2',
        badgeVariant: 'premium',
        iconKind: 'flag',
        country: inferred.name,
        countryCode: inferred.code,
        flag: inferred.flag,
        host: sni,
        ip: host,
        port,
        dns: '94.140.14.14',
        secondaryDns: '1.1.1.2',
        dohPath: '/dns-query',
        tunnelMode: 'hysteria2',
        authSecret,
        adBlockEnabled: true,
        youtubeAdFreeRegion: adFreeRegion,
        isCustomTunnel: true,
        category: 'hysteria-tunnel',
        isFullVpnGateway: true,
        provisioned: true,
        regionLabel: `${inferred.name} • Hysteria2`,
        supportedInNativeEngine: true,
        safetyFeature: 'Hysteria2 Congestion-Optimized Tunnel + DoH Ad-Shield',
        protocols: ['Hysteria2 QUIC-TLS', 'Hysteria Turbo Tunnel', 'YouTube Ad-Shield (DoH + Filter)'],
      },
    };
  }

  if (scheme === 'vless') {
    const uuid = authUser;
    const cleanHex = uuid.replace(/-/g, '');
    if (!/^[a-f0-9]{32}$/i.test(cleanHex)) {
      return { ok: false, error: 'VLESS URI must include a valid 36-character UUID.' };
    }
    const netType = (params.get('type') || 'tcp').toLowerCase();
    const sni = (params.get('sni') || params.get('host') || host).trim();
    const wsPath = (params.get('path') || '/').trim() || '/';
    const tunnelMode = netType === 'ws' ? 'vless-ws-tls' : 'vless-tls';
    const protocol: TunnelProtocol =
      tunnelMode === 'vless-ws-tls' ? 'V2Ray VLESS-WS-TLS' : 'V2Ray VLESS-TLS';

    return {
      ok: true,
      server: {
        id: `custom-vless-${Date.now().toString(36)}`,
        name: hashLabel || `V2Ray ${inferred.name} (${host})`,
        subtitle: adFreeRegion ? 'V2Ray • No YouTube Ads Region' : `${protocol} Tunnel`,
        badgeText: adFreeRegion ? 'Ad-Free YT' : 'V2Ray',
        badgeVariant: 'premium',
        iconKind: 'flag',
        country: inferred.name,
        countryCode: inferred.code,
        flag: inferred.flag,
        host: sni,
        ip: host,
        port,
        dns: '94.140.14.14',
        secondaryDns: '1.1.1.2',
        dohPath: '/dns-query',
        tunnelMode,
        tunnelPath: wsPath.startsWith('/') ? wsPath : `/${wsPath}`,
        authSecret: uuid,
        adBlockEnabled: true,
        youtubeAdFreeRegion: adFreeRegion,
        isCustomTunnel: true,
        category: 'v2ray-tunnel',
        isFullVpnGateway: true,
        provisioned: true,
        regionLabel: `${inferred.name} • ${protocol}`,
        supportedInNativeEngine: true,
        safetyFeature: `${protocol} + DoH Ad-Shield + IPv6 Sinkhole`,
        protocols: [protocol, 'YouTube Ad-Shield (DoH + Filter)'],
      },
    };
  }

  if (scheme === 'trojan') {
    const password = authUser;
    if (!password) {
      return { ok: false, error: 'Trojan URI must contain a password before @host:port.' };
    }
    const sni = (params.get('sni') || params.get('host') || host).trim();
    return {
      ok: true,
      server: {
        id: `custom-trojan-${Date.now().toString(36)}`,
        name: hashLabel || `Trojan ${inferred.name} (${host})`,
        subtitle: adFreeRegion ? 'Trojan TLS • No YouTube Ads Region' : 'V2Ray Trojan-TLS Tunnel',
        badgeText: adFreeRegion ? 'Ad-Free YT' : 'V2Ray',
        badgeVariant: 'premium',
        iconKind: 'flag',
        country: inferred.name,
        countryCode: inferred.code,
        flag: inferred.flag,
        host: sni,
        ip: host,
        port,
        dns: '94.140.14.14',
        secondaryDns: '1.1.1.2',
        dohPath: '/dns-query',
        tunnelMode: 'trojan-tls',
        authSecret: password,
        adBlockEnabled: true,
        youtubeAdFreeRegion: adFreeRegion,
        isCustomTunnel: true,
        category: 'v2ray-tunnel',
        isFullVpnGateway: true,
        provisioned: true,
        regionLabel: `${inferred.name} • Trojan-TLS`,
        supportedInNativeEngine: true,
        safetyFeature: 'Trojan-TLS (SHA-224 Auth) + DoH Ad-Shield',
        protocols: ['V2Ray Trojan-TLS', 'YouTube Ad-Shield (DoH + Filter)'],
      },
    };
  }

  const tunnelMode = scheme === 'socks5' ? 'socks5' : 'http-connect';
  const protocol: TunnelProtocol =
    tunnelMode === 'socks5' ? 'SOCKS5 Tunnel' : 'HTTP CONNECT Tunnel';

  return {
    ok: true,
    server: {
      id: `custom-${tunnelMode}-${Date.now().toString(36)}`,
      name: hashLabel || `${protocol} (${host})`,
      subtitle: adFreeRegion ? `${inferred.name} • No YouTube Ads` : protocol,
      badgeText: adFreeRegion ? 'Ad-Free YT' : 'Tunnel',
      badgeVariant: 'premium',
      iconKind: 'flag',
      country: inferred.name,
      countryCode: inferred.code,
      flag: inferred.flag,
      host,
      ip: host,
      port,
      dns: '94.140.14.14',
      secondaryDns: '1.1.1.2',
      dohPath: '/dns-query',
      tunnelMode,
      authUser: authUser || undefined,
      authSecret: authPass || undefined,
      adBlockEnabled: true,
      youtubeAdFreeRegion: adFreeRegion,
      isCustomTunnel: true,
      category: 'v2ray-tunnel',
      isFullVpnGateway: true,
      provisioned: true,
      regionLabel: `${inferred.name} • ${protocol}`,
      supportedInNativeEngine: true,
      safetyFeature: `${protocol} + DoH Ad-Shield + IPv6 Leak Guard`,
      protocols: [protocol, 'YouTube Ad-Shield (DoH + Filter)'],
    },
  };
}

export function parseOvpnTextToServer(
  ovpnText: string,
  label?: string,
  countryCode = 'MD'
): { ok: true; server: VPNServer } | { ok: false; error: string } {
  const clean = ovpnText.trim();
  const remoteMatch = clean.match(/^\s*remote\s+([^\s#;]+)\s+(\d+)/im);
  if (!remoteMatch) {
    return { ok: false, error: 'Valid OpenVPN .ovpn file must include a "remote <host> <port>" line.' };
  }
  const host = remoteMatch[1].trim();
  const port = Number(remoteMatch[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'Invalid OpenVPN port.' };
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) && isPrivateIpv4Browser(host)) {
    return { ok: false, error: 'Private OpenVPN server addresses are blocked.' };
  }
  const protoMatch = clean.match(/^\s*proto\s+(tcp|udp)/im);
  const proto = protoMatch?.[1]?.toLowerCase() === 'tcp' ? 'tcp' : 'udp';
  const cc = countryCode.toUpperCase();
  const cInfo = COUNTRY_NAME_MAP[cc] || { name: cc, flag: '🌐' };
  const adFreeRegion = isYouTubeAdFreeCountryCode(cc);
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(clean))) : '';

  return {
    ok: true,
    server: {
      id: `custom-ovpn-${Date.now().toString(36)}`,
      name: label?.trim() || `${cInfo.name} Encrypted Relay`,
      subtitle: adFreeRegion
        ? 'OpenVPN Secure Tunnel • P2P + No YT Ads'
        : `OpenVPN ${proto.toUpperCase()} Secure Tunnel • P2P Ready`,
      badgeText: adFreeRegion ? 'Ad-Free YT' : 'OpenVPN',
      badgeVariant: 'premium',
      iconKind: 'flag',
      country: cInfo.name,
      countryCode: cc,
      flag: cInfo.flag,
      host,
      ip: host,
      port,
      dns: '94.140.14.14',
      secondaryDns: '1.1.1.2',
      tunnelMode: 'openvpn',
      ovpnProto: proto,
      ovpnBase64: b64,
      adBlockEnabled: true,
      youtubeAdFreeRegion: adFreeRegion,
      isCustomTunnel: true,
      category: 'openvpn-relay',
      isFullVpnGateway: true,
      provisioned: true,
      regionLabel: `${cInfo.name} • OpenVPN ${proto.toUpperCase()}`,
      supportedInNativeEngine: false,
      safetyFeature: 'Full-tunnel OpenVPN encryption & P2P traffic enabled',
      protocols: ['OpenVPN Secure Tunnel'],
    },
  };
}

function tryDecodeBase64Text(input: string): string | null {
  const clean = input.replace(/\s+/g, '');
  if (!clean || clean.includes('://') || !/^[A-Za-z0-9+/_=-]{12,}$/.test(clean)) {
    return null;
  }
  try {
    const std = clean.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = std.length % 4;
    const padded = padLen ? std + '='.repeat(4 - padLen) : std;
    const bin =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('binary');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function parseBulkTunnelInput(
  rawText: string,
  fallbackCountryCode?: string
): { servers: VPNServer[]; errors: string[] } {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { servers: [], errors: ['Paste at least one V2Ray URI or subscription text.'] };
  }
  const decoded = tryDecodeBase64Text(trimmed);
  const effectiveText =
    decoded && /(?:vless|trojan|hy2|hysteria2|hysteria|socks5?):\/\//i.test(decoded)
      ? decoded
      : trimmed;

  const lines = effectiveText
    .split(/[\r\n\s]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const servers: VPNServer[] = [];
  const errors: string[] = [];
  let idx = 0;

  for (const line of lines) {
    if (servers.length >= 64) break;
    const res = parseTunnelUriToServer(line, fallbackCountryCode);
    if (res.ok) {
      idx += 1;
      servers.push({
        ...res.server,
        id: `${res.server.id}-${idx}`,
      });
    } else {
      errors.push(res.error);
    }
  }

  return { servers, errors };
}

export function buildManualV2RayServer(params: {
  protocol: 'vless-ws-tls' | 'vless-tls' | 'trojan-tls';
  host: string;
  port: number;
  secret: string;
  path?: string;
  sni?: string;
  name?: string;
  countryCode?: string;
}): { ok: true; server: VPNServer } | { ok: false; error: string } {
  const host = params.host.trim();
  const sni = (params.sni || host).trim();
  const port = Number(params.port || 443);
  const secret = params.secret.trim();
  const wsPath = (params.path || '/ws').trim() || '/';
  const normalizedPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  const label = encodeURIComponent((params.name || '').trim());

  if (!host) return { ok: false, error: 'Enter your V2Ray server domain or public IP.' };
  if (!secret) {
    return {
      ok: false,
      error: params.protocol === 'trojan-tls' ? 'Enter your Trojan password.' : 'Enter your VLESS UUID.',
    };
  }

  const uri =
    params.protocol === 'trojan-tls'
      ? `trojan://${encodeURIComponent(secret)}@${host}:${port}?sni=${encodeURIComponent(sni)}${label ? `#${label}` : ''}`
      : `vless://${encodeURIComponent(secret)}@${host}:${port}?type=${params.protocol === 'vless-ws-tls' ? 'ws' : 'tcp'}&security=tls&sni=${encodeURIComponent(sni)}&path=${encodeURIComponent(normalizedPath)}${label ? `#${label}` : ''}`;

  return parseTunnelUriToServer(uri, params.countryCode);
}

