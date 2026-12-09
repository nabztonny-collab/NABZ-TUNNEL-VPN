import crypto from 'crypto';
import net from 'net';
import dns from 'dns';
import { REGIONAL_GATEWAY_SLOTS } from '../data/vpnData.ts';
import type { ConnectivityClassification, VPNServer } from '../types/vpn.ts';

export function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local / Cloud Metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & Reserved
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (version === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
    if (
      clean.startsWith('fe8') ||
      clean.startsWith('fe9') ||
      clean.startsWith('fea') ||
      clean.startsWith('feb')
    ) {
      return true; // Link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true; // Multicast
    if (clean.startsWith('::ffff:')) {
      const v4 = clean.slice(7);
      if (net.isIPv4(v4)) return isPrivateOrReservedIpv4(v4);
    }
    return false;
  }
  return true;
}

export async function validatePublicHttpsUrl(
  rawUrl: string
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let candidate = rawUrl.trim();
  if (!candidate || candidate.length > 2048) {
    return { ok: false, error: 'Invalid or overly long URL' };
  }
  if (!/^https:\/\//i.test(candidate)) {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
      return { ok: false, error: 'Only HTTPS URLs are permitted for diagnostic proxy checks' };
    }
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Malformed target URL' };
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return { ok: false, error: 'Target must use HTTPS without embedded credentials' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Only standard HTTPS port 443 is permitted' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'Local and internal hostnames are blocked' };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: 'Private, loopback, and metadata IP addresses are blocked' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.promises.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, error: 'Hostname could not be resolved' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: 'Target hostname resolved to a blocked private or reserved address' };
      }
    }
  } catch {
    return { ok: false, error: 'DNS lookup failed for target host' };
  }

  return { ok: true, url: parsed };
}

export function computeAdaptiveMtu(
  transport: 'cellular' | 'wifi' | 'vpn' | 'unknown',
  reportedLinkMtu?: number | null
): { mtu: number; mss: number } {
  let base = transport === 'cellular' ? 1380 : transport === 'wifi' ? 1420 : 1380;
  if (typeof reportedLinkMtu === 'number' && Number.isFinite(reportedLinkMtu) && reportedLinkMtu >= 1280) {
    base = Math.min(base, Math.floor(reportedLinkMtu));
  }
  const mtu = Math.max(1280, Math.min(1450, base));
  return { mtu, mss: mtu - 40 };
}

export interface ProbeSample {
  ok: boolean;
  latencyMs?: number;
  error?: string;
}

export interface MultiProbeSummary {
  reachable: boolean;
  avgLatencyMs: number | null;
  jitterMs: number | null;
  packetLossPct: number;
  lastError: string | null;
}

export function computePacketLossAndJitter(samples: ProbeSample[]): MultiProbeSummary {
  if (!samples.length) {
    return { reachable: false, avgLatencyMs: null, jitterMs: null, packetLossPct: 100, lastError: 'No samples' };
  }
  const okLatencies = samples
    .filter((s) => s.ok && typeof s.latencyMs === 'number' && Number.isFinite(s.latencyMs))
    .map((s) => Math.max(1, Math.round(s.latencyMs as number)));

  const lossCount = samples.length - okLatencies.length;
  const packetLossPct = Math.round((lossCount / samples.length) * 100);
  const firstErr = samples.find((s) => !s.ok && s.error)?.error ?? null;

  if (okLatencies.length === 0) {
    return {
      reachable: false,
      avgLatencyMs: null,
      jitterMs: null,
      packetLossPct: 100,
      lastError: firstErr || 'All probes failed',
    };
  }

  const avgLatencyMs = Math.round(okLatencies.reduce((acc, v) => acc + v, 0) / okLatencies.length);
  let jitterMs = 0;
  if (okLatencies.length > 1) {
    let deltaSum = 0;
    for (let i = 1; i < okLatencies.length; i++) {
      deltaSum += Math.abs(okLatencies[i] - okLatencies[i - 1]);
    }
    jitterMs = Math.round(deltaSum / (okLatencies.length - 1));
  }

  return {
    reachable: true,
    avgLatencyMs,
    jitterMs,
    packetLossPct,
    lastError: firstErr,
  };
}

