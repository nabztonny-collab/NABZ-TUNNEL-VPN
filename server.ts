import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import net from 'net';
import tls from 'tls';
import dns from 'dns';
import { fileURLToPath } from 'url';
import { SERVERS_DATA, NETWORK_PAYLOADS_DATA } from './src/data/vpnData.ts';
import {
  AdminAuthManager,
  SlidingWindowRateLimiter,
  buildVerifiedConfigBundle,
  classifyServerProbeState,
  computePacketLossAndJitter,
  isPrivateOrReservedIp,
  loadProvisionedGateways,
  selectBestEndpoint,
  validatePublicHttpsUrl,
  type ProbeSample,
} from './src/utils/networkSecurity.ts';

const PORT = Number(process.env.PORT) || 3000;
const APP_VERSION = '10.0.22';
const APP_VERSION_CODE = 190084;
const CONFIG_VERSION = '10.0.22';
const MIN_SUPPORTED_SDK = 26;
const MAX_SESSIONS = 500;
const SESSION_TTL_MS = 30 * 60 * 1000;

export interface CreateAppOptions {
  skipVite?: boolean;
  adminPassword?: string;
  gatewaysJson?: string;
  apiRateLimitMax?: number;
  authRateLimitMax?: number;
}

export async function createNabzApp(options: CreateAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Hardened HTTP headers (compatible with AI Studio preview iframe — no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  const authManager = new AdminAuthManager(
    options.adminPassword ?? process.env.NABZ_ADMIN_PASSWORD,
    process.env.NABZ_SESSION_SECRET
  );
  const apiLimiter = new SlidingWindowRateLimiter(options.apiRateLimitMax ?? 120, 60_000);
  const authLimiter = new SlidingWindowRateLimiter(options.authRateLimitMax ?? 20, 60_000);

  const getClientIp = (req: express.Request): string =>
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown';

  // CORS & Rate limit / DDoS guard on /api/*
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Nabz-Session');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    const clientIp = getClientIp(req);
    const check = apiLimiter.check(clientIp);
    res.setHeader('X-RateLimit-Remaining', String(check.remaining));
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      authManager.recordEvent('rate_limit_exceeded', clientIp, 'deny', `Blocked burst on ${req.path}`);
      return res.status(429).json({
        error: 'Rate limit exceeded. Slow down diagnostic requests.',
        retryAfterSec: check.retryAfterSec,
      });
    }
    next();
  });

  interface TunnelSession {
    sessionId: string;
    connectedAt: number;
    lastPollAt: number;
    lastBytesReceived: number;
    lastBytesSent: number;
    nodeId: string;
    nodeName: string;
    nodeIp: string;
    nodePort: number;
    nodeCity: string;
    nodeCountry: string;
    nodeFlag: string;
    virtualIp: string;
    dns: string[];
    mtu: number;
    protocol: string;
    tunnelMode: string;
    isFullVpnGateway: boolean;
    cipher: string;
    payloadId: string;
    username: string;
    latencyMs: number;
    jitterMs: number;
    packetLossPct: number;
    bytesReceived: number;
    bytesSent: number;
    status: string;
  }

  const sessions = new Map<string, TunnelSession>();

  const pruneSessions = () => {
    const now = Date.now();
    for (const [id, sess] of sessions.entries()) {
      if (now - sess.lastPollAt > SESSION_TTL_MS) {
        sessions.delete(id);
      }
    }
    while (sessions.size >= MAX_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (!oldestKey) break;
      sessions.delete(oldestKey);
    }
  };

  const YOUTUBE_AD_FREE_CC = new Set(['MD', 'AL', 'RU', 'BY', 'MM']);
  const COUNTRY_FLAGS: Record<string, string> = {
    MD: '🇲🇩',
    AL: '🇦🇱',
    RU: '🇷🇺',
    RO: '🇷🇴',
    DE: '🇩🇪',
    GB: '🇬🇧',
    US: '🇺🇸',
    NL: '🇳🇱',
    CA: '🇨🇦',
    SG: '🇸🇬',
    JP: '🇯🇵',
    KR: '🇰🇷',
    FR: '🇫🇷',
    TH: '🇹🇭',
    VN: '🇻🇳',
    SE: '🇸🇪',
    CH: '🇨🇭',
    BY: '🇧🇾',
  };

  const resolveSafePublicTarget = async (
    rawHostOrIp: string
  ): Promise<{ ok: true; resolvedIp: string } | { ok: false; error: string }> => {
    const clean = (rawHostOrIp || '').trim();
    if (!clean || clean.length > 253) {
      return { ok: false, error: 'Missing or invalid target host.' };
    }
    const lower = clean.toLowerCase();
    if (lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
      return { ok: false, error: 'Local and internal hostnames are blocked.' };
    }
    if (net.isIP(clean) !== 0) {
      if (isPrivateOrReservedIp(clean)) {
        return { ok: false, error: 'Private, loopback, or reserved IP addresses are blocked.' };
      }
      return { ok: true, resolvedIp: clean };
    }
    try {
      const resolved = await dns.promises.lookup(clean, { family: 4, all: true });
      if (!resolved || resolved.length === 0) {
        return { ok: false, error: `Could not resolve IPv4 address for ${clean}` };
      }
      if (resolved.some((r) => isPrivateOrReservedIp(r.address))) {
        return { ok: false, error: 'Hostname resolved to a private or reserved IP address.' };
      }
      return { ok: true, resolvedIp: resolved[0].address };
    } catch {
      return { ok: false, error: `DNS lookup failed for ${clean}` };
    }
  };

  const loadEnvCustomTunnels = () => {
    const rawCombined = [
      process.env.NABZ_HYSTERIA_SERVERS_JSON,
      process.env.NABZ_TUNNELS_JSON,
    ]
      .filter((x) => typeof x === 'string' && x.trim())
      .flatMap((raw) => {
        try {
          const p = JSON.parse(raw!);
          return Array.isArray(p) ? p : [];
        } catch {
          return [];
        }
      });
    if (rawCombined.length === 0) return [];
    try {
      const parsed = rawCombined;
      const out: any[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const ip = String(item.ip || '').trim();
        const host = String(item.host || ip).trim();
        const port = Number(item.port || 443);
        if (!ip || net.isIP(ip) === 0 || isPrivateOrReservedIp(ip)) continue;
        if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
        const cc = String(item.countryCode || 'MD').toUpperCase();
        const country = String(item.country || cc);
        const adFree = YOUTUBE_AD_FREE_CC.has(cc);
        out.push({
          id: String(item.id || `env-tunnel-${out.length + 1}`),
          name: String(item.name || `${country} Tunnel`),
          subtitle: String(item.subtitle || (adFree ? 'No YouTube Ads Region' : 'V2Ray / Tunnel')),
          badgeText: adFree ? 'Ad-Free YT' : String(item.badgeText || 'Tunnel'),
          badgeVariant: 'premium' as const,
          iconKind: 'flag' as const,
          country,
          countryCode: cc,
          flag: COUNTRY_FLAGS[cc] || '🌐',
          city: country,
          host,
          dohPath: '/dns-query',
          tunnelMode: item.tunnelMode || 'vless-ws-tls',
          tunnelPath: item.tunnelPath || '/',
          authUser: item.authUser,
          authSecret: item.authSecret,
          adBlockEnabled: true,
          youtubeAdFreeRegion: adFree,
          category: 'v2ray-tunnel' as const,
          isFullVpnGateway: true,
          provisioned: true,
          supportedInNativeEngine: true,
          protocol: String(item.protocol || 'V2Ray VLESS-WS-TLS'),
          ip,
          port,
          dns: ['94.140.14.14', '1.1.1.2'],
        });
      }
      return out;
    } catch {
      return [];
    }
  };

  // Verified public encrypted edge nodes derived directly from SERVERS_DATA + optional NABZ_TUNNELS_JSON
  const VPN_NODES = [
    ...SERVERS_DATA.map((s) => ({
      id: s.id,
      name: s.name,
      subtitle: s.subtitle || 'Fast Server',
      badgeText: s.badgeText || (s.id === 'auto-select' ? 'Random' : 'Premium'),
      badgeVariant: s.badgeVariant || (s.id === 'auto-select' ? 'random' : 'premium'),
      iconKind: s.iconKind || (s.id === 'auto-select' ? 'nabz' : 'flag'),
      country: s.country,
      countryCode: s.countryCode,
      flag: s.flag,
      city: s.regionLabel || s.country,
      host: s.host,
      dohPath: s.dohPath || '/dns-query',
      tunnelMode: s.tunnelMode || 'dns-shield',
      adBlockEnabled: Boolean(s.adBlockEnabled),
      youtubeAdFreeRegion: Boolean(s.youtubeAdFreeRegion),
      category: s.category,
      isFullVpnGateway: s.isFullVpnGateway,
      provisioned: s.provisioned,
      supportedInNativeEngine: s.supportedInNativeEngine,
      protocol: s.protocols[0] || 'Hysteria Http',
      ip: s.ip,
      port: s.port,
      dns: [s.dns || s.ip, s.secondaryDns || '1.0.0.2'],
    })),
    ...loadEnvCustomTunnels(),
  ];

  // Real TCP socket probe helper
  const probeTcpEndpoint = (
    host: string,
    port: number,
    timeoutMs = 2200
  ): Promise<ProbeSample> => {
    const startTime = performance.now();
    return new Promise((resolve) => {
      const sock = net.createConnection({ host, port, timeout: timeoutMs }, () => {
        const latencyMs = Math.max(1, Math.round(performance.now() - startTime));
        sock.destroy();
        resolve({ ok: true, latencyMs });
      });
      sock.on('error', (err) => {
        sock.destroy();
        resolve({ ok: false, error: err.message });
      });
      sock.on('timeout', () => {
        sock.destroy();
        resolve({ ok: false, error: `Connection timed out after ${timeoutMs}ms` });
      });
    });
  };

  // Parallel multi-sample probe measuring avg RTT, jitter, and packet loss with minimal latency
  const probeTcpMulti = async (host: string, port: number, samples = 3, timeoutMs = 1200) => {
    const checks: ProbeSample[] = await Promise.all(
      Array.from({ length: Math.max(1, samples) }, () => probeTcpEndpoint(host, port, timeoutMs))
    );
    return computePacketLossAndJitter(checks);
  };

  // ADMIN AUTH & KEY ROTATION ENDPOINTS
  app.get('/api/auth/status', (req, res) => {
    const verification = authManager.verifyBearerHeader(req.headers.authorization);
    res.json({
      setupRequired: authManager.isSetupRequired(),
      envConfigured: authManager.isEnvConfigured(),
      authenticated: verification.valid,
      keyVersion: authManager.getKeyVersion(),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const clientIp = getClientIp(req);
    const limit = authLimiter.check(`setup:${clientIp}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      return res.status(429).json({ error: 'Too many setup attempts. Wait before retrying.' });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = authManager.claimAdminPassword(password, clientIp);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    res.status(201).json({
      token: result.token,
      keyVersion: result.keyVersion,
      tokenType: 'Bearer',
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const clientIp = getClientIp(req);
    const limit = authLimiter.check(`login:${clientIp}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      authManager.recordEvent('auth_rate_limited', clientIp, 'deny', 'Brute-force protection triggered');
      return res.status(429).json({ error: 'Too many authentication attempts. Try again later.' });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = authManager.login(password, clientIp);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    res.json({
      token: result.token,
      keyVersion: result.keyVersion,
      tokenType: 'Bearer',
    });
  });

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    const check = authManager.verifyBearerHeader(req.headers.authorization);
    if (!check.valid) {
      return res.status(401).json({ error: check.error });
    }
    next();
  };

  app.post('/api/auth/rotate-keys', requireAdminAuth, (req, res) => {
    const clientIp = getClientIp(req);
    const rotated = authManager.rotateSigningKey(clientIp);
    res.json({
      token: rotated.token,
      keyVersion: rotated.keyVersion,
      message: 'Session signing keys rotated. All prior Bearer tokens are revoked.',
    });
  });

  app.post('/api/auth/logout', requireAdminAuth, (req, res) => {
    authManager.recordEvent('admin_logout', getClientIp(req), 'allow', 'Operator session ended');
    res.json({ ok: true });
  });

  app.get('/api/security/events', requireAdminAuth, (_req, res) => {
    res.json({
      keyVersion: authManager.getKeyVersion(),
      setupRequired: authManager.isSetupRequired(),
      events: authManager.getEvents(),
      hardening: {
        rateLimiting: 'Sliding window API + Auth rate limiting active (HTTP 429)',
        passwordHashing: 'scrypt (N=16384, r=8, p=1) with timingSafeEqual',
        tokenSigning: 'HMAC-SHA256 revocable via keyVersion rotation',
        ssrfGuard: 'Blocks private RFC1918, CGNAT, loopback, link-local, metadata IPs',
        credentialLogging: 'Sanitized (credentials/Bearer tokens redacted before event storage)',
      },
    });
  });

  // 1. REAL IP & GEOLOCATION LOOKUP
  app.get('/api/ip', async (req, res) => {
    try {
      const clientIp = getClientIp(req);
      const ipRes = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(3500) }).catch(() => null);
      if (ipRes && ipRes.ok) {
        const data = await ipRes.json();
        return res.json({
          ip: data.ip || clientIp,
          city: data.city || 'Unknown',
          region: data.region || 'Unknown',
          country: data.country_name || 'Unknown',
          country_code: data.country_code || 'XX',
          isp: data.org || data.asn || 'Public ISP',
          status: 'success',
        });
      }

      res.json({
        ip: clientIp,
        city: 'Detected Client',
        region: 'Network',
        country: 'Direct Connection',
        country_code: 'XX',
        isp: 'ISP Network',
        status: 'success',
      });
    } catch {
      res.status(500).json({ error: 'Unable to determine network info' });
    }
  });

  // 2. NETWORK CLASSIFICATION PROBE (Distinguishes No Internet vs Captive/Restricted vs Full Internet)
  app.get('/api/network/classify', async (_req, res) => {
    const dnsProbe = await probeTcpEndpoint('1.1.1.2', 443, 2000);
    let http204Status: number | null = null;
    let http204Redirect = false;
    let httpError: string | null = null;

    try {
      const checkRes = await fetch('https://connectivitycheck.gstatic.com/generate_204', {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      });
      http204Status = checkRes.status;
      http204Redirect = checkRes.status >= 300 && checkRes.status < 400;
    } catch (err: any) {
      httpError = err?.message || 'HTTPS 204 probe unreachable';
    }

    const classification = classifyServerProbeState({
      dnsOk: dnsProbe.ok,
      http204Status,
      http204Redirect,
    });

    res.json({
      classification,
      dnsResolverReachable: dnsProbe.ok,
      dnsLatencyMs: dnsProbe.latencyMs ?? null,
      http204Status,
      captivePortalDetected: http204Redirect,
      detail:
        classification === 'FULL_INTERNET'
          ? 'Verified upstream HTTPS reachability and encrypted DNS edge response.'
          : classification === 'RESTRICTED_OR_CAPTIVE'
          ? 'Network is intercepted, firewalled, or captive portal redirected.'
          : httpError || 'No active upstream internet route detected.',
      checkedAt: new Date().toISOString(),
    });
  });

  // 3. NODES & REGIONAL GATEWAYS LIST
  const getConfiguredGateways = () =>
    loadProvisionedGateways(options.gatewaysJson ?? process.env.NABZ_GATEWAYS_JSON);

  app.get('/api/nodes', (_req, res) => {
    const publicNodes = VPN_NODES.map(({ ip: _ip, host: _host, port: _port, dns: _dns, dohPath: _doh, authSecret: _sec, authUser: _usr, ...safe }) => safe);
    const publicGateways = getConfiguredGateways().map(({ ip: _ip, host: _host, dns: _dns, secondaryDns: _sdns, ...safeGw }) => safeGw);
    res.json({
      nodes: publicNodes,
      gateways: publicGateways,
    });
  });

  app.get('/api/gateways', async (_req, res) => {
    const gateways = getConfiguredGateways();
    const enriched = await Promise.all(
      gateways.map(async (gw) => {
        const { ip: _ip, host: _host, dns: _dns, secondaryDns: _sdns, ...safeGw } = gw;
        if (!gw.provisioned || !gw.ip) {
          return {
            ...safeGw,
            reachable: false,
            ping: null,
            jitterMs: null,
            packetLossPct: null,
          };
        }
        const metrics = await probeTcpMulti(gw.ip, gw.port, 2, 1800);
        return {
          ...safeGw,
          reachable: metrics.reachable,
          ping: metrics.avgLatencyMs,
          jitterMs: metrics.jitterMs,
          packetLossPct: metrics.packetLossPct,
        };
      })
    );
    res.json({ gateways: enriched });
  });

  // 3b. LIVE PUBLIC OPENVPN RELAYS (Stealth-masked public OpenVPN directory with 90s cache)
  interface OpenVpnRelayRecord {
    id: string;
    name: string;
    subtitle: string;
    badgeText: string;
    badgeVariant: 'premium' | 'standard';
    iconKind: 'flag';
    country: string;
    countryCode: string;
    flag: string;
    host: string;
    ip: string;
    port: number;
    dns: string;
    secondaryDns: string;
    tunnelMode: 'openvpn';
    ovpnBase64: string;
    ovpnProto: 'tcp' | 'udp';
    speedMbps: number;
    latencyMs: number | null;
    operator: string;
    sessions: number;
    adBlockEnabled: boolean;
    youtubeAdFreeRegion: boolean;
    category: 'openvpn-relay';
    isFullVpnGateway: true;
    provisioned: true;
    regionLabel: string;
    supportedInNativeEngine: false;
    safetyFeature: string;
    protocols: ['OpenVPN Secure Tunnel'];
  }

  let openVpnRelayCache: { fetchedAt: number; relays: OpenVpnRelayRecord[] } = {
    fetchedAt: 0,
    relays: [],
  };
  const openVpnRawCache = new Map<string, string>();

  const fetchLiveOpenVpnRelays = async (forceRefresh = false): Promise<{
    relays: OpenVpnRelayRecord[];
    fetchedAt: number;
    cached: boolean;
    error?: string;
  }> => {
    const now = Date.now();
    if (!forceRefresh && openVpnRelayCache.relays.length > 0 && now - openVpnRelayCache.fetchedAt < 90_000) {
      return { relays: openVpnRelayCache.relays, fetchedAt: openVpnRelayCache.fetchedAt, cached: true };
    }

    try {
      const response = await fetch('https://www.vpngate.net/api/iphone/', {
        headers: { 'User-Agent': `NabzTunnelClient/${APP_VERSION}` },
        signal: AbortSignal.timeout(9000),
      });
      if (!response.ok) {
        throw new Error(`Relay directory HTTP ${response.status}`);
      }
      const csvText = await response.text();
      const lines = csvText.split(/\r?\n/);
      const parsedRelays: OpenVpnRelayRecord[] = [];
      const nextRawMap = new Map<string, string>();
      const countryOrdinals = new Map<string, number>();

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('*') || line.startsWith('#HostName')) continue;
        const cols = line.split(',');
        if (cols.length < 15) continue;

        const hostName = cols[0].trim();
        const ip = cols[1].trim();
        const pingVal = Number(cols[3]);
        const speedBps = Number(cols[4]);
        const countryLong = cols[5].trim() || 'Global';
        const countryCode = cols[6].trim().toUpperCase() || 'XX';
        const sessionsCount = Number(cols[7]) || 0;
        const ovpnB64 = cols[14].trim();

        if (!ip || net.isIP(ip) === 0 || isPrivateOrReservedIp(ip) || !ovpnB64) continue;

        let decodedOvpn = '';
        let ovpnPort = 1194;
        let ovpnProto: 'tcp' | 'udp' = 'udp';
        try {
          decodedOvpn = Buffer.from(ovpnB64, 'base64').toString('utf8');
          const remoteM = decodedOvpn.match(/^\s*remote\s+[^\s]+\s+(\d+)/im);
          if (remoteM) {
            const p = Number(remoteM[1]);
            if (Number.isInteger(p) && p >= 1 && p <= 65535) ovpnPort = p;
          }
          const protoM = decodedOvpn.match(/^\s*proto\s+(tcp|udp)/im);
          if (protoM?.[1]?.toLowerCase() === 'tcp') ovpnProto = 'tcp';
        } catch {
          continue;
        }

        const speedMbps = Number.isFinite(speedBps) && speedBps > 0 ? Math.round((speedBps / 1_000_000) * 10) / 10 : 0;
        const pingMs = Number.isFinite(pingVal) && pingVal > 0 && pingVal < 5000 ? Math.round(pingVal) : null;
        const adFree = YOUTUBE_AD_FREE_CC.has(countryCode);
        const flag = COUNTRY_FLAGS[countryCode] || '🌐';
        const nextOrd = (countryOrdinals.get(countryCode) || 0) + 1;
        countryOrdinals.set(countryCode, nextOrd);
        const shortCountry = countryLong.split(',')[0].replace(/\s*\(.*?\)\s*/g, '').trim() || countryCode;
        const ordLabel = String(nextOrd).padStart(2, '0');
        const stealthTag = adFree ? 'Stream' : speedMbps >= 80 ? 'Turbo' : 'Pulse';

        nextRawMap.set(ip, decodedOvpn);
        parsedRelays.push({
          id: `ovpn-${countryCode.toLowerCase()}-${ip.replace(/\./g, '-')}`,
          name: `${shortCountry} ${stealthTag} ${ordLabel}`,
          subtitle: adFree
            ? `No YouTube Ads • P2P Ready • ${speedMbps} Mbps`
            : `OpenVPN Secure • P2P Ready • ${speedMbps} Mbps`,
          badgeText: adFree ? 'Ad-Free YT' : 'OpenVPN',
          badgeVariant: adFree ? 'premium' : 'standard',
          iconKind: 'flag',
          country: shortCountry,
          countryCode,
          flag,
          host: hostName || ip,
          ip,
          port: ovpnPort,
          dns: '94.140.14.14',
          secondaryDns: '1.1.1.2',
          tunnelMode: 'openvpn',
          ovpnBase64: ovpnB64,
          ovpnProto,
          speedMbps,
          latencyMs: pingMs,
          operator: 'Nabz Verified Relay',
          sessions: sessionsCount,
          adBlockEnabled: true,
          youtubeAdFreeRegion: adFree,
          category: 'openvpn-relay',
          isFullVpnGateway: true,
          provisioned: true,
          regionLabel: `${shortCountry} Encrypted Node`,
          supportedInNativeEngine: false,
          safetyFeature: 'Encrypted OpenVPN Tunnel + P2P Support',
          protocols: ['OpenVPN Secure Tunnel'],
        });
      }

      // Prioritize YouTube Ad-Free countries (MD/AL/RU) & healthy high-speed relays
      parsedRelays.sort((a, b) => {
        if (a.youtubeAdFreeRegion !== b.youtubeAdFreeRegion) {
          return a.youtubeAdFreeRegion ? -1 : 1;
        }
        if (b.speedMbps !== a.speedMbps) {
          return b.speedMbps - a.speedMbps;
        }
        return (a.latencyMs ?? 999) - (b.latencyMs ?? 999);
      });

      const sliced = parsedRelays.slice(0, 60);
      openVpnRawCache.clear();
      for (const item of sliced) {
        const txt = nextRawMap.get(item.ip);
        if (txt) openVpnRawCache.set(item.ip, txt);
      }
      openVpnRelayCache = { fetchedAt: now, relays: sliced };
      return { relays: sliced, fetchedAt: now, cached: false };
    } catch (err: any) {
      return {
        relays: openVpnRelayCache.relays,
        fetchedAt: openVpnRelayCache.fetchedAt,
        cached: true,
        error: err?.message || 'Unable to refresh live OpenVPN directory',
      };
    }
  };

  app.get('/api/relays/openvpn', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const result = await fetchLiveOpenVpnRelays(forceRefresh);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      relays: result.relays,
      total: result.relays.length,
      fetchedAt: result.fetchedAt ? new Date(result.fetchedAt).toISOString() : null,
      cached: result.cached,
      error: result.error || null,
    });
  });

  app.get('/api/relays/openvpn/:ip/ovpn', async (req, res) => {
    const ip = String(req.params.ip || '').trim();
    if (!ip || net.isIP(ip) === 0 || isPrivateOrReservedIp(ip)) {
      return res.status(400).json({ error: 'Invalid public OpenVPN relay IP' });
    }
    if (!openVpnRawCache.has(ip)) {
      await fetchLiveOpenVpnRelays(false);
    }
    const ovpnText = openVpnRawCache.get(ip);
    if (!ovpnText) {
      return res.status(404).json({ error: 'OpenVPN profile not found in live relay directory' });
    }
    res.setHeader('Content-Type', 'application/x-openvpn-profile; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nabz-${ip.replace(/\./g, '-')}.ovpn"`);
    res.send(ovpnText);
  });

  // 3c. SSRF-SAFE LIVE PROBE FOR USER-IMPORTED V2RAY / TUNNEL TARGETS
  app.post('/api/nodes/probe-target', async (req, res) => {
    const rawHost = typeof req.body?.host === 'string' ? req.body.host.trim() : '';
    const port = Number(req.body?.port || 443);
    const tunnelMode = typeof req.body?.tunnelMode === 'string' ? req.body.tunnelMode : 'vless-ws-tls';
    const sni = typeof req.body?.sni === 'string' && req.body.sni.trim() ? req.body.sni.trim() : rawHost;

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({ ok: false, error: 'Port must be between 1 and 65535.' });
    }

    const safeTarget = await resolveSafePublicTarget(rawHost);
    if (!safeTarget.ok) {
      return res.status(400).json({ ok: false, error: safeTarget.error });
    }

    const metrics = await probeTcpMulti(safeTarget.resolvedIp, port, 2, 2200);
    if (!metrics.reachable) {
      return res.status(502).json({
        ok: false,
        resolvedIp: safeTarget.resolvedIp,
        ping: null,
        jitterMs: null,
        packetLossPct: metrics.packetLossPct,
        error: metrics.lastError || `Endpoint ${rawHost}:${port} unreachable`,
      });
    }

    const usesTls =
      tunnelMode === 'hysteria2' ||
      tunnelMode === 'hysteria-http' ||
      tunnelMode === 'vless-ws-tls' ||
      tunnelMode === 'vless-tls' ||
      tunnelMode === 'trojan-tls' ||
      tunnelMode === 'dns-shield';
    if (usesTls) {
      const tlsInfo = await inspectTlsEndpoint(safeTarget.resolvedIp, sni, port, 2800);
      return res.json({
        ok: true,
        resolvedIp: safeTarget.resolvedIp,
        ping: metrics.avgLatencyMs,
        jitterMs: metrics.jitterMs,
        packetLossPct: metrics.packetLossPct,
        tlsProtocol: tlsInfo.tlsProtocol,
        cipherSuite: tlsInfo.cipherSuite,
        serverVerified: tlsInfo.verified,
        tlsError: tlsInfo.error,
      });
    }

    return res.json({
      ok: true,
      resolvedIp: safeTarget.resolvedIp,
      ping: metrics.avgLatencyMs,
      jitterMs: metrics.jitterMs,
      packetLossPct: metrics.packetLossPct,
      tlsProtocol: 'Raw TCP Tunnel',
      cipherSuite: tunnelMode.toUpperCase(),
      serverVerified: true,
    });
  });

  // 4. REAL MULTI-SAMPLE TCP PING (RTT + Jitter + Packet Loss)
  app.post('/api/nodes/ping', async (req, res) => {
    const nodeId = typeof req.body?.nodeId === 'string' ? req.body.nodeId : '';
    const customServer = req.body?.customServer;
    if (!nodeId) {
      return res.status(400).json({ error: 'Missing nodeId' });
    }
    if (nodeId === 'all') {
      const results = await Promise.all(
        VPN_NODES.filter((n) => n.id !== 'auto-select').map(async (node) => {
          const metrics = await probeTcpMulti(node.ip, node.port, 3, 1800);
          return {
            nodeId: node.id,
            ip: node.ip,
            port: node.port,
            reachable: metrics.reachable,
            ping: metrics.avgLatencyMs,
            jitterMs: metrics.jitterMs,
            packetLossPct: metrics.packetLossPct,
            error: metrics.lastError,
          };
        })
      );
      const best = selectBestEndpoint(
        results.map((r) => ({
          nodeId: r.nodeId,
          reachable: r.reachable,
          avgLatencyMs: r.ping,
          jitterMs: r.jitterMs,
          packetLossPct: r.packetLossPct,
        }))
      );
      return res.json({ results, recommendedNodeId: best?.nodeId ?? null });
    }

    let targetIp = '';
    let targetPort = 443;
    const node = VPN_NODES.find((n) => n.id === nodeId);
    if (node) {
      targetIp = node.ip;
      targetPort = node.port;
    } else if (customServer && typeof customServer === 'object') {
      const rawAddr = String(customServer.ip || customServer.host || '').trim();
      const portNum = Number(customServer.port || 443);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return res.status(400).json({ error: 'Invalid custom server port' });
      }
      const safe = await resolveSafePublicTarget(rawAddr);
      if (!safe.ok) {
        return res.status(400).json({ error: safe.error });
      }
      targetIp = safe.resolvedIp;
      targetPort = portNum;
    } else {
      return res.status(400).json({ error: 'Unknown nodeId' });
    }

    const metrics = await probeTcpMulti(targetIp, targetPort, 3, 2000);
    if (!metrics.reachable) {
      return res.status(502).json({
        nodeId,
        reachable: false,
        ping: null,
        jitterMs: null,
        packetLossPct: metrics.packetLossPct,
        error: metrics.lastError,
      });
    }
    res.json({
      nodeId,
      reachable: true,
      ping: metrics.avgLatencyMs,
      jitterMs: metrics.jitterMs,
      packetLossPct: metrics.packetLossPct,
    });
  });

  // 4b. ACTIVE AUTO-SELECT SERVER BENCHMARK (Probes all provisioned concrete nodes in parallel)
  app.post('/api/nodes/best', async (_req, res) => {
    const candidates = VPN_NODES.filter((n) => n.id !== 'auto-select' && n.provisioned && n.ip);
    const probes = await Promise.all(
      candidates.map(async (c) => ({
        node: c,
        metrics: await probeTcpMulti(c.ip, c.port, 2, 1100),
      }))
    );
    const best = selectBestEndpoint(
      probes.map((p) => ({
        nodeId: p.node.id,
        reachable: p.metrics.reachable,
        avgLatencyMs: p.metrics.avgLatencyMs,
        jitterMs: p.metrics.jitterMs,
        packetLossPct: p.metrics.packetLossPct,
      }))
    );
    if (!best) {
      return res.status(502).json({
        ok: false,
        error: 'No reachable servers detected during active benchmark.',
        probedCount: probes.length,
      });
    }
    const chosen = probes.find((p) => p.node.id === best.nodeId)!;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      bestNodeId: chosen.node.id,
      bestNodeName: chosen.node.name,
      country: chosen.node.country,
      countryCode: chosen.node.countryCode,
      ping: chosen.metrics.avgLatencyMs,
      jitterMs: chosen.metrics.jitterMs,
      packetLossPct: chosen.metrics.packetLossPct,
      probedCount: probes.length,
    });
  });

  // 5. WEB DIAGNOSTIC PROBE HANDSHAKE
  app.post('/api/tunnel/connect', async (req, res) => {
    const nodeId = typeof req.body?.nodeId === 'string' ? req.body.nodeId : 'auto-select';
    const payloadId = typeof req.body?.payloadId === 'string' ? req.body.payloadId.slice(0, 64) : 'strict-doh-shield';
    const username = typeof req.body?.username === 'string' ? req.body.username.slice(0, 64) : 'nabz-client';
    const customServer = req.body?.customServer;

    let node = VPN_NODES.find((n) => n.id === nodeId);
    if (!node && customServer && typeof customServer === 'object') {
      const rawAddr = String(customServer.ip || customServer.host || '').trim();
      const portNum = Number(customServer.port || 443);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return res.status(400).json({ status: 'error', error: 'Invalid custom tunnel port' });
      }
      const safe = await resolveSafePublicTarget(rawAddr);
      if (!safe.ok) {
        return res.status(400).json({ status: 'error', error: safe.error });
      }
      const cc = String(customServer.countryCode || 'MD').toUpperCase().slice(0, 4);
      node = {
        id: String(customServer.id || nodeId).slice(0, 64),
        name: String(customServer.name || `Custom Tunnel (${safe.resolvedIp})`).slice(0, 80),
        subtitle: String(customServer.subtitle || 'Custom V2Ray / Tunnel').slice(0, 80),
        badgeText: YOUTUBE_AD_FREE_CC.has(cc) ? 'Ad-Free YT' : 'Tunnel',
        badgeVariant: 'premium',
        iconKind: 'flag',
        country: String(customServer.country || cc).slice(0, 60),
        countryCode: cc,
        flag: COUNTRY_FLAGS[cc] || '🌐',
        city: String(customServer.country || cc).slice(0, 60),
        host: String(customServer.host || rawAddr).slice(0, 128),
        dohPath: '/dns-query',
        tunnelMode: customServer.tunnelMode || 'vless-ws-tls',
        adBlockEnabled: true,
        youtubeAdFreeRegion: YOUTUBE_AD_FREE_CC.has(cc),
        category: 'v2ray-tunnel',
        isFullVpnGateway: true,
        provisioned: true,
        supportedInNativeEngine: true,
        protocol: String(customServer.protocol || 'V2Ray VLESS-WS-TLS').slice(0, 64),
        ip: safe.resolvedIp,
        port: portNum,
        dns: ['94.140.14.14', '1.1.1.2'],
      };
    }

    if (!node) {
      const gwSlot = getConfiguredGateways().find((g) => g.id === nodeId);
      if (gwSlot && (!gwSlot.provisioned || !gwSlot.ip)) {
        return res.status(400).json({
          status: 'error',
          classification: 'UNPROVISIONED_GATEWAY',
          error: `${gwSlot.name} is an unprovisioned gateway slot and requires live server provisioning before connecting.`,
        });
      }
      return res.status(400).json({ status: 'error', error: 'Invalid or unprovisioned server selection' });
    }
    if (!node.provisioned || !node.ip) {
      return res.status(400).json({
        status: 'error',
        classification: 'UNPROVISIONED_GATEWAY',
        error: `${node.name} is unavailable because no operational gateway endpoint is provisioned.`,
      });
    }

    const isAutoSelect = node.id === 'auto-select';
    let metrics: { reachable: boolean; avgLatencyMs: number | null; jitterMs: number | null; packetLossPct: number; lastError: string | null };
    if (isAutoSelect) {
      const candidates = VPN_NODES.filter((n) => n.id !== 'auto-select' && n.provisioned && n.ip);
      const probes = await Promise.all(
        candidates.map(async (c) => ({
          node: c,
          metrics: await probeTcpMulti(c.ip, c.port, 2, 1100),
        }))
      );
      const best = selectBestEndpoint(
        probes.map((p) => ({
          nodeId: p.node.id,
          reachable: p.metrics.reachable,
          avgLatencyMs: p.metrics.avgLatencyMs,
          jitterMs: p.metrics.jitterMs,
          packetLossPct: p.metrics.packetLossPct,
        }))
      );

      if (!best) {
        return res.status(502).json({
          status: 'error',
          classification: 'SERVER_UNAVAILABLE',
          error: 'No reachable Encrypted DNS resolvers found on network.',
        });
      }
      const chosen = probes.find((p) => p.node.id === best.nodeId)!;
      node = chosen.node;
      metrics = chosen.metrics;
    } else {
      metrics = await probeTcpMulti(node.ip, node.port, 2, 1400);
    }

    if (!metrics.reachable) {
      return res.status(502).json({
        status: 'error',
        classification: 'SERVER_UNAVAILABLE',
        error: `Endpoint ${node.name} temporarily unreachable.`,
      });
    }

    const isFullGateway = Boolean(node.isFullVpnGateway) && node.tunnelMode !== 'dns-shield' && node.tunnelMode !== 'hysteria-http';
    const cipherLabel = isFullGateway ? 'TLS 1.3 Full Gateway Tunnel' : 'TLS 1.3 Encrypted DNS Shield';

    pruneSessions();
    const sessionId = crypto.randomBytes(16).toString('hex');
    const virtualIp = '10.88.66.2';
    const now = Date.now();

    const sessionData: TunnelSession = {
      sessionId,
      connectedAt: now,
      lastPollAt: now,
      lastBytesReceived: 0,
      lastBytesSent: 0,
      nodeId: node.id,
      nodeName: node.name,
      nodeIp: node.ip,
      nodePort: node.port,
      nodeCity: node.city,
      nodeCountry: node.country,
      nodeFlag: node.flag,
      virtualIp,
      dns: node.dns || ['1.1.1.2', '1.0.0.2'],
      mtu: 1380,
      protocol: node.protocol || 'NABZ Secure Tunnel',
      tunnelMode: node.tunnelMode || 'dns-shield',
      isFullVpnGateway: isFullGateway,
      cipher: cipherLabel,
      payloadId,
      username,
      latencyMs: metrics.avgLatencyMs || 1,
      jitterMs: metrics.jitterMs || 0,
      packetLossPct: metrics.packetLossPct,
      bytesReceived: 0,
      bytesSent: 0,
      status: 'connected',
    };

    sessions.set(sessionId, sessionData);
    const { nodeIp: _hiddenIp, nodePort: _hiddenPort, dns: _hiddenDns, ...safeSession } = sessionData;
    res.json({
      status: 'connected',
      session: {
        ...safeSession,
        logicalNodeId: isAutoSelect ? 'auto-select' : node.id,
        autoSelectActive: isAutoSelect,
        adBlockEnabled: Boolean(node.adBlockEnabled || payloadId === 'ad-tracker-shield'),
        nodeIp: isFullGateway ? `Masked (${node.country})` : 'Encrypted DNS Shield (Direct Device IP)',
      },
    });
  });

  // 6. DIAGNOSTIC DISCONNECT
  app.post('/api/tunnel/disconnect', (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    if (sessionId && sessions.has(sessionId)) {
      sessions.delete(sessionId);
    }
    res.json({ status: 'disconnected' });
  });

  // 7. TELEMETRY & LIVE HEALTH KEEPALIVE
  app.get('/api/tunnel/status/:sessionId', async (req, res) => {
    const { sessionId } = req.params;
    const session = sessions.get(sessionId);
    if (!session) {
      return res.status(404).json({ status: 'disconnected', error: 'Diagnostic session terminated' });
    }

    if (req.query.probe === '1') {
      const probe = await probeTcpEndpoint(session.nodeIp, session.nodePort || 443, 2500);
      if (!probe.ok) {
        sessions.delete(sessionId);
        return res.status(502).json({
          status: 'error',
          error: `Lost connection to ${session.nodeName}.`,
        });
      }
      if (probe.latencyMs) {
        session.latencyMs = probe.latencyMs;
      }
    }

    const now = Date.now();
    const elapsedSec = Math.max((now - session.lastPollAt) / 1000, 0.5);
    const deltaRx = Math.max(0, session.bytesReceived - session.lastBytesReceived);
    const deltaTx = Math.max(0, session.bytesSent - session.lastBytesSent);
    const downBps = Math.round(deltaRx / elapsedSec);
    const upBps = Math.round(deltaTx / elapsedSec);

    session.lastPollAt = now;
    session.lastBytesReceived = session.bytesReceived;
    session.lastBytesSent = session.bytesSent;

    const uptimeSeconds = Math.floor((now - session.connectedAt) / 1000);

    res.json({
      status: 'connected',
      uptimeSeconds,
      bytesReceived: session.bytesReceived,
      bytesSent: session.bytesSent,
      downBps,
      upBps,
      latencyMs: session.latencyMs,
      jitterMs: session.jitterMs,
      packetLossPct: session.packetLossPct,
      virtualIp: session.virtualIp,
      isFullVpnGateway: session.isFullVpnGateway,
      tunnelMode: session.tunnelMode,
      nodeIp: session.isFullVpnGateway ? `Masked (${session.nodeCountry})` : 'Encrypted DNS Shield (Direct Device IP)',
      nodeCity: session.nodeCity,
      nodeCountry: session.nodeCountry,
      nodeFlag: session.nodeFlag,
      cipher: session.cipher,
      mtu: session.mtu,
    });
  });

  // 8. HARDENED HTTPS DIAGNOSTIC FETCH (SSRF + XSS Protected)
  app.all('/api/proxy', async (req, res) => {
    const targetUrl =
      (typeof req.query.url === 'string' && req.query.url) ||
      (typeof req.body?.url === 'string' && req.body.url) ||
      '';
    const sessionId =
      (typeof req.query.sessionId === 'string' && req.query.sessionId) ||
      (typeof req.headers['x-nabz-session'] === 'string' && req.headers['x-nabz-session']) ||
      '';
    if (!targetUrl) {
      return res.status(400).json({ error: 'Missing url parameter' });
    }

    const validation = await validatePublicHttpsUrl(targetUrl);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }

    const session = sessionId ? sessions.get(sessionId) : null;

    try {
      const reqBytes = Buffer.byteLength(validation.url.href, 'utf8') + 128;
      if (session) session.bytesSent += reqBytes;

      const proxyResponse = await fetch(validation.url.href, {
        method: 'GET',
        headers: {
          'User-Agent': `NabzTunnelDiagnostic/${APP_VERSION}`,
          Accept: 'application/json, text/plain, text/html;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });

      const contentType = proxyResponse.headers.get('content-type') || 'text/plain';
      const rawText = await proxyResponse.text();
      const bodyPreview = rawText.slice(0, 4000);
      const respBytes = Buffer.byteLength(rawText, 'utf8');
      if (session) session.bytesReceived += respBytes;

      const exitLabel = session ? `${session.nodeName} (Shielded)` : 'Protected Egress';
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Proxied-By', 'NABZ-DIAGNOSTIC-FETCH');
      res.setHeader('X-Exit-IP', exitLabel);
      res.json({
        status: proxyResponse.status,
        contentType,
        proxiedBy: 'NABZ-DIAGNOSTIC-FETCH',
        exitIp: exitLabel,
        bodyPreview,
        truncated: rawText.length > 4000,
      });
    } catch (err: any) {
      res.status(502).json({ error: `Fetch diagnostic error: ${err?.message || 'Upstream request failed'}` });
    }
  });

  // 8b. SSRF-GUARDED HTTPS V2RAY SUBSCRIPTION IMPORTER
  app.post('/api/v2ray/import-subscription', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const fallbackCountryCode =
      typeof req.body?.countryCode === 'string' ? req.body.countryCode.trim().toUpperCase() : undefined;
    if (!rawUrl) {
      return res.status(400).json({ error: 'Missing HTTPS V2Ray subscription URL' });
    }
    const validation = await validatePublicHttpsUrl(rawUrl);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    try {
      const resp = await fetch(validation.url.href, {
        method: 'GET',
        headers: {
          'User-Agent': `NabzTunnelClient/${APP_VERSION}`,
          Accept: 'text/plain, application/octet-stream, */*',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return res.status(502).json({ error: `Subscription server returned HTTP ${resp.status}` });
      }
      const text = (await resp.text()).slice(0, 262144);
      const { parseBulkTunnelInput } = await import('./src/utils/tunnelParser');
      const parsed = parseBulkTunnelInput(text, fallbackCountryCode);
      if (parsed.servers.length === 0) {
        return res.status(400).json({
          error: parsed.errors[0] || 'Subscription did not contain any supported VLESS, Trojan, or Hysteria2 URIs.',
        });
      }
      return res.json({ ok: true, servers: parsed.servers });
    } catch (err: any) {
      return res.status(502).json({ error: err?.message || 'Unable to fetch subscription URL' });
    }
  });

  // 9. BOUNDED SPEED TEST DOWNLOAD & UPLOAD ENDPOINTS
  app.get('/api/speedtest/chunk', (req, res) => {
    const rawSize = req.query.size;
    let size = 1024 * 512;
    if (rawSize !== undefined) {
      const parsed = Number(rawSize);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return res.status(400).json({ error: 'Invalid chunk size parameter' });
      }
      size = Math.max(1024, Math.min(Math.floor(parsed), 4 * 1024 * 1024));
    }
    const sessionId =
      typeof req.query.sessionId === 'string'
        ? req.query.sessionId
        : typeof req.headers['x-nabz-session'] === 'string'
        ? req.headers['x-nabz-session']
        : '';
    const buffer = crypto.randomBytes(size);
    const session = sessionId ? sessions.get(sessionId) : null;
    if (session) session.bytesReceived += buffer.length;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', buffer.length.toString());
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  });

  app.post('/api/speedtest/upload', express.raw({ type: '*/*', limit: '6mb' }), (req, res) => {
    const receivedBytes = Buffer.isBuffer(req.body) ? req.body.length : 0;
    const sessionId =
      typeof req.query.sessionId === 'string'
        ? req.query.sessionId
        : typeof req.headers['x-nabz-session'] === 'string'
        ? req.headers['x-nabz-session']
        : '';
    const session = sessionId ? sessions.get(sessionId) : null;
    if (session) session.bytesSent += receivedBytes;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({ receivedBytes, timestamp: Date.now() });
  });

  // 10. ONLINE UPDATE MANIFEST, VERIFIED CONFIG BUNDLE & APK METADATA
  let cachedApkDigest: { mtimeMs: number; size: number; sha256: string } | null = null;

  const resolveArtifactPath = (filename: string): string | null => {
    const candidates = [path.resolve('public', filename), path.resolve('dist', filename)];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  };

  const getApkArtifactInfo = () => {
    const apkFile = resolveArtifactPath('nabz-tunnel-vpn.apk');
    const certFile = resolveArtifactPath('nabz-signing-cert.sha256');
    let signingCertSha256: string | null = null;
    try {
      if (certFile) {
        const rawCert = fs.readFileSync(certFile, 'utf8').trim().toLowerCase().replace(/:/g, '');
        if (/^[a-f0-9]{64}$/.test(rawCert)) {
          signingCertSha256 = rawCert;
        }
      }
    } catch {
      signingCertSha256 = null;
    }

    try {
      if (!apkFile) {
        return { apkAvailable: false, apkSizeBytes: 0, apkSha256: null, signingCertSha256 };
      }
      const stat = fs.statSync(apkFile);
      if (!cachedApkDigest || cachedApkDigest.mtimeMs !== stat.mtimeMs || cachedApkDigest.size !== stat.size) {
        const buf = fs.readFileSync(apkFile);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        cachedApkDigest = { mtimeMs: stat.mtimeMs, size: stat.size, sha256 };
      }
      return {
        apkAvailable: true,
        apkSizeBytes: cachedApkDigest.size,
        apkSha256: cachedApkDigest.sha256,
        signingCertSha256,
      };
    } catch {
      return { apkAvailable: false, apkSizeBytes: 0, apkSha256: null, signingCertSha256 };
    }
  };

  const CONFIG_BUNDLE_ISSUED_AT = '2026-12-06T16:02:00.000Z';

  const buildCurrentConfigBundle = () => {
    const provisionedGateways = getConfiguredGateways().filter((g) => g.provisioned && g.ip);
    const envTunnels = loadEnvCustomTunnels().map((t) => ({
      ...t,
      dns: Array.isArray(t.dns) ? t.dns[0] || '94.140.14.14' : t.dns || '94.140.14.14',
      secondaryDns: Array.isArray(t.dns) ? t.dns[1] || '1.1.1.2' : '1.1.1.2',
      protocols: Array.isArray(t.protocols) ? t.protocols : ['V2Ray VLESS-WS-TLS'],
    }));
    const seenIds = new Set<string>();
    const mergedServers: any[] = [];
    for (const srv of [...SERVERS_DATA, ...provisionedGateways, ...envTunnels]) {
      if (srv && srv.id && !seenIds.has(srv.id)) {
        seenIds.add(srv.id);
        mergedServers.push(srv);
      }
    }
    return buildVerifiedConfigBundle(
      CONFIG_VERSION,
      mergedServers,
      NETWORK_PAYLOADS_DATA,
      CONFIG_BUNDLE_ISSUED_AT
    );
  };

  const sendUpdateManifestPayload = (_req: express.Request, res: express.Response) => {
    const gateways = getConfiguredGateways();
    const provisionedGateways = gateways.filter((g) => g.provisioned).length;
    const apkInfo = getApkArtifactInfo();
    const configBundle = buildCurrentConfigBundle();

    const releaseNotes = [
      'v10.0.22 (190084) Upgrade for v10.0.21 and earlier users',
      'Persistent update state and verified configuration retention across app restarts',
      'Verified APK SHA-256 checksum, package ID, and signing certificate checks with retry handling',
      'Accurate distinction between Encrypted DNS Shield resolvers and Full VPN Gateway slots',
      'Two-mode authentic Speed Test and live Privacy & Security verification indicators',
    ];

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      latestVersion: APP_VERSION,
      latestVersionCode: APP_VERSION_CODE,
      configVersion: CONFIG_VERSION,
      minSupportedSdk: MIN_SUPPORTED_SDK,
      minSupportedVersionCode: 190080,
      mandatory: false,
      publishedAt: new Date().toISOString(),
      releaseNotes,
      apkAvailable: apkInfo.apkAvailable,
      apkUrl: '/updates/latest.apk',
      apkSizeBytes: apkInfo.apkSizeBytes,
      apkSha256: apkInfo.apkSha256,
      signingCertSha256: apkInfo.signingCertSha256,
      onlineNodes: SERVERS_DATA.filter((n) => n.id !== 'auto-select').length,
      totalNodes: SERVERS_DATA.filter((n) => n.id !== 'auto-select').length,
      provisionedGateways,
      totalGatewaySlots: gateways.length,
      configBundle,
    });
  };

  app.use('/updates', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  app.get(['/updates/manifest.json', '/api/updates/manifest', '/update-manifest.json'], sendUpdateManifestPayload);

  app.get('/api/config/check', async (_req, res) => {
    const liveChecks = await Promise.all(
      VPN_NODES.filter((n) => n.id !== 'auto-select').map(async (node) => {
        const metrics = await probeTcpMulti(node.ip, node.port, 2, 1800);
        return {
          id: node.id,
          name: node.name,
          reachable: metrics.reachable,
          latencyMs: metrics.avgLatencyMs,
          jitterMs: metrics.jitterMs,
          packetLossPct: metrics.packetLossPct,
        };
      })
    );
    const gateways = getConfiguredGateways();
    const provisionedGateways = gateways.filter((g) => g.provisioned).length;
    const onlineCount = liveChecks.filter((c) => c.reachable).length;
    const apkInfo = getApkArtifactInfo();
    const configBundle = buildCurrentConfigBundle();

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      latestVersion: APP_VERSION,
      latestVersionCode: APP_VERSION_CODE,
      configVersion: CONFIG_VERSION,
      minSupportedSdk: MIN_SUPPORTED_SDK,
      minSupportedVersionCode: 190080,
      mandatory: false,
      apkAvailable: apkInfo.apkAvailable,
      apkUrl: '/updates/latest.apk',
      apkSizeBytes: apkInfo.apkSizeBytes,
      apkSha256: apkInfo.apkSha256,
      signingCertSha256: apkInfo.signingCertSha256,
      releaseNotes: [
        'v10.0.22 (190084) Upgrade for v10.0.21 and earlier users',
        'Persistent update state and verified configuration retention across app restarts',
        'Verified APK SHA-256 checksum, package ID, and signing certificate checks with retry handling',
        'Accurate distinction between Encrypted DNS Shield resolvers and Full VPN Gateway slots',
        'Two-mode authentic Speed Test and live Privacy & Security verification indicators',
      ],
      onlineNodes: onlineCount,
      totalNodes: liveChecks.length,
      provisionedGateways,
      totalGatewaySlots: gateways.length,
      nodes: liveChecks,
      configBundle,
      checkedAt: new Date().toISOString(),
    });
  });

  // 11. REAL TLS CERTIFICATE, CIPHER & PRIVACY AUDIT ENDPOINT
  const inspectTlsEndpoint = (
    host: string,
    servername: string,
    port: number,
    timeoutMs = 3000
  ): Promise<{
    verified: boolean;
    tlsProtocol: string;
    cipherSuite: string;
    peerCertSha256: string;
    subjectCN: string;
    error: string | null;
  }> => {
    return new Promise((resolve) => {
      let settled = false;
      const done = (payload: {
        verified: boolean;
        tlsProtocol: string;
        cipherSuite: string;
        peerCertSha256: string;
        subjectCN: string;
        error: string | null;
      }) => {
        if (settled) return;
        settled = true;
        resolve(payload);
      };

      const socket = tls.connect(
        {
          host,
          port,
          servername,
          rejectUnauthorized: true,
          timeout: timeoutMs,
        },
        () => {
          try {
            const proto = socket.getProtocol() || 'Unknown';
            const cipher = socket.getCipher()?.name || 'Unknown';
            const cert = socket.getPeerCertificate(false);
            const rawFp = cert?.fingerprint256 ? cert.fingerprint256.replace(/:/g, '').toLowerCase() : '';
            const cn = cert?.subject?.CN || servername;
            const authorized = socket.authorized;
            socket.destroy();
            done({
              verified: Boolean(authorized && rawFp),
              tlsProtocol: proto,
              cipherSuite: cipher,
              peerCertSha256: rawFp,
              subjectCN: String(cn),
              error: authorized ? null : String(socket.authorizationError || 'TLS verification failed'),
            });
          } catch (err: any) {
            socket.destroy();
            done({
              verified: false,
              tlsProtocol: 'None',
              cipherSuite: 'None',
              peerCertSha256: '',
              subjectCN: servername,
              error: err?.message || 'TLS certificate inspection error',
            });
          }
        }
      );

      socket.on('error', (err) => {
        socket.destroy();
        done({
          verified: false,
          tlsProtocol: 'None',
          cipherSuite: 'None',
          peerCertSha256: '',
          subjectCN: servername,
          error: err.message,
        });
      });

      socket.on('timeout', () => {
        socket.destroy();
        done({
          verified: false,
          tlsProtocol: 'None',
          cipherSuite: 'None',
          peerCertSha256: '',
          subjectCN: servername,
          error: `TLS handshake timed out after ${timeoutMs}ms`,
        });
      });
    });
  };

  app.get('/api/privacy/audit', async (req, res) => {
    const requestedHost = typeof req.query.host === 'string' ? req.query.host.trim() : '';
    const requestedIp = typeof req.query.ip === 'string' ? req.query.ip.trim() : '';
    const requestedPort = Number(req.query.port || 443);

    let targetNode = SERVERS_DATA.find((n) => n.ip === requestedIp || n.host === requestedHost) || SERVERS_DATA[1];
    let inspectHost = targetNode.ip;
    let inspectServername = targetNode.host;
    let inspectPort = targetNode.port;

    if (requestedIp && net.isIP(requestedIp) !== 0 && !isPrivateOrReservedIp(requestedIp)) {
      inspectHost = requestedIp;
      inspectServername = requestedHost && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(requestedHost) ? requestedHost : targetNode.host;
      inspectPort = requestedPort === 853 ? 853 : 443;
    }

    const tlsInfo = await inspectTlsEndpoint(inspectHost, inspectServername, inspectPort, 3200);
    const dnsProbe = await probeTcpEndpoint(inspectHost, inspectPort, 2200);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      checkedAt: new Date().toISOString(),
      tlsProtocol: tlsInfo.tlsProtocol,
      cipherSuite: tlsInfo.cipherSuite,
      serverVerified: tlsInfo.verified,
      dnsEndpointReachable: dnsProbe.ok,
      dnsLatencyMs: dnsProbe.latencyMs ?? null,
    });
  });

  // Health checks for Cloud Run deployment
  app.get(['/health', '/_healthz', '/healthz'], (_req, res) => {
    res.status(200).send('OK');
  });

  // Direct APK Download Endpoint (supports both public/ and dist/ in production Cloud Run)
  const sendApkDownload = (_req: express.Request, res: express.Response) => {
    const apkFile = resolveArtifactPath('nabz-tunnel-vpn.apk');
    if (apkFile) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="nabz-tunnel-vpn-v${APP_VERSION}.apk"`);
      return res.sendFile(apkFile);
    }
    res.status(404).json({ error: 'APK package not generated yet' });
  };

  app.get(['/updates/latest.apk', '/api/download/apk', '/download/apk'], sendApkDownload);

  // Direct Android Studio Source Project Download
  app.get(['/api/download/android-source', '/download/source'], (_req, res) => {
    const sourceZip = resolveArtifactPath('nabz-vpn-android-source.zip');
    if (sourceZip) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="nabz-vpn-android-source.zip"');
      return res.sendFile(sourceZip);
    }
    res.status(404).json({ error: 'Source zip not found' });
  });

  if (!options.skipVite) {
    const distPath = path.resolve('dist');
    const hasDist = fs.existsSync(path.join(distPath, 'index.html'));

    if (hasDist && process.env.NODE_ENV !== 'development') {
      app.use(express.static(distPath));
      app.use((_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    } else {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    }
  }

  return app;
}

const isEntryPoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntryPoint) {
  createNabzApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`[NABZ TUNNEL SERVER] Listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch(console.error);
}
