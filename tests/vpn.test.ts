import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  AdminAuthManager,
  SlidingWindowRateLimiter,
  buildVerifiedConfigBundle,
  classifyServerProbeState,
  computeAdaptiveMtu,
  computePacketLossAndJitter,
  isPrivateOrReservedIp,
  loadProvisionedGateways,
  selectBestEndpoint,
  validateConfigBundle,
  validatePublicHttpsUrl,
} from '../src/utils/networkSecurity';
import {
  LEGACY_CARRIER_AUDIT_ENTRIES,
  NETWORK_PAYLOADS_DATA,
  REGIONAL_GATEWAY_SLOTS,
  SERVERS_DATA,
} from '../src/data/vpnData';
import { generateAppleMobileConfig } from '../src/utils/appleProfileGenerator';
import {
  buildManualV2RayServer,
  isYouTubeAdFreeCountryCode,
  parseBulkTunnelInput,
  parseOvpnTextToServer,
  parseTunnelUriToServer,
} from '../src/utils/tunnelParser';
import { validateUpdateOriginInput } from '../src/utils/updateOrigin';
import { hasConfigBundleContentChanged } from '../src/utils/configValidation';
import {
  buildWelcomeVersionKey,
  getUpdateReleaseKey,
  shouldShowUpdateBanner,
  shouldShowWelcomePopup,
} from '../src/utils/updateState';
import { createNabzApp } from '../server';