export interface EndpointMetric {
  nodeId: string;
  reachable: boolean;
  avgLatencyMs: number | null;
  jitterMs: number | null;
  packetLossPct: number;
  loadPct?: number | null;
}

export function selectBestEndpoint<T extends EndpointMetric>(candidates: T[]): T | null {
  const viable = candidates.filter((c) => c.reachable && c.avgLatencyMs !== null && c.packetLossPct < 100);
  if (!viable.length) return null;
  viable.sort((a, b) => {
    const scoreA =
      (a.avgLatencyMs ?? 9999) + a.packetLossPct * 25 + (a.jitterMs ?? 0) * 0.5 + (a.loadPct ?? 0) * 0.5;
    const scoreB =
      (b.avgLatencyMs ?? 9999) + b.packetLossPct * 25 + (b.jitterMs ?? 0) * 0.5 + (b.loadPct ?? 0) * 0.5;
    return scoreA - scoreB;
  });
  return viable[0];
}

export interface RawGatewayConfig {
  id: string;
  name?: string;
  country?: string;
  countryCode?: string;
  flag?: string;
  host?: string;
  ip: string;
  port?: number;
  dns?: string;
  secondaryDns?: string;
  tunnelMode?: VPNServer['tunnelMode'];
  tunnelPath?: string;
  authUser?: string;
  authSecret?: string;
  adBlockEnabled?: boolean;
  youtubeAdFreeRegion?: boolean;
  regionLabel?: string;
  loadPct?: number | null;
}

export function loadProvisionedGateways(rawJson?: string): VPNServer[] {
  const slots = REGIONAL_GATEWAY_SLOTS.map((s) => ({ ...s, protocols: [...s.protocols] }));
  if (!rawJson || !rawJson.trim()) {
    return slots;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return slots;
  }
  if (!Array.isArray(parsed)) {
    return slots;
  }

  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const gw = item as RawGatewayConfig;
    const id = typeof gw.id === 'string' ? gw.id.trim() : '';
    const ip = typeof gw.ip === 'string' ? gw.ip.trim() : '';
    const host = typeof gw.host === 'string' ? gw.host.trim() : ip;
    const port = Number(gw.port ?? 51820);

    if (!id || !ip || net.isIP(ip) === 0 || isPrivateOrReservedIp(ip) || !Number.isInteger(port) || port < 1 || port > 65535) {
      continue;
    }

    const tunnelModeRaw = typeof gw.tunnelMode === 'string' ? gw.tunnelMode.trim().toLowerCase() : '';
    const isNativeV2RayMode =
      tunnelModeRaw === 'vless-ws-tls' ||
      tunnelModeRaw === 'vless-tls' ||
      tunnelModeRaw === 'trojan-tls' ||
      tunnelModeRaw === 'hysteria2' ||
      tunnelModeRaw === 'socks5' ||
      tunnelModeRaw === 'http-connect';
    const tunnelMode = (isNativeV2RayMode ? tunnelModeRaw : 'vless-ws-tls') as VPNServer['tunnelMode'];
    const authSecret = typeof gw.authSecret === 'string' ? gw.authSecret.trim() : '';
    const authUser = typeof gw.authUser === 'string' ? gw.authUser.trim() : '';
    const tunnelPath = typeof gw.tunnelPath === 'string' && gw.tunnelPath.trim() ? gw.tunnelPath.trim() : '/';
    const nativeV2RayReady =
      (tunnelModeRaw === 'socks5' || tunnelModeRaw === 'http-connect') ||
      ((tunnelModeRaw === 'vless-ws-tls' || tunnelModeRaw === 'vless-tls' || tunnelModeRaw === 'trojan-tls' || tunnelModeRaw === 'hysteria2') && authSecret.length > 0);
    const protocolLabel =
      tunnelModeRaw === 'vless-ws-tls'
        ? 'V2Ray VLESS-WS-TLS'
        : tunnelModeRaw === 'vless-tls'
        ? 'V2Ray VLESS-TLS'
        : tunnelModeRaw === 'trojan-tls'
        ? 'V2Ray Trojan-TLS'
        : tunnelModeRaw === 'hysteria2'
        ? 'Hysteria2 QUIC-TLS'
        : 'WireGuard (Authorized Gateway)';

    const idx = slots.findIndex((s) => s.id === id);
    const updated: VPNServer = {
      id,
      name: typeof gw.name === 'string' && gw.name.trim() ? gw.name.trim() : slots[idx]?.name || id,
      country: typeof gw.country === 'string' && gw.country.trim() ? gw.country.trim() : slots[idx]?.country || 'Custom Region',
      countryCode:
        typeof gw.countryCode === 'string' && gw.countryCode.trim()
          ? gw.countryCode.trim().slice(0, 4).toUpperCase()
          : slots[idx]?.countryCode || 'XX',
      flag: typeof gw.flag === 'string' && gw.flag.trim() ? gw.flag.trim() : slots[idx]?.flag || '🌐',
      host,
      ip,
      port,
      dns: typeof gw.dns === 'string' && net.isIP(gw.dns.trim()) ? gw.dns.trim() : '94.140.14.14',
      secondaryDns:
        typeof gw.secondaryDns === 'string' && net.isIP(gw.secondaryDns.trim()) ? gw.secondaryDns.trim() : '1.1.1.2',
      tunnelMode,
      tunnelPath,
      ...(authUser ? { authUser } : {}),
      ...(authSecret ? { authSecret } : {}),
      adBlockEnabled: typeof gw.adBlockEnabled === 'boolean' ? gw.adBlockEnabled : true,
      youtubeAdFreeRegion: Boolean(gw.youtubeAdFreeRegion),
      category: nativeV2RayReady ? 'v2ray-tunnel' : 'vpn-gateway',
      isFullVpnGateway: true,
      provisioned: true,
      regionLabel:
        typeof gw.regionLabel === 'string' && gw.regionLabel.trim()
          ? gw.regionLabel.trim()
          : slots[idx]?.regionLabel || (nativeV2RayReady ? protocolLabel : 'Authorized WireGuard Gateway'),
      loadPct:
        typeof gw.loadPct === 'number' && Number.isFinite(gw.loadPct)
          ? Math.max(0, Math.min(100, Math.round(gw.loadPct)))
          : null,
      packetLossPct: null,
      jitterMs: null,
      supportedInNativeEngine: nativeV2RayReady,
      safetyFeature: nativeV2RayReady
        ? `${protocolLabel} + TLS 1.3 + DoH Ad-Shield`
        : 'Provisioned Authorized WireGuard Gateway (Keypair Config Required)',
      protocols: [protocolLabel as any],
    };

    if (idx >= 0) {
      slots[idx] = updated;
    } else {
      slots.push(updated);
    }
  }

  return slots;
}

