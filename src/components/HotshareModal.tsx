import React, { useEffect, useState } from 'react';
import { ArrowLeft, Copy, Check, AlertCircle, Lock, Apple, Monitor, Smartphone } from 'lucide-react';
import type { AppTheme, HotshareStatus } from '../types/vpn';
import { getThemePalette } from '../utils/theme';

interface HotshareModalProps {
  isOpen: boolean;
  onClose: () => void;
  isVpnConnected: boolean;
  isFullVpnGateway?: boolean;
  onOpenAppleSetup?: () => void;
  theme?: AppTheme;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDurationSec(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const HotshareModal: React.FC<HotshareModalProps> = ({
  isOpen,
  onClose,
  isVpnConnected,
  isFullVpnGateway = false,
  onOpenAppleSetup,
  theme = 'magenta',
}) => {
  const palette = getThemePalette(theme);
  const [httpPort, setHttpPort] = useState<string>('8080');
  const [socks5Port, setSocks5Port] = useState<string>('1080');
  const [authEnabled, setAuthEnabled] = useState<boolean>(false);
  const [username, setUsername] = useState<string>('nabz');
  const [password, setPassword] = useState<string>('nabzshare1');
  const [showProxyDetails, setShowProxyDetails] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [status, setStatus] = useState<HotshareStatus>({
    running: false,
    supported: false,
    gatewayIp: '192.168.43.1',
    httpPort: 8080,
    socks5Port: 1080,
    authEnabled: false,
    viaVpnDns: isVpnConnected,
    viaFullVpnTunnel: isVpnConnected && isFullVpnGateway,
    vpnConnected: isVpnConnected,
    stopOnVpnDrop: true,
    activeClients: 0,
    totalConnections: 0,
    bytesUp: 0,
    bytesDown: 0,
    uptimeSec: 0,
    clients: [],
  });

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;
  const hasNativeHotshare =
    typeof bridge?.startHotshare === 'function' && typeof bridge?.getHotshareStatus === 'function';

  const pollStatus = () => {
    if (!hasNativeHotshare) return;
    try {
      const raw = bridge.getHotshareStatus();
      if (raw) {
        const parsed = JSON.parse(raw) as HotshareStatus;
        setStatus(parsed);
        if (parsed.running) setShowProxyDetails(true);
      }
    } catch {}
  };

  useEffect(() => {
    if (!isOpen) return;
    pollStatus();
    if (!hasNativeHotshare) return;
    const iv = setInterval(pollStatus, 1500);
    return () => clearInterval(iv);
  }, [isOpen, hasNativeHotshare]);

  if (!isOpen) return null;

  const copyText = (val: string, key: string) => {
    navigator.clipboard?.writeText?.(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleOpenHotspotSettings = () => {
    setActionError(null);
    if (typeof bridge?.openHotspotSettings === 'function') {
      bridge.openHotspotSettings();
      return;
    }
    setShowProxyDetails(true);
    setActionError('Open Android Settings -> Network & internet -> Hotspot & tethering to enable Wi-Fi Hotspot or USB tethering.');
  };

  const handleToggleProxy = () => {
    setActionError(null);
    if (!hasNativeHotshare) {
      setShowProxyDetails(true);
      setActionError(
        'Real Hotspot Tether sockets (HTTP :8080 / SOCKS5 :1080) run inside the installed NABZ TUNNEL VPN Android APK, not inside a web browser tab.'
      );
      return;
    }
    try {
      if (status.running) {
        bridge.stopHotshare();
      } else {
        const resRaw = bridge.startHotshare(
          JSON.stringify({
            httpPort: Number(httpPort) || 8080,
            socks5Port: Number(socks5Port) || 1080,
            authEnabled,
            username,
            password,
            stopOnVpnDrop: true,
          })
        );
        if (resRaw) {
          const parsed = JSON.parse(resRaw);
          if (parsed && parsed.ok === false && parsed.error) {
            setActionError(String(parsed.error));
          } else {
            setShowProxyDetails(true);
          }
        }
      }
      setTimeout(pollStatus, 250);
    } catch (e: any) {
      setActionError(e?.message || 'Unable to toggle Hotspot Tether proxy.');
    }
  };

  const vpnActive = isVpnConnected || status.vpnConnected;
  const fullVpnProtected = Boolean(status.viaFullVpnTunnel || (vpnActive && isFullVpnGateway));

  const activeBannerText = status.running
    ? fullVpnProtected
      ? 'Protection active: Hotspot Routed via VPN Gateway'
      : vpnActive
      ? 'Proxy Active — DNS Shield Only (Direct Device IP)'
      : 'Proxy Active — Protection unavailable (VPN Off)'
    : 'Hotspot Tether Ready — Toggle to Share';

  const proxyDigitsClass = palette.isDark ? 'text-red-400 font-bold' : 'text-red-600 font-bold';

  return (
    <div className={`fixed inset-0 z-50 flex justify-center ${palette.backdropBg}`}>
      <div className={`w-full max-w-md h-full flex flex-col ${palette.pageBgGradient} shadow-2xl overflow-hidden`}>
        {/* Theme-Matched Top App Bar */}
        <header className={`${palette.headerGradient} text-white px-4 py-3.5 flex items-center gap-3 shadow-md shrink-0`}>
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="p-1.5 rounded-lg hover:bg-white/15 transition cursor-pointer"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
          <h2 className="text-lg font-bold tracking-tight">Hotspot Tether</h2>
        </header>

        {/* Main Content */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 w-full">
          {/* Status Banner */}
          <div className={`${palette.cardBg} rounded-lg border ${palette.cardBorder} shadow-xs p-3.5 text-center space-y-1`}>
            <p
              className={`text-sm font-extrabold ${
                status.running
                  ? fullVpnProtected
                    ? palette.isDark ? 'text-emerald-400' : 'text-[#16a34a]'
                    : vpnActive
                    ? palette.isDark ? 'text-sky-300' : 'text-sky-700'
                    : palette.isDark ? 'text-amber-300' : 'text-amber-600'
                  : palette.cardMuted
              }`}
            >
              {activeBannerText}
            </p>
            {status.running && (
              <>
                <p className={`text-[11px] font-mono ${palette.cardBody}`}>
                  <span className={proxyDigitsClass}>
                    {status.gatewayIp}:{status.httpPort}
                  </span>{' '}
                  &bull; Clients: {status.activeClients} &bull;{' '}
                  {formatDurationSec(status.uptimeSec)} &bull; ↑ {formatBytes(status.bytesUp)} / ↓{' '}
                  {formatBytes(status.bytesDown)}
                </p>
                {status.clients && status.clients.length > 0 && (
                  <p className={`text-[10px] font-mono ${palette.cardMuted} truncate`}>
                    Devices: {status.clients.join(', ')}
                  </p>
                )}
                {!fullVpnProtected && (
                  <p className={`text-[11px] ${palette.isDark ? 'text-amber-200' : 'text-amber-800'} font-medium pt-0.5`}>
                    {vpnActive
                      ? 'Connected endpoint is an Encrypted DNS Shield: DNS lookups are protected, while proxied traffic exits via your phone IP unless a Full VPN Gateway is connected.'
                      : 'Connect a provisioned Full VPN Gateway before relying on hotspot proxy privacy.'}
                  </p>
                )}
              </>
            )}
          </div>

          {/* Control Card */}
          <div className={`${palette.cardBg} rounded-lg border ${palette.cardBorder} shadow-xs p-2.5 flex items-center gap-3`}>
            <button
              type="button"
              onClick={handleOpenHotspotSettings}
              className={`flex-1 py-2.5 px-4 rounded ${palette.primaryButtonGradient} hover:opacity-95 active:scale-[0.99] text-white font-extrabold text-sm tracking-wide uppercase transition cursor-pointer shadow-xs`}
            >
              HOTSPOT SETTING
            </button>

            <div className={`h-9 w-px ${palette.isDark ? 'bg-purple-800' : 'bg-slate-200'}`} />

            <button
              type="button"
              role="switch"
              aria-checked={status.running}
              aria-label="Toggle Internet Sharing"
              onClick={handleToggleProxy}
              className={`relative w-14 h-7 rounded-full transition-colors duration-200 cursor-pointer shrink-0 focus:outline-none ${
                status.running ? 'bg-[#16a34a]' : palette.isDark ? 'bg-purple-900' : 'bg-slate-300'
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 w-6 h-6 rounded-full bg-white shadow-md transition-transform duration-200 ${
                  status.running ? 'translate-x-7' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {actionError && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex items-start gap-2 text-xs text-amber-900">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Step-by-Step Guide Card */}
          <div className={`${palette.cardBg} rounded-lg border ${palette.cardBorder} shadow-xs p-4 ${palette.cardBody} text-[15px] leading-relaxed space-y-2`}>
            <p className={`font-bold ${palette.cardTitle}`}>Guide:</p>
            <ol className="space-y-1 text-sm sm:text-[15px]">
              <li>1. Connect NABZ TUNNEL VPN on this host phone first.</li>
              <li>2. Tap HOTSPOT SETTING and turn on Wi-Fi Hotspot (or USB Tether), then toggle the switch above to green (ON).</li>
              <li>3. Connect your PC or other phone to the hotspot Wi-Fi.</li>
              <li>4. Open Wi-Fi / Network Proxy Settings on the PC or client device (required because standard Android blocks transparent hotspot tethering).</li>
              <li>
                5. Set Manual Proxy to:{' '}
                <button
                  type="button"
                  onClick={() => setShowProxyDetails((v) => !v)}
                  className="font-bold hover:underline cursor-pointer"
                >
                  <span className={`font-mono ${proxyDigitsClass}`}>
                    {status.gatewayIp}:{status.httpPort}
                  </span>{' '}
                  <span className={palette.accentText}>(Click Here)</span>
                </button>
              </li>
              <li>6. Save settings to browse through the active NABZ proxy.</li>
            </ol>

            <p className={`pt-2 text-xs font-medium ${palette.cardMuted}`}>
              Note: Full VPN IP masking for tethered devices requires an active Full VPN Gateway; DNS Shield mode protects DNS queries via DoH/DoT.
            </p>
          </div>

        {/* Manual Proxy & PC Configuration Card */}
        {showProxyDetails && (
          <div className={`${palette.cardBg} rounded-lg border ${palette.cardBorder} shadow-xs p-4 space-y-3 text-xs`}>
            <div className="flex items-center justify-between">
              <span className={`font-extrabold ${palette.cardTitle} text-sm`}>
                Manual Proxy Configuration
              </span>
              <span
                className={`font-mono font-bold ${
                  status.running ? 'text-emerald-600' : palette.cardMuted
                }`}
              >
                {status.running
                  ? `LIVE • ${formatDurationSec(status.uptimeSec)} • Clients: ${status.activeClients}`
                  : 'STANDBY'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className={`p-2.5 rounded-lg ${palette.infoBoxBg} border`}>
                <span className={`text-[10px] ${palette.cardMuted} block`}>Proxy Hostname (IP)</span>
                <div className="flex items-center justify-between gap-1 mt-0.5">
                  <span className={`font-mono ${proxyDigitsClass}`}>{status.gatewayIp}</span>
                  <button
                    type="button"
                    onClick={() => copyText(status.gatewayIp, 'ip')}
                    className="p-1 rounded hover:bg-black/10 cursor-pointer"
                  >
                    {copiedKey === 'ip' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className={`w-3.5 h-3.5 ${palette.cardMuted}`} />
                    )}
                  </button>
                </div>
              </div>

              <div className={`p-2.5 rounded-lg ${palette.infoBoxBg} border`}>
                <span className={`text-[10px] ${palette.cardMuted} block`}>Proxy Ports (HTTP / SOCKS5)</span>
                <div className="flex items-center justify-between gap-1 mt-0.5">
                  <span className={`font-mono ${proxyDigitsClass}`}>
                    {status.httpPort} / {status.socks5Port}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(String(status.httpPort), 'port')}
                    className="p-1 rounded hover:bg-black/10 cursor-pointer"
                  >
                    {copiedKey === 'port' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className={`w-3.5 h-3.5 ${palette.cardMuted}`} />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* PC & Mobile Setup Quick Reference */}
            <div className={`rounded-lg ${palette.infoBoxBg} border p-3 space-y-2 text-[11px] ${palette.cardBody}`}>
              <div className={`flex items-center gap-1.5 font-bold ${palette.cardTitle}`}>
                <Monitor className={`w-3.5 h-3.5 ${palette.iconAccentText}`} />
                <span>PC (Windows 10/11 &amp; macOS) Setup</span>
              </div>
              <p>
                <strong>Windows:</strong> Settings &rarr; Network &amp; internet &rarr; Proxy &rarr; Manual proxy setup &rarr; Address:{' '}
                <code className={`font-mono ${proxyDigitsClass}`}>{status.gatewayIp}</code>, Port:{' '}
                <code className={`font-mono ${proxyDigitsClass}`}>{status.httpPort}</code> &rarr; Save.
              </p>
              <p>
                <strong>macOS:</strong> System Settings &rarr; Wi-Fi &rarr; Details &rarr; Proxies &rarr; Enable Web Proxy (HTTP) &amp; Secure Web Proxy (HTTPS):{' '}
                <code className={`font-mono ${proxyDigitsClass}`}>{status.gatewayIp}:{status.httpPort}</code>.
              </p>
              <div className={`flex items-center gap-1.5 font-bold ${palette.cardTitle} pt-1`}>
                <Smartphone className={`w-3.5 h-3.5 ${palette.iconAccentText}`} />
                <span>Android Client Setup</span>
              </div>
              <p>
                Wi-Fi &rarr; Modify Network &rarr; Advanced &rarr; Proxy: <strong>Manual</strong> &rarr; Hostname{' '}
                <code className={`font-mono ${proxyDigitsClass}`}>{status.gatewayIp}</code>, Port{' '}
                <code className={`font-mono ${proxyDigitsClass}`}>{status.httpPort}</code>.
              </p>
            </div>

            {!status.running && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className={`text-[10px] ${palette.cardMuted} block mb-1`}>HTTP Port</label>
                  <input
                    type="number"
                    value={httpPort}
                    onChange={(e) => setHttpPort(e.target.value)}
                    className={`w-full px-2 py-1.5 rounded ${palette.isDark ? 'bg-[#12071b]' : 'bg-slate-50'} ${proxyDigitsClass} border ${palette.cardBorder} font-mono text-xs`}
                  />
                </div>
                <div>
                  <label className={`text-[10px] ${palette.cardMuted} block mb-1`}>SOCKS5 Port</label>
                  <input
                    type="number"
                    value={socks5Port}
                    onChange={(e) => setSocks5Port(e.target.value)}
                    className={`w-full px-2 py-1.5 rounded ${palette.isDark ? 'bg-[#12071b]' : 'bg-slate-50'} ${proxyDigitsClass} border ${palette.cardBorder} font-mono text-xs`}
                  />
                </div>
              </div>
            )}

            <label className="flex items-center justify-between cursor-pointer pt-1">
              <span className={`flex items-center gap-1.5 font-semibold ${palette.cardBody}`}>
                <Lock className={`w-3.5 h-3.5 ${palette.iconAccentText}`} />
                <span>Require Proxy Username &amp; Password</span>
              </span>
              <input
                type="checkbox"
                checked={authEnabled}
                disabled={status.running}
                onChange={(e) => setAuthEnabled(e.target.checked)}
                className={palette.checkboxAccent}
              />
            </label>

            {authEnabled && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={username}
                  disabled={status.running}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  className={`px-2 py-1.5 rounded ${palette.isDark ? 'bg-[#12071b] text-white' : 'bg-slate-50 text-slate-900'} border ${palette.cardBorder} font-mono text-xs`}
                />
                <input
                  type="text"
                  value={password}
                  disabled={status.running}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className={`px-2 py-1.5 rounded ${palette.isDark ? 'bg-[#12071b] text-white' : 'bg-slate-50 text-slate-900'} border ${palette.cardBorder} font-mono text-xs`}
                />
              </div>
            )}

            {onOpenAppleSetup && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAppleSetup();
                }}
                className={`w-full py-2.5 rounded-lg ${palette.primaryButtonGradient} hover:opacity-95 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-xs`}
              >
                <Apple className="w-4 h-4 fill-current" />
                <span>Apple iPhone / macOS Profile Setup</span>
              </button>
            )}
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
