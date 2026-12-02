# Security Summary

**Reviewed Files**: 26
**Issues Resolved**: 13

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Diagnostic Proxy Access Control | `src/utils/networkSecurity.ts`, `server.ts` | 53 | `/api/proxy` previously lacked strict validation against private, loopback, or cloud metadata targets and followed automatic redirects. | High | Fixed | `validatePublicHttpsUrl` enforces `https:` only on port 443, blocks private/loopback/link-local/CGNAT hostnames and DNS-resolved IP ranges, and uses `redirect: 'manual'`. |
| Unescaped Proxy Response Rendering | `server.ts`, `src/components/TunnelProxyBrowser.tsx` | 485 | `/api/proxy` needed safe rendering barriers for arbitrary upstream text/HTML responses. | High | Fixed | Returns structured JSON (`application/json`) with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`, rendered inside React `<pre>`. |
| Missing Operator Auth, Key Rotation & Credential Logging Controls | `src/utils/networkSecurity.ts`, `server.ts`, `src/components/PrivacyLogsModal.tsx` | 240 | Operator/security endpoints lacked authentication, revocable tokens, and audit sanitization. | High | Fixed | Added `AdminAuthManager` with `scrypt` password hashing (`N=16384, r=8, p=1`), `crypto.timingSafeEqual`, first-run password claim (`POST /api/auth/setup`), `401` rejection on bad credentials, HMAC-SHA256 Bearer tokens held in React memory only, `/api/auth/rotate-keys` revocation, and credential-redacted security audit logging. |
| Missing API & Login Rate Limiting | `src/utils/networkSecurity.ts`, `server.ts` | 42 | API and auth endpoints had no burst throttling against abusive requests or credential guessing. | High | Fixed | Added `SlidingWindowRateLimiter` on `/api/*` (`120 req/min`) and stricter throttles on `/api/auth/login` & `/api/auth/setup` (`20 req/min`), returning HTTP `429` with `Retry-After`. |
| Android Bridge & WebView Input Validation | `scripts/build_apk.py` | 635, 750 | `AndroidVpnBridge.connect` did not validate resolver IPs/ports/hosts before forwarding to `NabzVpnService`, and legacy WebView URL access flags / Safe Browsing needed explicit hardening. | High | Fixed | Disabled `allowFileAccess`, `allowContentAccess`, `allowFileAccessFromFileURLs`, `allowUniversalAccessFromFileURLs`, and geolocation; enabled WebView Safe Browsing (`Android O+`); added `validateAndNormalizeConnectConfig` rejecting private/loopback IPs, out-of-range ports, and unsafe hostnames before starting the service. |
| Least-Privilege Manifest & Cleartext Guard | `scripts/build_apk.py` | 355 | Manifest requested unused `WAKE_LOCK` permission and lacked explicit XML `network_security_config`. | Medium | Fixed | Removed unused `WAKE_LOCK` permission, kept `allowBackup="false"` and `usesCleartextTraffic="false"`, and added `res/xml/network_security_config.xml` (`cleartextTrafficPermitted="false"`). |
| Hardcoded 1500 MTU Blackhole & Handoff Stale Sockets | `scripts/build_apk.py`, `src/utils/networkSecurity.ts` | 1622, 2810 | Hardcoded `VPN_MTU = 1500` (`MSS = 1460`) risked fragmentation/stalls on LTE networks, and `onAvailable` left old sockets open across Wi-Fi/cellular switches while misreporting connectivity on captive networks. | High | Fixed | Implemented `resolveAdaptiveMtu()` (`1380` cellular / `1420` Wi-Fi / clamped `LinkProperties.getMtu()` `1280..1450`), dynamic TCP MSS (`activeMtu - 40`), Wi-Fi/cellular stale socket teardown in `onAvailable`/`onLost`, and 6-state connectivity classification (`NO_PHYSICAL_NETWORK`, `NO_INTERNET`, `RESTRICTED_OR_CAPTIVE`, `FULL_INTERNET`, `SERVER_UNAVAILABLE`, `AUTH_FAILED`). |
| Missing Hostname Verification & Failover in DoH/DoT | `scripts/build_apk.py` | 1920, 2080 | Encrypted DNS required strict TLS hostname verification, lower allocation pressure during header scans, and automatic resolver failover. | High | Fixed | Enabled `HTTPS` endpoint identification and `HostnameVerifier` checks on every DoH/DoT socket, replaced per-chunk `toByteArray()` calls inside `resolveViaDoh` with an O(N) byte state machine, and added automatic fallback to Cloudflare/Quad9 after 3 consecutive DNS failures. |
| Misleading Server vs DNS Classification & Carrier Payloads | `src/data/vpnData.ts`, `src/components/ServerModal.tsx`, `src/components/PayloadModal.tsx` | 215, 313 | Regional VPN gateways and encrypted DNS resolvers needed clear separation without fabricated server IPs/credentials or unverified carrier zero-rate claims. | Medium | Fixed | Separated verified DNS resolvers from `REGIONAL_GATEWAY_SLOTS` (`UG`, `KE`, `DE`, `NL`, `Backup`), loaded safely via `NABZ_GATEWAYS_JSON` (defaulting to unprovisioned), and documented legacy Airtel/MTN/SlowDNS carrier audit findings transparently. |
| Linux VPN Gateway Server Hardening Pack | `deploy/` | - | No server-side hardening baseline existed for deploying regional WireGuard gateways. | Medium | Fixed | Added `deploy/nftables.conf`, `deploy/99-nabz-sshd.conf`, `deploy/server-hardening.sh`, and `deploy/backup-encrypted.sh` covering firewall rules, SSH key-only + TOTP MFA, `fail2ban`, unattended security updates, and `age`-encrypted backups. |
| Unbounded Input & Resource Limits | `server.ts` | 21 | Speed test download chunk sizing accepted invalid values, and in-memory tunnel sessions had no cap or TTL cleanup. | Medium | Fixed | Clamped `/api/speedtest/chunk` to `1024..4194304` bytes, bounded `express.json` to `64kb`, and added a 500-session cap with 30-minute TTL pruning. |
| Apple Profile & Template Injection | `src/utils/appleProfileGenerator.ts` | 4 | `.mobileconfig` XML generation lacked XML escaping and prefilled placeholder credentials. | Medium | Fixed | Added `escapeXml` and hostname sanitization, switched `.mobileconfig` to `com.apple.dnsSettings.managed`, and replaced static template keys with explicit placeholders. |
| Express Runtime Dependency Advisory | `package.json`, `server.ts` | 21 | Express 4 pulled in vulnerable `body-parser` and `qs` dependencies. | High | Fixed | Upgraded to `express@5.3.0` and `@types/express@5.0.6`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Android Backup, Cleartext & Permissions | `scripts/build_apk.py` | `AndroidManifest.xml` enforces `allowBackup="false"`, `usesCleartextTraffic="false"`, `network_security_config.xml`, and omits unused `WAKE_LOCK`. |
| IPv6, DNS Leak & Android Lockdown Kill Switch | `scripts/build_apk.py`, `src/components/PrivacyLogsModal.tsx` | `NabzVpnService.kt` sinkholes `::/0`, intercepts UDP/TCP `:53` over DoH/DoT, holds TUN dropped during reconnects, and provides an OS VPN Lockdown shortcut (`android.net.vpn.SETTINGS`). |
| Automated Verification Suite | `tests/vpn.test.ts` | `npm test` (`tsx --test tests/vpn.test.ts`) executes 9 automated unit and loopback HTTP integration tests covering SSRF blocking, MTU/MSS math, failover selection, gateway validation, XML escaping, key rotation (`401`), and rate limiting (`429`). |
| Android 8.0+ (Chrome 61+) UI & Bridge Guard | `vite.config.ts`, `index.html` | CSS `@layer`, `:where()`, and `oklch`/`oklab` colors are lowered (`0` instances in `dist/assets/*.css`) alongside ES2017+ polyfills for Android 8.0+ WebViews. |

---

## PoC Verification

### 1. Operator Authentication, Key Rotation Revocation & Sanitized Event Logging
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Access Control & Revocable Session Management |
| Impact | High |
| Affected File | `src/utils/networkSecurity.ts:297-415`, `server.ts:239-330`, `tests/vpn.test.ts:138-200` |
| Test Scenario | Call `GET /api/security/events` unauthenticated, claim first-run password via `POST /api/auth/setup`, attempt wrong password login (`POST /api/auth/login`), rotate signing key via `POST /api/auth/rotate-keys`, and reuse the prior Bearer token. |

#### How It Was Fixed
`AdminAuthManager` hashes passwords using `crypto.scryptSync` with per-credential random 16-byte salts (`timingSafeEqual`), issues HMAC-SHA256 tokens embedding `kv` (key version), and increments `keyVersion` alongside a fresh random 32-byte signing key on `rotateSigningKey()`, immediately invalidating all previous tokens without storing credentials in audit events.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `GET /api/security/events` runs `requireAdminAuth` (`server.ts:288-294`) | Returns **HTTP 401** (`Missing Bearer authentication token`) |
| 2 | Wrong password `POST /api/auth/login` calls `verifyPasswordScrypt` (`src/utils/networkSecurity.ts:285-290`) | Returns **HTTP 401** and records `admin_login_failed` without the submitted password |
| 3 | `POST /api/auth/rotate-keys` invokes `rotateSigningKey()` (`src/utils/networkSecurity.ts:404-413`) | Increments `keyVersion` to `2` and issues new Bearer token |
| 4 | Re-submitting token v1 to `GET /api/security/events` checks `payload.kv !== this.keyVersion` | Returns **HTTP 401**; v2 token succeeds with **HTTP 200** (verified via `npm test` + live `curl`) |

#### Conclusion
**Fix Verified** - Automated loopback integration tests (`npm test`) and live `curl` checks confirmed `401` enforcement, key rotation revocation, and credential-free audit logs.

---

### 2. Diagnostic Proxy Private & Metadata Address Blocking
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted Outbound URL Fetching |
| Impact | High |
| Affected File | `src/utils/networkSecurity.ts:53-105`, `server.ts:518-525` |
| Test Scenario | `GET /api/proxy?url=http://169.254.169.254/latest/meta-data/` |

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `app.all('/api/proxy')` invokes `validatePublicHttpsUrl` (`server.ts:518`) | Rejects `http://` scheme and link-local IP `169.254.169.254` |
| 2 | Returns `{ ok: false, error }` before any `fetch` executes | Responds with **HTTP 400** (verified via `npm test` and live `curl`) |

#### Conclusion
**Fix Verified** - Private, loopback, CGNAT, and metadata targets are blocked at validation time.

---

### 3. API Burst Rate Limiting
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Request Throttling |
| Impact | High |
| Affected File | `src/utils/networkSecurity.ts:242-270`, `server.ts:46-57`, `tests/vpn.test.ts:212-222` |
| Test Scenario | Send 30 rapid requests to `GET /api/nodes` against an instance configured with `apiRateLimitMax: 25` |

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `/api` middleware calls `apiLimiter.check(clientIp)` (`server.ts:48`) | Requests 1–25 decrement `X-RateLimit-Remaining` |
| 2 | Request 26 exceeds window threshold (`src/utils/networkSecurity.ts:251-256`) | Middleware sets `Retry-After` and returns **HTTP 429** (verified in `npm test`) |

#### Conclusion
**Fix Verified** - Sliding-window rate limiting enforces HTTP `429` with `Retry-After`.

---

## v19.0.71 Feature Repair, Native Android Integration & Security Audit

**Build Artifacts**:
- Signed Android APK: `public/nabz-tunnel-vpn.apk` (`5,085,499` bytes, `versionName 19.0.71`, `versionCode 190074`, v2/v3 verified)
- Exported Signing Cert SHA-256 (`public/nabz-signing-cert.sha256`): `08c31af9781b59d830b75cedfe5ff6bf00446f35d489517043a93a181239e445`
- Android Studio Kotlin Source Archive: `public/nabz-vpn-android-source.zip`

### 1. Online Update System (`UpdateConfigModal.tsx`, `server.ts`, `MainActivity.kt`, `NabzUpdateFileProvider.kt`)
- **Resolved**: Eliminated `"Not available in native APK mode"` and replaced it with genuine HTTPS manifest polling (`GET /api/updates/manifest`), cross-language canonical SHA-256 verification (`computeConfigBundleDigest` + `validateRemoteConfigBundle`), atomic `SharedPreferences("nabz_config_store")` persistence with prior-config rollback preservation, live APK download progress telemetry (`onApkDownloadProgress`), SHA-256 + signing certificate matching (`getOwnSigningCertSha256` / `getArchiveSigningCertSha256`), Android O+ `canRequestPackageInstalls()` handling (`openUnknownSourcesSettings`), and read-only scoped installation via `NabzUpdateFileProvider` (`content://com.nabz.tunnel.fileprovider/nabz-update.apk`).

### 2. VPN-Aware Speed Test (`RealSpeedTestModal.tsx`, `MainActivity.kt`)
- **Upgraded**: Implemented single-run lock, `AbortController` + `AndroidVpn.cancelNativeSpeedTest()` cancellation, multi-sample RTT (`pingMs`, `minPingMs`), `jitterMs`, `packetLossPct`, adaptive streaming download/upload throughput (`downloadMbps`, `uploadMbps`), test duration/volume reporting, external HTTPS baseline latency comparison, and clear `Via VPN Route` vs `Normal Network` classification.

### 3. Native Android Hotshare Proxy (`NabzHotshareService.kt`, `HotshareModal.tsx`)
- **Implemented**: Foreground `NabzHotshareService` listening on configurable HTTP/HTTPS `CONNECT` (`:8080`) and RFC 1928/1929 SOCKS5 (`:1080`) ports, with LAN-only client ACL (`isAllowedLanClient`), private/loopback/metadata destination SSRF blocking (`isBlockedDestinationIp`), optional Basic/SOCKS5 authentication with constant-time comparison (`MessageDigest.isEqual`), active hotspot interface IP detection (`ap*`/`swlan*`/`wlan1`), live client session telemetry, auto-stop on VPN disconnect, and DoH resolution via `NabzVpnService.resolveDomainToIpv4ViaDoH` when VPN is active.
- **Unrooted Device Note**: On unrooted Android devices, Android enforces per-UID VpnService routing isolation; tethered hotspot clients route cleanly through the device's Hotshare HTTP/SOCKS5 proxy by entering the displayed IP and port in Wi-Fi proxy settings.

### 4. Verifiable Privacy & Security Dashboard (`PrivacyLogsModal.tsx`, `server.ts`, `NabzVpnService.kt`)
- **Implemented**: Live inspection across all 8 required indicators (`VPN Encryption`, `DNS Protection`, `IPv4 Protection`, `IPv6 Protection`, `Kill Switch`, `Server Authentication`, `Connection Security`, `Privacy Mode`) using exact status states (`Protected`, `Not Protected`, `Checking`, `Unsupported`, `Requires Permission`, `Verification Failed`), live TLS/X.509 handshake inspection (`/api/privacy/audit` + `NabzVpnService.inspectTlsAndCipher`), and a functional Zero-Log Privacy Mode toggle (`localStorage` + `AndroidVpn.setZeroLogMode`) that wipes existing session logs and suppresses further recording.

### Verification Summary
- **Automated Tests (`npm test`)**: **10/10 passed** (including SHA-256 config bundle tampering/private-IP rejection, `GET /api/updates/manifest`, `GET /api/privacy/audit`, auth/key rotation `401`, SSRF `400`, and `429` throttling).
- **Live Server Verification (`curl` / `node` against `127.0.0.1:3000`)**:
  - `GET /api/updates/manifest`: `200`, `latestVersion: "19.0.71"`, `latestVersionCode: 190074`, `apkSizeBytes: 5085499`, `onlineNodes: 9/9`.
  - `GET /api/privacy/audit?ip=1.1.1.2&host=security.cloudflare-dns.com&port=443`: `200`, live `TLSv1.3`, `TLS_AES_256_GCM_SHA384`, verified peer SHA-256 digest.
  - `HEAD /api/download/apk`: `200`, `5085499` bytes, `application/vnd.android.package-archive`.
- **Android Build (`python3 scripts/build_apk.py`)**: `kotlinc`, `d8`, `zipalign`, and `apksigner` succeeded cleanly with v2/v3 verification. Note: Physical hotspot tethering, Package Installer unknown-sources prompt, and OS Always-On VPN lockdown UI require on-device Android testing.