export function classifyServerProbeState(args: {
  dnsOk: boolean;
  http204Status: number | null;
  http204Redirect?: boolean;
}): ConnectivityClassification {
  const { dnsOk, http204Status, http204Redirect } = args;
  if (http204Redirect || (http204Status !== null && http204Status >= 300 && http204Status < 400)) {
    return 'RESTRICTED_OR_CAPTIVE';
  }
  if (http204Status === 204 || http204Status === 200) {
    return 'FULL_INTERNET';
  }
  if (!dnsOk && http204Status === null) {
    return 'NO_INTERNET';
  }
  if (dnsOk && http204Status === null) {
    return 'RESTRICTED_OR_CAPTIVE';
  }
  return 'SERVER_UNAVAILABLE';
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      this.buckets.set(key, active);
      const oldest = active[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    active.push(now);
    this.buckets.set(key, active);
    if (this.buckets.size > 2000) {
      for (const [k, list] of this.buckets.entries()) {
        if (!list.some((ts) => ts > cutoff)) {
          this.buckets.delete(k);
        }
      }
    }
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSec: 0,
    };
  }
}

export interface SecurityAuditEvent {
  id: string;
  timestamp: string;
  event: string;
  actor: string;
  outcome: 'allow' | 'deny' | 'rotate';
  detail: string;
}

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

export function hashPasswordScrypt(password: string, salt?: string): { salt: string; hashHex: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64, SCRYPT_PARAMS);
  return { salt: usedSalt, hashHex: derived.toString('hex') };
}