describe('Security, SSRF & Network Utilities', () => {
  it('blocks private, loopback, CGNAT, and metadata IP addresses', () => {
    assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
    assert.equal(isPrivateOrReservedIp('100.64.12.1'), true);
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
    assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
    assert.equal(isPrivateOrReservedIp('192.168.1.1'), true);
    assert.equal(isPrivateOrReservedIp('::1'), true);
    assert.equal(isPrivateOrReservedIp('fe80::1'), true);
    assert.equal(isPrivateOrReservedIp('fc00::1'), true);
    assert.equal(isPrivateOrReservedIp('1.1.1.2'), false);
    assert.equal(isPrivateOrReservedIp('9.9.9.9'), false);
  });

  it('rejects insecure or SSRF URLs and permits public HTTPS URLs', async () => {
    const httpScheme = await validatePublicHttpsUrl('http://example.com');
    assert.equal(httpScheme.ok, false);

    const metadataUrl = await validatePublicHttpsUrl('https://169.254.169.254/latest/meta-data/');
    assert.equal(metadataUrl.ok, false);

    const localhostUrl = await validatePublicHttpsUrl('https://localhost:443/api');
    assert.equal(localhostUrl.ok, false);

    const customPortUrl = await validatePublicHttpsUrl('https://1.1.1.2:8443/dns-query');
    assert.equal(customPortUrl.ok, false);

    const publicUrl = await validatePublicHttpsUrl('https://1.1.1.2/dns-query');
    assert.equal(publicUrl.ok, true);

    assert.deepEqual(validateUpdateOriginInput('https://nabz-app-xyz.run.app/api/updates/manifest'), {
      ok: true,
      origin: 'https://nabz-app-xyz.run.app',
    });
    assert.deepEqual(validateUpdateOriginInput('https://nabztonny-collab.github.io/NABZ-TUNNEL-VPN/'), {
      ok: true,
      origin: 'https://nabztonny-collab.github.io/NABZ-TUNNEL-VPN',
    });
    assert.deepEqual(
      validateUpdateOriginInput('https://nabztonny-collab.github.io/NABZ-TUNNEL-VPN/updates/manifest.json'),
      {
        ok: true,
        origin: 'https://nabztonny-collab.github.io/NABZ-TUNNEL-VPN',
      }
    );
    assert.equal(validateUpdateOriginInput('https://nabztonny-collab.github.io/NABZ-TUNNEL-VPN/../secret').ok, false);
    assert.equal(validateUpdateOriginInput('http://nabz-app-xyz.run.app').ok, false);
    assert.equal(validateUpdateOriginInput('https://127.0.0.1').ok, false);
    assert.equal(validateUpdateOriginInput('https://169.254.169.254').ok, false);
  });

  it('computes adaptive MTU and matching TCP MSS across LTE, Wi-Fi, and constrained links', () => {
    assert.deepEqual(computeAdaptiveMtu('cellular'), { mtu: 1380, mss: 1340 });
    assert.deepEqual(computeAdaptiveMtu('wifi'), { mtu: 1420, mss: 1380 });
    assert.deepEqual(computeAdaptiveMtu('cellular', 1320), { mtu: 1320, mss: 1280 });
    assert.deepEqual(computeAdaptiveMtu('wifi', 1600), { mtu: 1420, mss: 1380 });
    assert.deepEqual(computeAdaptiveMtu('cellular', 900), { mtu: 1380, mss: 1340 });
  });

  it('calculates multi-probe packet loss, jitter, and optimal failover selection', () => {
    const metrics = computePacketLossAndJitter([
      { ok: true, latencyMs: 40 },
      { ok: false, error: 'timeout' },
      { ok: true, latencyMs: 60 },
    ]);
    assert.equal(metrics.reachable, true);
    assert.equal(metrics.avgLatencyMs, 50);
    assert.equal(metrics.jitterMs, 20);
    assert.equal(metrics.packetLossPct, 33);

    const best = selectBestEndpoint([
      { nodeId: 'down-node', reachable: false, avgLatencyMs: null, jitterMs: null, packetLossPct: 100 },
      { nodeId: 'lossy-node', reachable: true, avgLatencyMs: 25, jitterMs: 5, packetLossPct: 33 },
      { nodeId: 'healthy-node', reachable: true, avgLatencyMs: 48, jitterMs: 2, packetLossPct: 0 },
    ]);
    assert.equal(best?.nodeId, 'healthy-node');
  });

  it('distinguishes connectivity states accurately without conflating TUN with internet access', () => {
    assert.equal(classifyServerProbeState({ dnsOk: true, http204Status: 204 }), 'FULL_INTERNET');
    assert.equal(
      classifyServerProbeState({ dnsOk: true, http204Status: 302, http204Redirect: true }),
      'RESTRICTED_OR_CAPTIVE'
    );
    assert.equal(classifyServerProbeState({ dnsOk: true, http204Status: null }), 'RESTRICTED_OR_CAPTIVE');
    assert.equal(classifyServerProbeState({ dnsOk: false, http204Status: null }), 'NO_INTERNET');
  });

  it('never invents gateway credentials/IPs and rejects private IPs in NABZ_GATEWAYS_JSON', () => {
    const defaults = loadProvisionedGateways('');
    assert.equal(defaults.length, 5);
    assert.ok(defaults.every((g) => g.provisioned === false && g.ip === ''));

    const malicious = loadProvisionedGateways(
      JSON.stringify([
        { id: 'gw-uganda-east-africa', ip: '127.0.0.1', port: 51820 },
        { id: 'gw-kenya-nairobi', ip: '198.51.100.42', host: 'ke.example.net', port: 51820, loadPct: 24 },
      ])
    );
    const ug = malicious.find((g) => g.id === 'gw-uganda-east-africa');
    const ke = malicious.find((g) => g.id === 'gw-kenya-nairobi');
    assert.equal(ug?.provisioned, false);
    assert.equal(ke?.provisioned, true);
    assert.equal(ke?.ip, '198.51.100.42');
    assert.equal(ke?.loadPct, 24);
  });

  it('restores classic server/payload entries backed by public endpoints and escapes XML metacharacters in Apple .mobileconfig', () => {
    assert.ok(LEGACY_CARRIER_AUDIT_ENTRIES.length >= 3);
    assert.ok(SERVERS_DATA.some((s) => s.id === 'super-speed' && !isPrivateOrReservedIp(s.ip)));
    assert.equal(SERVERS_DATA.some((s) => /cloudflare|vpngate|quad9|adguard|controld|opendns/i.test(s.name)), false);
    const nativePayloads = NETWORK_PAYLOADS_DATA.filter((p) => p.supportedInNativeEngine);
    assert.ok(nativePayloads.length >= 5);
    assert.ok(nativePayloads.every((p) => p.dnsIp && !isPrivateOrReservedIp(p.dnsIp)));

    const xml = generateAppleMobileConfig(
      SERVERS_DATA[1],
      NETWORK_PAYLOADS_DATA[0],
      'user&<script>alert(1)</script>'
    );
    assert.equal(xml.includes('<script>'), false);
    assert.equal(xml.includes('&lt;script&gt;'), true);
  });

  it('enforces sliding-window rate limits and scrypt/HMAC key rotation', () => {
    const limiter = new SlidingWindowRateLimiter(3, 10_000);
    assert.equal(limiter.check('1.2.3.4', 1000).allowed, true);
    assert.equal(limiter.check('1.2.3.4', 2000).allowed, true);
    assert.equal(limiter.check('1.2.3.4', 3000).allowed, true);
    const fourth = limiter.check('1.2.3.4', 4000);
    assert.equal(fourth.allowed, false);
    assert.ok(fourth.retryAfterSec >= 1);

    const auth = new AdminAuthManager();
    assert.equal(auth.isSetupRequired(), true);
    const claim = auth.claimAdminPassword('StrongOperatorPass!2026');
    assert.equal(claim.ok, true);
    if (!claim.ok) return;

    assert.equal(auth.verifyBearerHeader(`Bearer ${claim.token}`).valid, true);
    const rotated = auth.rotateSigningKey();
    assert.equal(rotated.keyVersion, 2);
    assert.equal(auth.verifyBearerHeader(`Bearer ${claim.token}`).valid, false);
    assert.equal(auth.verifyBearerHeader(`Bearer ${rotated.token}`).valid, true);
  });

  it('builds and verifies SHA-256 signed configuration bundles and rejects tampering or private IPs', () => {
    const bundle = buildVerifiedConfigBundle('10.0.13', SERVERS_DATA, NETWORK_PAYLOADS_DATA, '2026-12-01T00:00:00.000Z');
    const okCheck = validateConfigBundle(bundle);
    assert.equal(okCheck.ok, true);

    const tamperedIp = {
      ...bundle,
      servers: bundle.servers.map((s, idx) => (idx === 1 ? { ...s, ip: '9.9.9.9' } : s)),
    };
    assert.equal(validateConfigBundle(tamperedIp).ok, false);

    const tamperedPriv = buildVerifiedConfigBundle(
      '10.0.13',
      SERVERS_DATA.map((s, idx) => (idx === 1 ? { ...s, ip: '127.0.0.1', provisioned: true } : s)),
      NETWORK_PAYLOADS_DATA
    );
    assert.equal(validateConfigBundle(tamperedPriv).ok, false);
  });

  it('parses V2Ray/SOCKS5 URIs, tags Moldova/Albania/Russia YouTube ad-free regions, and blocks private targets', () => {
    assert.equal(isYouTubeAdFreeCountryCode('MD'), true);
    assert.equal(isYouTubeAdFreeCountryCode('AL'), true);
    assert.equal(isYouTubeAdFreeCountryCode('RU'), true);
    assert.equal(isYouTubeAdFreeCountryCode('US'), false);

    const vless = parseTunnelUriToServer(
      'vless://11111111-2222-3333-4444-555555555555@185.199.108.153:443?type=ws&path=/ws&sni=cdn.example.md#Moldova-Free-YT'
    );
    assert.equal(vless.ok, true);
    if (vless.ok) {
      assert.equal(vless.server.tunnelMode, 'vless-ws-tls');
      assert.equal(vless.server.countryCode, 'MD');
      assert.equal(vless.server.youtubeAdFreeRegion, true);
      assert.equal(vless.server.tunnelPath, '/ws');
    }

    const ssrfVless = parseTunnelUriToServer(
      'vless://11111111-2222-3333-4444-555555555555@127.0.0.1:443#Local'
    );
    assert.equal(ssrfVless.ok, false);

    const ssrfMeta = parseTunnelUriToServer('socks5://169.254.169.254:1080');
    assert.equal(ssrfMeta.ok, false);

    const ovpn = parseOvpnTextToServer('client\ndev tun\nproto udp\nremote 94.140.14.14 1194\n', 'MD Test', 'MD');
    assert.equal(ovpn.ok, true);
    if (ovpn.ok) {
      assert.equal(ovpn.server.tunnelMode, 'openvpn');
      assert.equal(ovpn.server.youtubeAdFreeRegion, true);
      assert.equal(ovpn.server.port, 1194);
    }

    const dupBundle = buildVerifiedConfigBundle(
      '10.0.22',
      [...SERVERS_DATA, SERVERS_DATA[1]],
      NETWORK_PAYLOADS_DATA
    );
    assert.equal(validateConfigBundle(dupBundle).ok, false);

    const unsupportedProtoBundle = buildVerifiedConfigBundle(
      '10.0.22',
      SERVERS_DATA.map((s, idx) => (idx === 1 ? { ...s, tunnelMode: 'wireguard' as any } : s)),
      NETWORK_PAYLOADS_DATA
    );
    assert.equal(validateConfigBundle(unsupportedProtoBundle).ok, false);

    const hy2 = parseTunnelUriToServer('hy2://secret-pass@1.1.1.2:443?sni=security.cloudflare-dns.com#Hysteria-MD');
    assert.equal(hy2.ok, true);
    if (hy2.ok) {
      assert.equal(hy2.server.tunnelMode, 'hysteria2');
      assert.equal(hy2.server.category, 'hysteria-tunnel');
      assert.equal(hy2.server.youtubeAdFreeRegion, true);
    }

    const rawBulk = [
      'vless://11111111-2222-3333-4444-555555555555@185.199.108.153:443?type=ws&path=/ws&sni=ug.example.com#Uganda-Edge',
      'trojan://strongpass@185.199.109.153:443?sni=ke.example.com#Kenya-Trojan',
    ].join('\n');
    const bulkB64 = Buffer.from(rawBulk, 'utf8').toString('base64');
    const bulkParsed = parseBulkTunnelInput(bulkB64);
    assert.equal(bulkParsed.servers.length, 2);
    assert.equal(bulkParsed.servers[0].countryCode, 'UG');
    assert.equal(bulkParsed.servers[0].tunnelMode, 'vless-ws-tls');
    assert.equal(bulkParsed.servers[1].countryCode, 'KE');
    assert.equal(bulkParsed.servers[1].tunnelMode, 'trojan-tls');

    const manualBuilt = buildManualV2RayServer({
      protocol: 'vless-ws-tls',
      host: '185.199.108.153',
      port: 443,
      secret: '11111111-2222-3333-4444-555555555555',
      path: '/ws',
      countryCode: 'UG',
      name: 'Kampala Relay',
    });
    assert.equal(manualBuilt.ok, true);
    if (manualBuilt.ok) {
      assert.equal(manualBuilt.server.countryCode, 'UG');
      assert.equal(manualBuilt.server.tunnelMode, 'vless-ws-tls');
      assert.equal(manualBuilt.server.provisioned, true);
    }

    assert.ok(SERVERS_DATA.length >= 18);
    assert.ok(SERVERS_DATA.every((s) => s.category === 'dns-shield' && s.isFullVpnGateway === false));
    assert.ok(SERVERS_DATA.filter((s) => s.iconKind === 'nabz').length >= 3);
    const distinctFlags = new Set(SERVERS_DATA.filter((s) => s.iconKind === 'flag').map((s) => s.countryCode));
    assert.ok(distinctFlags.size >= 10);

    const verifiedAdBlockIps = new Set([
      '94.140.14.14',
      '94.140.15.15',
      '94.140.14.15',
      '76.76.2.2',
      '76.76.10.2',
      '194.242.2.3',
    ]);
    const adBlockServers = SERVERS_DATA.filter((s) => s.adBlockEnabled);
    assert.ok(adBlockServers.length >= 5);
    assert.ok(adBlockServers.every((s) => verifiedAdBlockIps.has(s.ip)));

    assert.equal(REGIONAL_GATEWAY_SLOTS.length, 5);
    assert.ok(REGIONAL_GATEWAY_SLOTS.every((g) => g.isFullVpnGateway === true && g.provisioned === false));

    const xcprivacyPath = path.join(process.cwd(), 'public', 'PrivacyInfo.xcprivacy');
    const storeCompliancePath = path.join(process.cwd(), 'public', 'store-compliance.json');
    assert.equal(fs.existsSync(xcprivacyPath), true);
    assert.equal(fs.existsSync(storeCompliancePath), true);
    const xcprivacyXml = fs.readFileSync(xcprivacyPath, 'utf8');
    assert.equal(xcprivacyXml.includes('NSPrivacyAccessedAPICategoryUserDefaults'), true);
    assert.equal(xcprivacyXml.includes('NSPrivacyTracking'), true);
    const complianceJson = JSON.parse(fs.readFileSync(storeCompliancePath, 'utf8'));
    assert.equal(complianceJson.versionName, '10.0.22');
    assert.equal(complianceJson.versionCode, 190084);

    const welcomeKey22 = buildWelcomeVersionKey(190084, '10.0.22');
    assert.equal(shouldShowWelcomePopup('', welcomeKey22), true);
    assert.equal(shouldShowWelcomePopup(welcomeKey22, welcomeKey22), false);
    assert.equal(shouldShowWelcomePopup(welcomeKey22, buildWelcomeVersionKey(190085, '10.0.23')), true);

    const bundle22 = buildVerifiedConfigBundle('10.0.22', SERVERS_DATA, NETWORK_PAYLOADS_DATA, '2026-12-06T00:00:00.000Z');
    assert.equal(hasConfigBundleContentChanged(bundle22, SERVERS_DATA, NETWORK_PAYLOADS_DATA), false);
    const sampleManifest = {
      latestVersionCode: 190084,
      configVersion: '10.0.22',
      configBundle: bundle22,
    };
    const relKey = getUpdateReleaseKey(sampleManifest);
    assert.equal(
      shouldShowUpdateBanner({
        hasUpdateAvailable: true,
        mandatory: false,
        dismissedUpdateKey: relKey,
        manifest: sampleManifest,
      }),
      false
    );
    assert.equal(
      shouldShowUpdateBanner({
        hasUpdateAvailable: true,
        mandatory: true,
        dismissedUpdateKey: relKey,
        manifest: sampleManifest,
      }),
      true
    );
    assert.equal(
      shouldShowUpdateBanner({
        hasUpdateAvailable: true,
        mandatory: false,
        dismissedUpdateKey: relKey,
        manifest: { ...sampleManifest, latestVersionCode: 190085 },
      }),
      true
    );
  });
});

