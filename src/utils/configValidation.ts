import type { ConfigBundlePayload, NetworkPayload, VPNServer } from '../types/vpn';

export function isPrivateIpv4Browser(ip: string): boolean {
  const parts = ip.trim().split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

export function buildCanonicalConfigString(bundle: {
  version: string;
  issuedAt: string;
  servers: VPNServer[];
  payloads: NetworkPayload[];
}): string {
  const parts: string[] = [bundle.version, bundle.issuedAt];
  for (const s of bundle.servers) {
    parts.push(
      `S:${String(s.id)}|${String(s.name)}|${String(s.ip || '')}|${Number(s.port)}|${String(s.dns || '')}|${String(s.secondaryDns || '')}|${String(s.host || '')}|${String(s.dohPath || '/dns-query')}|${s.provisioned ? 1 : 0}|${s.supportedInNativeEngine ? 1 : 0}`
    );
  }
  for (const p of bundle.payloads) {
    parts.push(
      `P:${String(p.id)}|${String(p.name)}|${String(p.sniBugHost || '')}|${String(p.dnsIp || '')}|${String(p.dohPath || '/dns-query')}|${String(p.protocol || '')}|${Number(p.recommendedPort || 443)}|${p.strictEncryptedDns ? 1 : 0}|${p.killSwitchEnabled ? 1 : 0}|${p.supportedInNativeEngine ? 1 : 0}`
    );
  }
  return parts.join('\n');
}

async function sha256HexBrowser(input: string): Promise<string | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return null;
  }
  const encoded = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const ALLOWED_BROWSER_TUNNEL_MODES = new Set([
  'dns-shield',
  'hysteria-http',
  'hysteria2',
  'vless-ws-tls',
  'vless-tls',
  'trojan-tls',
  'socks5',
  'http-connect',
  'openvpn',
]);

export async function validateConfigBundleBrowser(
  raw: unknown
): Promise<{ ok: true; bundle: ConfigBundlePayload } | { ok: false; error: string }> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed configuration bundle payload' };
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  const issuedAt = typeof obj.issuedAt === 'string' ? obj.issuedAt.trim() : '';
  const bundleSha256 = typeof obj.bundleSha256 === 'string' ? obj.bundleSha256.trim().toLowerCase() : '';

  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    return { ok: false, error: 'Invalid configuration semantic version' };
  }
  if (!issuedAt || Number.isNaN(Date.parse(issuedAt))) {
    return { ok: false, error: 'Invalid configuration timestamp' };
  }
  if (!/^[a-f0-9]{64}$/.test(bundleSha256)) {
    return { ok: false, error: 'Missing SHA-256 configuration integrity digest' };
  }
  if (!Array.isArray(obj.servers) || obj.servers.length === 0 || obj.servers.length > 100) {
    return { ok: false, error: 'Server list missing or invalid' };
  }
  if (!Array.isArray(obj.payloads) || obj.payloads.length === 0 || obj.payloads.length > 50) {
    return { ok: false, error: 'Profile list missing or invalid' };
  }

  const seenServerIds = new Set<string>();
  for (const item of obj.servers) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Malformed server entry' };
    const s = item as Record<string, unknown>;
    const srvId = typeof s.id === 'string' ? s.id.trim() : '';
    if (!srvId || typeof s.name !== 'string' || !s.name.trim()) {
      return { ok: false, error: 'Server entry missing id or name' };
    }
    if (seenServerIds.has(srvId)) {
      return { ok: false, error: `Duplicate server ID in bundle: ${srvId}` };
    }
    seenServerIds.add(srvId);
    if (typeof s.tunnelMode === 'string' && s.tunnelMode.trim() && !ALLOWED_BROWSER_TUNNEL_MODES.has(s.tunnelMode.trim())) {
      return { ok: false, error: `Unsupported protocol mode in server ${srvId}` };
    }
    const port = Number(s.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: `Invalid port in server ${srvId}` };
    }
    if (Boolean(s.provisioned)) {
      const ip = typeof s.ip === 'string' ? s.ip.trim() : '';
      if (!ip || isPrivateIpv4Browser(ip)) {
        return { ok: false, error: `Blocked private or invalid IP in server ${srvId}` };
      }
    }
  }

  const seenPayloadIds = new Set<string>();
  for (const item of obj.payloads) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Malformed profile entry' };
    const p = item as Record<string, unknown>;
    const pid = typeof p.id === 'string' ? p.id.trim() : '';
    if (!pid || typeof p.name !== 'string' || !p.name.trim()) {
      return { ok: false, error: 'Profile entry missing id or name' };
    }
    if (seenPayloadIds.has(pid)) {
      return { ok: false, error: `Duplicate profile ID in bundle: ${pid}` };
    }
    seenPayloadIds.add(pid);
    const port = Number(p.recommendedPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: `Invalid recommendedPort in profile ${pid}` };
    }
  }

  const canonical = buildCanonicalConfigString({
    version,
    issuedAt,
    servers: obj.servers as VPNServer[],
    payloads: obj.payloads as NetworkPayload[],
  });
  const computed = await sha256HexBrowser(canonical);
  if (computed !== null && computed !== bundleSha256) {
    return { ok: false, error: 'Configuration SHA-256 integrity checksum mismatch (rejected)' };
  }

  return {
    ok: true,
    bundle: {
      version,
      issuedAt,
      servers: obj.servers as VPNServer[],
      payloads: obj.payloads as NetworkPayload[],
      bundleSha256,
    },
  };
}

export function hasConfigBundleContentChanged(
  remoteBundle: ConfigBundlePayload | undefined | null,
  currentServers: VPNServer[],
  currentPayloads: NetworkPayload[]
): boolean {
  if (!remoteBundle || !Array.isArray(remoteBundle.servers) || !Array.isArray(remoteBundle.payloads)) {
    return false;
  }
  const serverKey = (s: VPNServer) =>
    `${s.id}|${s.name}|${s.ip}|${s.port}|${s.host || ''}|${s.dns || ''}|${s.tunnelMode || ''}|${s.category || ''}`;
  const payloadKey = (p: NetworkPayload) =>
    `${p.id}|${p.name}|${p.sniBugHost}|${p.dnsIp}|${p.protocol}|${p.recommendedPort}`;

  const localServerMap = new Map<string, string>();
  for (const s of currentServers) {
    if (s && s.id && !s.id.startsWith('custom-') && !s.id.startsWith('ovpn-')) {
      localServerMap.set(s.id, serverKey(s));
    }
  }
  const remoteServerMap = new Map<string, string>();
  for (const s of remoteBundle.servers) {
    if (s && s.id) {
      remoteServerMap.set(s.id, serverKey(s));
    }
  }
  if (localServerMap.size !== remoteServerMap.size) return true;
  for (const [id, sig] of remoteServerMap.entries()) {
    if (localServerMap.get(id) !== sig) return true;
  }

  const localPayloadMap = new Map<string, string>();
  for (const p of currentPayloads) {
    if (p && p.id) localPayloadMap.set(p.id, payloadKey(p));
  }
  const remotePayloadMap = new Map<string, string>();
  for (const p of remoteBundle.payloads) {
    if (p && p.id) remotePayloadMap.set(p.id, payloadKey(p));
  }
  if (localPayloadMap.size !== remotePayloadMap.size) return true;
  for (const [id, sig] of remotePayloadMap.entries()) {
    if (localPayloadMap.get(id) !== sig) return true;
  }
  return false;
}