export function verifyPasswordScrypt(password: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function sanitizeAuditText(raw: string): string {
  return String(raw || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(password|secret|privateKey|token)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .slice(0, 200);
}

export class AdminAuthManager {
  private signingSecret: Buffer;
  private keyVersion = 1;
  private adminCred: { salt: string; hashHex: string } | null = null;
  private readonly envConfigured: boolean;
  private events: SecurityAuditEvent[] = [];

  constructor(initialEnvPassword?: string, initialSigningSecret?: string) {
    this.signingSecret = initialSigningSecret
      ? crypto.createHash('sha256').update(initialSigningSecret).digest()
      : crypto.randomBytes(32);

    const trimmed = initialEnvPassword?.trim();
    if (trimmed && trimmed.length >= 1) {
      this.adminCred = hashPasswordScrypt(trimmed);
      this.envConfigured = true;
    } else {
      this.envConfigured = false;
    }
  }

  isSetupRequired(): boolean {
    return this.adminCred === null;
  }

  getKeyVersion(): number {
    return this.keyVersion;
  }

  isEnvConfigured(): boolean {
    return this.envConfigured;
  }

  recordEvent(event: string, actor: string, outcome: SecurityAuditEvent['outcome'], detail: string) {
    this.events.unshift({
      id: crypto.randomBytes(6).toString('hex'),
      timestamp: new Date().toISOString(),
      event: sanitizeAuditText(event),
      actor: sanitizeAuditText(actor),
      outcome,
      detail: sanitizeAuditText(detail),
    });
    if (this.events.length > 50) {
      this.events.length = 50;
    }
  }

  getEvents(): SecurityAuditEvent[] {
    return [...this.events];
  }

  claimAdminPassword(password: string, actorIp = 'local'): { ok: true; token: string; keyVersion: number } | { ok: false; status: number; error: string } {
    if (!this.isSetupRequired()) {
      this.recordEvent('admin_setup_denied', actorIp, 'deny', 'Admin account already initialized');
      return { ok: false, status: 403, error: 'Admin access is already configured.' };
    }
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
      return { ok: false, status: 400, error: 'Admin password must be between 10 and 128 characters.' };
    }
    this.adminCred = hashPasswordScrypt(password);
    this.recordEvent('admin_setup_claimed', actorIp, 'allow', 'First-run admin credentials provisioned with scrypt');
    return { ok: true, token: this.issueToken('admin'), keyVersion: this.keyVersion };
  }

  login(password: string, actorIp = 'local'): { ok: true; token: string; keyVersion: number } | { ok: false; status: number; error: string } {
    if (!this.adminCred) {
      return { ok: false, status: 409, error: 'First-run admin password setup has not been completed.' };
    }
    if (typeof password !== 'string' || !password) {
      this.recordEvent('admin_login_failed', actorIp, 'deny', 'Empty password rejected');
      return { ok: false, status: 401, error: 'Invalid operator credentials.' };
    }
    const valid = verifyPasswordScrypt(password, this.adminCred.salt, this.adminCred.hashHex);
    if (!valid) {
      this.recordEvent('admin_login_failed', actorIp, 'deny', 'Invalid operator credentials rejected');
      return { ok: false, status: 401, error: 'Invalid operator credentials.' };
    }
    this.recordEvent('admin_login_success', actorIp, 'allow', `Authenticated session (key v${this.keyVersion})`);
    return { ok: true, token: this.issueToken('admin'), keyVersion: this.keyVersion };
  }

  issueToken(subject = 'admin', ttlMs = 30 * 60 * 1000): string {
    const payload = {
      sub: subject,
      kv: this.keyVersion,
      exp: Date.now() + ttlMs,
      jti: crypto.randomBytes(12).toString('hex'),
    };
    const bodyB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', this.signingSecret).update(bodyB64).digest('base64url');
    return `${bodyB64}.${sig}`;
  }

  verifyBearerHeader(authHeader?: string): { valid: true; sub: string; kv: number } | { valid: false; error: string } {
    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return { valid: false, error: 'Missing Bearer authentication token' };
    }
    const token = authHeader.slice(7).trim();
    const parts = token.split('.');
    if (parts.length !== 2) {
      return { valid: false, error: 'Malformed Bearer token' };
    }
    const [bodyB64, sigB64] = parts;
    const expectedSig = crypto.createHmac('sha256', this.signingSecret).update(bodyB64).digest();
    let providedSig: Buffer;
    try {
      providedSig = Buffer.from(sigB64, 'base64url');
    } catch {
      return { valid: false, error: 'Malformed token signature' };
    }
    if (providedSig.length !== expectedSig.length || !crypto.timingSafeEqual(providedSig, expectedSig)) {
      return { valid: false, error: 'Invalid or rotated token signature' };
    }

    try {
      const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as {
        sub?: string;
        kv?: number;
        exp?: number;
      };
      if (typeof payload.exp !== 'number' || Date.now() > payload.exp) {
        return { valid: false, error: 'Authentication token expired' };
      }
      if (payload.kv !== this.keyVersion) {
        return { valid: false, error: 'Authentication token invalidated by key rotation' };
      }
      return { valid: true, sub: payload.sub || 'admin', kv: payload.kv };
    } catch {
      return { valid: false, error: 'Corrupt token payload' };
    }
  }

  rotateSigningKey(actorIp = 'local'): { token: string; keyVersion: number } {
    this.signingSecret = crypto.randomBytes(32);
    this.keyVersion += 1;
    this.recordEvent(
      'signing_key_rotated',
      actorIp,
      'rotate',
      `Session signing key rotated to v${this.keyVersion}; prior tokens invalidated`
    );
    return { token: this.issueToken('admin'), keyVersion: this.keyVersion };
  }
}