describe('HTTP Server Security, Auth, Gateways & Rate-Limit Loopback Integration', () => {
  let server: http.Server | null = null;
  let baseUrl = '';

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
  });

  it('enforces setup claim, 401 on invalid login, key rotation invalidation, SSRF block, and 429 rate limiting', async () => {
    const app = await createNabzApp({
      skipVite: true,
      apiRateLimitMax: 30,
      authRateLimitMax: 20,
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Unauthenticated /api/security/events rejected with 401
    const unauthEvents = await fetch(`${baseUrl}/api/security/events`);
    assert.equal(unauthEvents.status, 401);

    // 2. First-run admin setup
    const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'NabzTestOperator#2026' }),
    });
    assert.equal(setupRes.status, 201);
    const setupData = await setupRes.json();
    assert.ok(setupData.token);

    // 3. Re-running setup after claim rejected with 403
    const repeatSetup = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'AnotherPassword#2026' }),
    });
    assert.equal(repeatSetup.status, 403);

    // 4. Invalid credentials rejected with 401 and never logged in plaintext
    const secretWrongPw = 'WrongSecretCredential999';
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: secretWrongPw }),
    });
    assert.equal(badLogin.status, 401);

    // 5. Security events accessible with Bearer token and never contain secretWrongPw
    const eventsRes = await fetch(`${baseUrl}/api/security/events`, {
      headers: { Authorization: `Bearer ${setupData.token}` },
    });
    assert.equal(eventsRes.status, 200);
    const eventsText = await eventsRes.text();
    assert.equal(eventsText.includes(secretWrongPw), false);

    // 6. Key rotation revokes original token immediately
    const rotRes = await fetch(`${baseUrl}/api/auth/rotate-keys`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${setupData.token}` },
    });
    assert.equal(rotRes.status, 200);
    const rotData = await rotRes.json();
    assert.equal(rotData.keyVersion, 2);

    const staleTokenAttempt = await fetch(`${baseUrl}/api/security/events`, {
      headers: { Authorization: `Bearer ${setupData.token}` },
    });
    assert.equal(staleTokenAttempt.status, 401);

    const freshTokenAttempt = await fetch(`${baseUrl}/api/security/events`, {
      headers: { Authorization: `Bearer ${rotData.token}` },
    });
    assert.equal(freshTokenAttempt.status, 200);

    // 7. SSRF guard blocks metadata IP on /api/proxy
    const ssrfRes = await fetch(`${baseUrl}/api/proxy?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data/')}`);
    assert.equal(ssrfRes.status, 400);

    // 8. Regional gateways endpoint returns all 5 slots honestly
    const gwRes = await fetch(`${baseUrl}/api/gateways`);
    assert.equal(gwRes.status, 200);
    const gwData = await gwRes.json();
    assert.equal(gwData.gateways.length, 5);

    // 9. Dedicated unauthenticated update manifest endpoint returns v10.0.22 / 190084 with CORS header and valid configBundle
    const manifestRes = await fetch(`${baseUrl}/updates/manifest.json`);
    assert.equal(manifestRes.status, 200);
    assert.equal(manifestRes.headers.get('access-control-allow-origin'), '*');
    const manifest = await manifestRes.json();
    assert.equal(manifest.latestVersion, '10.0.22');
    assert.equal(manifest.latestVersionCode, 190084);
    assert.equal(manifest.apkUrl, '/updates/latest.apk');
    assert.equal(typeof manifest.mandatory, 'boolean');
    assert.ok(Array.isArray(manifest.releaseNotes) && manifest.releaseNotes.length >= 3);
    assert.equal(validateConfigBundle(manifest.configBundle).ok, true);

    const legacyManifestRes = await fetch(`${baseUrl}/api/updates/manifest`);
    assert.equal(legacyManifestRes.status, 200);

    // 10. Privacy TLS audit check
    const auditRes = await fetch(`${baseUrl}/api/privacy/audit?ip=1.1.1.2&host=security.cloudflare-dns.com&port=443`);
    assert.equal(auditRes.status, 200);
    const audit = await auditRes.json();
    assert.equal(typeof audit.serverVerified, 'boolean');
    assert.equal(typeof audit.tlsProtocol, 'string');
    assert.equal(typeof audit.cipherSuite, 'string');

    // 11. Custom tunnel probe rejects SSRF targets cleanly & unprovisioned gateways return 400
    const probeSsrf = await fetch(`${baseUrl}/api/nodes/probe-target`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: '169.254.169.254', port: 443, tunnelMode: 'vless-ws-tls' }),
    });
    assert.equal(probeSsrf.status, 400);

    const unprovGw = await fetch(`${baseUrl}/api/tunnel/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: 'gw-uganda-east-africa' }),
    });
    assert.equal(unprovGw.status, 400);
    const unprovJson = await unprovGw.json();
    assert.equal(unprovJson.classification, 'UNPROVISIONED_GATEWAY');

    // 12. OpenVPN relay directory responds with structured relay array
    const ovpnRes = await fetch(`${baseUrl}/api/relays/openvpn`);
    assert.equal(ovpnRes.status, 200);
    const ovpnJson = await ovpnRes.json();
    assert.ok(Array.isArray(ovpnJson.relays));

    // 12b. Live auto-select endpoint benchmarks concrete servers & preserves auto-select session flag
    const bestRes = await fetch(`${baseUrl}/api/nodes/best`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(bestRes.status, 200);
    const bestJson = await bestRes.json();
    assert.equal(bestJson.ok, true);
    assert.equal(typeof bestJson.bestNodeId, 'string');
    assert.ok(bestJson.bestNodeId && bestJson.bestNodeId !== 'auto-select');
    assert.ok(bestJson.probedCount >= 15);
    assert.equal('ip' in bestJson, false);

    const autoConnRes = await fetch(`${baseUrl}/api/tunnel/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: 'auto-select' }),
    });
    assert.equal(autoConnRes.status, 200);
    const autoConnJson = await autoConnRes.json();
    assert.equal(autoConnJson.session.autoSelectActive, true);
    assert.equal(autoConnJson.session.logicalNodeId, 'auto-select');
    assert.equal(typeof autoConnJson.session.nodeId, 'string');
    assert.notEqual(autoConnJson.session.nodeId, 'auto-select');
    assert.equal(autoConnJson.session.isFullVpnGateway, false);
    assert.equal(autoConnJson.session.nodeIp, 'Encrypted DNS Shield (Direct Device IP)');

    // 13. Rate limiter blocks burst with 429 + Retry-After
    let hit429 = false;
    for (let i = 0; i < 35; i++) {
      const r = await fetch(`${baseUrl}/api/nodes`);
      if (r.status === 429) {
        assert.ok(r.headers.get('retry-after'));
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
  });
});