export interface ConfigBundleInput {
  version: string;
  issuedAt: string;
  servers: VPNServer[];
  payloads: import('../types/vpn').NetworkPayload[];
}

export function computeConfigBundleDigest(bundle: ConfigBundleInput): string {
  const serversNorm = bundle.servers.map((s) => ({
    id: String(s.id || ''),
    name: String(s.name || ''),
    ip: String(s.ip || ''),
    port: Number(s.port || 443),
    dns: String(s.dns || ''),
    secondaryDns: String(s.secondaryDns || ''),
    host: String(s.host || ''),
    dohPath: String(s.dohPath || '/dns-query'),
    provisioned: Boolean(s.provisioned),
    supportedInNativeEngine: Boolean(s.supportedInNativeEngine),
  }));
  const payloadsNorm = bundle.payloads.map((p) => ({
    id: String(p.id || ''),
    name: String(p.name || ''),
    sniBugHost: String(p.sniBugHost || ''),
    dnsIp: String(p.dnsIp || ''),
    dohPath: String(p.dohPath || '/dns-query'),
    protocol: String(p.protocol || ''),
    recommendedPort: Number(p.recommendedPort || 443),
    strictEncryptedDns: Boolean(p.strictEncryptedDns),
    killSwitchEnabled: Boolean(p.killSwitchEnabled),
    supportedInNativeEngine: Boolean(p.supportedInNativeEngine),
  }));
  const parts: string[] = [bundle.version, bundle.issuedAt];
  for (const s of serversNorm) {
    parts.push(
      `S:${s.id}|${s.name}|${s.ip}|${s.port}|${s.dns}|${s.secondaryDns}|${s.host}|${s.dohPath}|${s.provisioned ? 1 : 0}|${s.supportedInNativeEngine ? 1 : 0}`
    );
  }
  for (const p of payloadsNorm) {
    parts.push(
      `P:${p.id}|${p.name}|${p.sniBugHost}|${p.dnsIp}|${p.dohPath}|${p.protocol}|${p.recommendedPort}|${p.strictEncryptedDns ? 1 : 0}|${p.killSwitchEnabled ? 1 : 0}|${p.supportedInNativeEngine ? 1 : 0}`
    );
  }
  return crypto.createHash('sha256').update(parts.join('\n'), 'utf8').digest('hex');
}

export function buildVerifiedConfigBundle(
  version: string,
  servers: VPNServer[],
  payloads: import('../types/vpn').NetworkPayload[],
  issuedAt = new Date().toISOString()
): import('../types/vpn').ConfigBundlePayload {
  const input: ConfigBundleInput = { version, issuedAt, servers, payloads };
  return {
    ...input,
    bundleSha256: computeConfigBundleDigest(input),
  };
}

const ALLOWED_CONFIG_TUNNEL_MODES = new Set([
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

export function validateConfigBundle(
  raw: unknown
): { ok: true; bundle: import('../types/vpn').ConfigBundlePayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed configuration bundle payload' };
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  const issuedAt = typeof obj.issuedAt === 'string' ? obj.issuedAt.trim() : '';
  const bundleSha256 = typeof obj.bundleSha256 === 'string' ? obj.bundleSha256.trim().toLowerCase() : '';
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
    return { ok: false, error: 'Invalid configuration semantic version' };
  }
  if (!issuedAt || Number.isNaN(Date.parse(issuedAt))) {
    return { ok: false, error: 'Invalid configuration timestamp' };
  }
  if (!/^[a-f0-9]{64}$/.test(bundleSha256)) {
    return { ok: false, error: 'Missing or invalid SHA-256 bundle integrity digest' };
  }
  if (!Array.isArray(obj.servers) || obj.servers.length === 0 || obj.servers.length > 100) {
    return { ok: false, error: 'Server list missing or out of bounds' };
  }
  if (!Array.isArray(obj.payloads) || obj.payloads.length === 0 || obj.payloads.length > 50) {
    return { ok: false, error: 'Profile list missing or out of bounds' };
  }

  const seenServerIds = new Set<string>();
  for (const s of obj.servers) {
    if (!s || typeof s !== 'object') return { ok: false, error: 'Malformed server entry' };
    const srv = s as Record<string, unknown>;
    const srvId = typeof srv.id === 'string' ? srv.id.trim() : '';
    if (!srvId || typeof srv.name !== 'string' || !srv.name.trim()) {
      return { ok: false, error: 'Server entry missing id or name' };
    }
    if (seenServerIds.has(srvId)) {
      return { ok: false, error: `Duplicate server ID in bundle: ${srvId}` };
    }
    seenServerIds.add(srvId);
    if (typeof srv.tunnelMode === 'string' && srv.tunnelMode.trim() && !ALLOWED_CONFIG_TUNNEL_MODES.has(srv.tunnelMode.trim())) {
      return { ok: false, error: `Unsupported protocol mode in server ${srvId}` };
    }
    const provisioned = Boolean(srv.provisioned);
    const ip = typeof srv.ip === 'string' ? srv.ip.trim() : '';
    const port = Number(srv.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: `Invalid port in server ${srvId}` };
    }
    if (provisioned && (!ip || net.isIP(ip) === 0 || isPrivateOrReservedIp(ip))) {
      return { ok: false, error: `Blocked private or invalid public IP in server ${srvId}` };
    }
    if (srv.dns && typeof srv.dns === 'string' && net.isIP(srv.dns) !== 0 && isPrivateOrReservedIp(srv.dns)) {
      return { ok: false, error: `Blocked private DNS IP in server ${srvId}` };
    }
  }

  const seenPayloadIds = new Set<string>();
  for (const p of obj.payloads) {
    if (!p || typeof p !== 'object') return { ok: false, error: 'Malformed profile entry' };
    const pld = p as Record<string, unknown>;
    const pid = typeof pld.id === 'string' ? pld.id.trim() : '';
    if (!pid || typeof pld.name !== 'string' || !pld.name.trim()) {
      return { ok: false, error: 'Profile entry missing id or name' };
    }
    if (seenPayloadIds.has(pid)) {
      return { ok: false, error: `Duplicate profile ID in bundle: ${pid}` };
    }
    seenPayloadIds.add(pid);
    const port = Number(pld.recommendedPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: `Invalid recommendedPort in profile ${pid}` };
    }
    if (pld.dnsIp && typeof pld.dnsIp === 'string' && net.isIP(pld.dnsIp) !== 0 && isPrivateOrReservedIp(pld.dnsIp)) {
      return { ok: false, error: `Blocked private DNS IP in profile ${pid}` };
    }
  }

  const expectedDigest = computeConfigBundleDigest({
    version,
    issuedAt,
    servers: obj.servers as VPNServer[],
    payloads: obj.payloads as import('../types/vpn').NetworkPayload[],
  });

  if (expectedDigest !== bundleSha256) {
    return { ok: false, error: 'Configuration bundle integrity checksum mismatch (rejected)' };
  }

  return {
    ok: true,
    bundle: {
      version,
      issuedAt,
      servers: obj.servers as VPNServer[],
      payloads: obj.payloads as import('../types/vpn').NetworkPayload[],
      bundleSha256,
    },
  };
}

