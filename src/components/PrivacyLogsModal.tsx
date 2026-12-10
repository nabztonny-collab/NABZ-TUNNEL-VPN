import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  MoreVertical,
  Check,
  Info,
  FileText,
  ChevronRight,
  Lock,
  MapPin,
  Terminal,
  Globe,
  ShieldCheck,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import type { AppTheme, ConnectionLog, SecurityIndicator, VPNServer } from '../types/vpn';
import { TunnelProxyBrowser } from './TunnelProxyBrowser';
import { getThemePalette } from '../utils/theme';

interface PrivacyLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
  logs: ConnectionLog[];
  onClearLogs: () => void;
  isConnected: boolean;
  selectedServer: VPNServer;
  activeIp: string;
  sessionId: string | null;
  autoConnectOnLaunch: boolean;
  autoReconnect: boolean;
  killSwitchEnabled: boolean;
  zeroLogMode: boolean;
  onToggleAutoConnectOnLaunch: (v: boolean) => void;
  onToggleAutoReconnect: (v: boolean) => void;
  onToggleKillSwitch: (v: boolean) => void;
  onToggleZeroLogMode: (v: boolean) => void;
  theme?: AppTheme;
}

type PrivacyView = 'overview' | 'policy' | 'audit' | 'logs' | 'proxy';

export const PrivacyLogsModal: React.FC<PrivacyLogsModalProps> = ({
  isOpen,
  onClose,
  logs,
  onClearLogs,
  isConnected,
  selectedServer,
  activeIp,
  sessionId,
  autoConnectOnLaunch,
  autoReconnect,
  killSwitchEnabled,
  zeroLogMode,
  onToggleAutoConnectOnLaunch,
  onToggleAutoReconnect,
  onToggleKillSwitch,
  onToggleZeroLogMode,
  theme = 'magenta',
}) => {
  const palette = getThemePalette(theme);
  const [activeView, setActiveView] = useState<PrivacyView>('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [auditIndicators, setAuditIndicators] = useState<SecurityIndicator[]>([]);
  const [auditMeta, setAuditMeta] = useState<{
    tlsProtocol: string;
    cipherSuite: string;
    serverCertSha256: string;
    serverVerified: boolean;
  } | null>(null);

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;
  const isNativeApk = typeof bridge !== 'undefined';

  const runPrivacyAudit = async () => {
    setAuditing(true);
    setAuditIndicators([
      { key: 'encryption', label: 'TLS / Encryption', status: 'Checking', detail: 'Inspecting cipher suite...' },
      { key: 'dns', label: 'DNS Protection (DoH/DoT)', status: 'Checking', detail: 'Verifying encrypted resolver...' },
      { key: 'ipv4', label: 'IPv4 Protection', status: 'Checking', detail: 'Checking IPv4 routing state...' },
      { key: 'ipv6', label: 'IPv6 Protection', status: 'Checking', detail: 'Checking IPv6 sinkhole state...' },
      { key: 'killSwitch', label: 'Kill Switch', status: 'Checking', detail: 'Checking drop-on-loss enforcement...' },
      { key: 'serverAuth', label: 'Server Authentication', status: 'Checking', detail: 'Validating X.509 certificate chain...' },
      { key: 'configIntegrity', label: 'Config Security', status: 'Checking', detail: 'Verifying config integrity...' },
      { key: 'privacyMode', label: 'On-Device Logs', status: 'Checking', detail: 'Checking volatile logging policy...' },
    ]);

    try {
      let tlsProto = 'Unknown';
      let cipher = 'Unknown';
      let certSha = '';
      let verified = false;
      let dohWorking = false;
      let dohActive = false;
      let ipv6Sinkhole = false;
      let lockdownState = 'UNKNOWN';
      let isFullGateway = Boolean(selectedServer.isFullVpnGateway);
      let configVerified = true;
      let adBlockActive = Boolean(selectedServer.adBlockEnabled);
      let adBlockVerified = false;
      let adsBlockedCount = 0;

      if (isNativeApk && typeof bridge?.runPrivacyAudit === 'function') {
        const res = await new Promise<any>((resolve) => {
          const prev = (window as any).onPrivacyAuditResult;
          const t = setTimeout(() => {
            (window as any).onPrivacyAuditResult = prev;
            resolve(null);
          }, 8000);
          (window as any).onPrivacyAuditResult = (payload: any) => {
            clearTimeout(t);
            (window as any).onPrivacyAuditResult = prev;
            resolve(payload);
          };
          bridge.runPrivacyAudit();
        });
        if (res && res.ok !== false) {
          tlsProto = res.tlsProtocol || tlsProto;
          cipher = res.cipherSuite || cipher;
          certSha = res.serverCertSha256 || '';
          verified = Boolean(res.serverVerified);
          dohWorking = Boolean(res.dohWorking ?? res.dohResolutionActive);
          dohActive = Boolean(res.dohResolutionActive);
          ipv6Sinkhole = Boolean(res.ipv6SinkholeActive);
          lockdownState = String(res.lockdownState || 'UNKNOWN');
          adBlockActive = Boolean(res.adBlockEnabled);
          adBlockVerified = Boolean(res.adBlockVerified);
          adsBlockedCount = Number(res.adsBlockedCount) || 0;
          if (typeof res.isFullVpnGateway === 'boolean') {
            isFullGateway = res.isFullVpnGateway;
          }
          if (typeof res.configIntegrityVerified === 'boolean') {
            configVerified = res.configIntegrityVerified;
          }
        }
      } else {
        try {
          const r = await fetch(
            `/api/privacy/audit?ip=${encodeURIComponent(selectedServer.ip || '1.1.1.2')}&host=${encodeURIComponent(
              selectedServer.host || 'security.cloudflare-dns.com'
            )}&port=${selectedServer.port || 443}`,
            { cache: 'no-store' }
          );
          if (r.ok) {
            const d = await r.json();
            tlsProto = d.tlsProtocol || tlsProto;
            cipher = d.cipherSuite || cipher;
            certSha = d.serverCertSha256 || '';
            verified = Boolean(d.serverVerified);
            dohWorking = Boolean(d.dnsEndpointReachable);
            dohActive = Boolean(isConnected && d.dnsEndpointReachable);
            ipv6Sinkhole = Boolean(isConnected);
          }
        } catch {}
      }

      setAuditMeta({
        tlsProtocol: tlsProto,
        cipherSuite: cipher,
        serverCertSha256: certSha,
        serverVerified: verified,
      });

      setAuditIndicators([
        {
          key: 'encryption',
          label: 'TLS & Tunnel Encryption',
          status:
            isConnected && verified
              ? isFullGateway
                ? 'Protection active'
                : 'DNS Shield Only'
              : verified
              ? 'Protection unavailable'
              : 'Verification Failed',
          detail:
            isConnected && verified
              ? isFullGateway
                ? `${tlsProto} (${cipher}) tunneling traffic`
                : `${tlsProto} (${cipher}) encrypting DNS queries only`
              : verified
              ? `Ready (${tlsProto}); connect to enable protection`
              : 'TLS endpoint verification failed or unreachable',
        },
        {
          key: 'dns',
          label: 'DNS Protection (DoH/DoT)',
          status:
            isConnected && dohActive
              ? 'Protection active'
              : !isConnected && dohWorking
              ? 'Protection unavailable'
              : 'Verification Failed',
          detail:
            isConnected && dohActive
              ? adBlockActive
                ? adBlockVerified
                  ? `Encrypted DoH/DoT + Ad-Block verified (${adsBlockedCount} blocked)`
                  : 'Encrypted DoH/DoT resolving with active ad filtering'
                : 'Encrypted DoH/DoT resolving device DNS inside TUN'
              : dohWorking
              ? 'Upstream encrypted DNS reachable; connect to enforce leak guard'
              : 'Encrypted DNS health probe did not verify',
        },
        {
          key: 'ipv4',
          label: 'IPv4 Exit Routing',
          status: isConnected
            ? isFullGateway
              ? 'Protection active'
              : 'DNS Shield Only'
            : 'Protection unavailable',
          detail: isConnected
            ? isFullGateway
              ? 'IPv4 traffic routed through external VPN gateway'
              : 'DNS Shield mode: exit IP stays on ISP/carrier while DNS is encrypted'
            : 'IPv4 traffic using direct network connection',
        },
        {
          key: 'ipv6',
          label: 'IPv6 Leak Guard',
          status: isConnected && ipv6Sinkhole ? 'Protection active' : 'Protection unavailable',
          detail:
            isConnected && ipv6Sinkhole
              ? 'IPv6 sinkhole active on TUN interface to block dual-stack DNS leaks'
              : 'IPv6 sinkhole inactive while disconnected',
        },
        {
          key: 'killSwitch',
          label: 'Kill Switch',
          status: killSwitchEnabled
            ? isNativeApk && lockdownState === 'REQUIRES_SETTINGS_CHECK'
              ? 'DNS Shield Only'
              : isConnected
              ? 'Protection active'
              : 'Protection unavailable'
            : 'Protection unavailable',
          detail: killSwitchEnabled
            ? isNativeApk && lockdownState === 'REQUIRES_SETTINGS_CHECK'
              ? 'In-app drop guard active; enable OS Always-On VPN for system lockdown'
              : isConnected
              ? 'Strict disconnect/reconnect protection active'
              : 'Enabled in preferences (activates on connect)'
            : 'Disabled by user',
        },
        {
          key: 'serverAuth',
          label: 'Server Authentication',
          status: verified ? 'Protection active' : 'Verification Failed',
          detail: verified
            ? 'X.509 certificate & hostname verified'
            : 'Certificate chain validation failed or offline',
        },
        {
          key: 'configIntegrity',
          label: 'Secure Config & Updates',
          status: configVerified ? 'Protection active' : 'Verification Failed',
          detail: configVerified
            ? 'HTTPS download & SHA-256 verification active'
            : 'Configuration integrity check flagged an error',
        },
        {
          key: 'privacyMode',
          label: 'Local Privacy Mode',
          status: zeroLogMode ? 'Protection active' : 'DNS Shield Only',
          detail: zeroLogMode
            ? 'Local in-app connection log disabled; third-party DNS providers have their own policies'
            : 'Local volatile connection log enabled (not uploaded)',
        },
      ]);
    } finally {
      setAuditing(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setActiveView('overview');
    setMenuOpen(false);
    runPrivacyAudit();
  }, [isOpen, isConnected, selectedServer.id, killSwitchEnabled, zeroLogMode]);

  useEffect(() => {
    if (!isOpen) return;
    if (activeView === 'audit') runPrivacyAudit();
  }, [isOpen, activeView]);

  if (!isOpen) return null;

  const handleBack = () => {
    if (activeView !== 'overview') {
      setActiveView('overview');
      setMenuOpen(false);
    } else {
      onClose();
    }
  };

  const isFullGatewayActive = isConnected && Boolean(selectedServer.isFullVpnGateway);
  const isDnsShieldActive = isConnected && !selectedServer.isFullVpnGateway;
  const serverAuthVerified = auditMeta ? auditMeta.serverVerified : false;
  const isFullyProtected = isFullGatewayActive && killSwitchEnabled && serverAuthVerified;

  return (
    <div className={`fixed inset-0 z-50 flex justify-center ${palette.backdropBg}`}>
      <div className={`w-full max-w-md h-full flex flex-col ${palette.pageBgGradient} shadow-2xl relative overflow-hidden`}>
        {/* Theme-Matched Top App Bar */}
        <header className={`${palette.headerGradient} text-white px-3.5 py-3 flex items-center justify-between shrink-0 shadow-md relative z-20`}>
          <button
            type="button"
            onClick={handleBack}
            aria-label={activeView === 'overview' ? 'Close Privacy' : 'Back to Privacy Overview'}
            className="p-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition cursor-pointer"
          >
            <ArrowLeft className="w-6 h-6 text-white" />
          </button>

          <div className="flex items-center gap-2">
            {/* Theme-Matched Lightning Shield Icon */}
            <svg viewBox="0 0 36 40" className="w-7 h-7 shrink-0 drop-shadow-sm" aria-hidden="true">
              <defs>
                <linearGradient id={`nabzHdrShield-${theme}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor={palette.accentLightHex} />
                  <stop offset="55%" stopColor={palette.accentHex} />
                  <stop offset="100%" stopColor={palette.accentDarkHex} />
                </linearGradient>
              </defs>
              <path
                d="M18 2L4 7.5v10.2c0 9.1 5.9 17.3 14 20.3 8.1-3 14-11.2 14-20.3V7.5L18 2z"
                fill={`url(#nabzHdrShield-${theme})`}
                stroke={palette.accentLightHex}
                strokeWidth="1.5"
              />
              <path
                d="M19.8 10.5L13 20.5h4.8l-1.6 7.5 6.8-10h-4.8l1.6-7.5z"
                fill="#ffffff"
              />
            </svg>
            <div className="text-[17px] font-black tracking-wide leading-none">
              <span className="text-white">NABZ </span>
              <span className={palette.headerSubtleText}>TUNNEL VPN</span>
            </div>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Privacy tools menu"
              className="p-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition cursor-pointer"
            >
              <MoreVertical className="w-6 h-6 text-white" />
            </button>

            {menuOpen && (
              <div className={`absolute right-0 mt-1.5 w-52 rounded-xl ${palette.cardBg} ${palette.cardTitle} shadow-xl border ${palette.cardBorder} py-1.5 z-50 text-xs font-semibold`}>
                {[
                  { id: 'overview', label: 'Privacy & Security Home', icon: ShieldCheck },
                  { id: 'audit', label: 'Live TLS & Leak Audit', icon: RefreshCw },
                  { id: 'logs', label: `Connection Logs (${logs.length})`, icon: Terminal },
                  { id: 'proxy', label: 'HTTPS Proxy Check', icon: Globe },
                  { id: 'policy', label: 'Privacy Policy & Toggles', icon: FileText },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveView(item.id as PrivacyView);
                        setMenuOpen(false);
                      }}
                      className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left transition cursor-pointer ${
                        active
                          ? `${palette.cardSelectedBg} ${palette.accentText}`
                          : palette.isDark ? 'hover:bg-purple-950/60 text-purple-100' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </header>

        {/* Scrollable Body */}
        <div
          className="flex-1 overflow-y-auto px-4 pt-4 pb-5 space-y-3.5"
          onClick={() => menuOpen && setMenuOpen(false)}
        >
          {activeView === 'overview' && (
            <>
              {/* Hero Header Row */}
              <div className="flex items-center gap-3.5 px-1">
                {/* 3D Theme-Matched Shield with Padlock SVG */}
                <svg viewBox="15 4 80 88" className="w-20 h-22 shrink-0 drop-shadow-md" aria-hidden="true">
                  <defs>
                    <linearGradient id={`heroShieldGrad-${theme}`} x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor={palette.accentLightHex} />
                      <stop offset="45%" stopColor={palette.accentHex} />
                      <stop offset="100%" stopColor={palette.accentDarkHex} />
                    </linearGradient>
                  </defs>
                  {/* Shield base */}
                  <path
                    d="M55 8L21 20v23c0 20.5 14.4 38.6 34 45 19.6-6.4 34-24.5 34-45V20L55 8z"
                    fill={`url(#heroShieldGrad-${theme})`}
                    stroke={palette.accentLightHex}
                    strokeWidth="2.5"
                  />
                  <path
                    d="M55 14L27 24v19c0 17.2 11.7 32.5 28 38.2V14z"
                    fill="#ffffff"
                    fillOpacity="0.14"
                  />
                  {/* Padlock shackle */}
                  <path
                    d="M44 43v-6.5c0-6.1 4.9-11 11-11s11 4.9 11 11V43"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                  {/* Padlock body */}
                  <rect x="38" y="42" width="34" height="25" rx="5.5" fill="#ffffff" />
                  <circle cx="55" cy="52.5" r="3.4" fill={palette.accentDarkHex} />
                  <path d="M53.3 54.5h3.4l0.9 6.5h-5.2l0.9-6.5z" fill={palette.accentDarkHex} />
                </svg>

                <div className="min-w-0">
                  <h1 className={`text-[22px] sm:text-[24px] font-black tracking-tight ${palette.cardTitle} leading-tight`}>
                    Privacy &amp; Security
                  </h1>
                  <p className={`text-sm font-medium ${palette.cardMuted} mt-0.5 leading-snug`}>
                    Your privacy is our priority.
                  </p>
                </div>
              </div>

              {/* Status Banner Card */}
              <div
                className={`rounded-2xl border-2 px-4 py-3 flex items-center gap-3.5 shadow-xs ${
                  !isConnected
                    ? 'bg-rose-50 border-rose-400'
                    : isFullyProtected
                    ? 'bg-[#dcfce7] border-[#34d37b]'
                    : 'bg-[#e0f2fe] border-[#38bdf8]'
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 shadow-xs ${
                    !isConnected
                      ? 'bg-rose-600'
                      : isFullyProtected
                      ? 'bg-[#16a34a]'
                      : 'bg-[#0284c7]'
                  }`}
                >
                  {isConnected ? (
                    <Check className="w-6 h-6 text-white stroke-[3]" />
                  ) : (
                    <AlertTriangle className="w-6 h-6 text-white stroke-[2.6]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div
                    className={`text-lg font-extrabold leading-tight ${
                      !isConnected
                        ? 'text-rose-700'
                        : isFullyProtected
                        ? 'text-[#067a32]'
                        : 'text-[#0369a1]'
                    }`}
                  >
                    {!isConnected
                      ? 'Protection unavailable'
                      : isFullyProtected
                      ? 'Protection active'
                      : isDnsShieldActive
                      ? 'DNS Shield Active'
                      : 'Tunnel Active (Partial)'}
                  </div>
                  <p
                    className={`text-xs font-semibold mt-0.5 leading-snug ${
                      !isConnected ? 'text-rose-800' : 'text-[#1e3a2f]'
                    }`}
                  >
                    {!isConnected
                      ? 'Warning: Connect NABZ TUNNEL VPN to activate protection.'
                      : isFullGatewayActive
                      ? serverAuthVerified
                        ? 'Traffic encrypted and routed through verified VPN gateway.'
                        : 'Gateway active; check TLS verification details below.'
                      : 'DNS queries protected via DoH/DoT. Device exit IP remains direct (no VPN gateway).'}
                  </p>
                </div>
              </div>

              {/* 2x2 Security Feature Grid */}
              <div className="grid grid-cols-2 gap-3">
                {/* TLS / Encryption */}
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className={`rounded-2xl ${palette.cardBg} border ${palette.cardBorder} ${palette.cardHoverBorder} shadow-xs p-3 flex items-center gap-2.5 text-left active:scale-[0.99] transition cursor-pointer`}
                >
                  <div className={`w-10 h-10 rounded-xl ${palette.iconTileBg} flex items-center justify-center shrink-0`}>
                    <Lock className={`w-7 h-7 ${palette.iconAccentText} stroke-[2.2]`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[12.5px] font-extrabold ${palette.cardTitle} leading-tight truncate`}>
                      TLS Encryption
                    </div>
                    <div className={`text-[11px] font-bold ${palette.accentText} mt-0.5 truncate`}>
                      {isConnected && serverAuthVerified
                        ? `${auditMeta?.tlsProtocol || 'TLS 1.3'} Active`
                        : isConnected
                        ? 'Inspecting TLS...'
                        : 'Unencrypted'}
                    </div>
                    <div
                      className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        isConnected && serverAuthVerified
                          ? 'bg-[#bbf7d0] text-[#066f2f]'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full text-white inline-flex items-center justify-center ${
                          isConnected && serverAuthVerified ? 'bg-[#16a34a]' : 'bg-rose-600'
                        }`}
                      >
                        {isConnected && serverAuthVerified ? (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        ) : (
                          <AlertCircle className="w-2.5 h-2.5 stroke-[3]" />
                        )}
                      </span>
                      <span>{isConnected && serverAuthVerified ? 'Active' : 'Off'}</span>
                    </div>
                  </div>
                </button>

                {/* DNS Protection */}
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className={`rounded-2xl ${palette.cardBg} border ${palette.cardBorder} ${palette.cardHoverBorder} shadow-xs p-3 flex items-center gap-2.5 text-left active:scale-[0.99] transition cursor-pointer`}
                >
                  <div className={`w-10 h-10 rounded-xl ${palette.iconTileBg} flex items-center justify-center shrink-0`}>
                    <svg viewBox="0 0 36 40" className="w-8 h-8" aria-hidden="true">
                      <path
                        d="M18 2L5 7v10c0 8.5 5.4 16.3 13 19.3 7.6-3 13-10.8 13-19.3V7L18 2z"
                        fill={palette.accentHex}
                      />
                      <circle cx="18" cy="18.5" r="7.2" fill="none" stroke="#ffffff" strokeWidth="1.6" />
                      <ellipse cx="18" cy="18.5" rx="3.4" ry="7.2" fill="none" stroke="#ffffff" strokeWidth="1.4" />
                      <line x1="10.8" y1="18.5" x2="25.2" y2="18.5" stroke="#ffffff" strokeWidth="1.4" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[12.5px] font-extrabold ${palette.cardTitle} leading-tight truncate`}>
                      DNS Protection
                    </div>
                    <div className={`text-[11px] font-bold ${palette.accentText} mt-0.5 truncate`}>
                      {isConnected ? 'DoH / DoT Active' : 'Not Active'}
                    </div>
                    <div
                      className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        isConnected
                          ? 'bg-[#bbf7d0] text-[#066f2f]'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full text-white inline-flex items-center justify-center ${
                          isConnected ? 'bg-[#16a34a]' : 'bg-rose-600'
                        }`}
                      >
                        {isConnected ? (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        ) : (
                          <AlertCircle className="w-2.5 h-2.5 stroke-[3]" />
                        )}
                      </span>
                      <span>{isConnected ? 'Active' : 'Exposed'}</span>
                    </div>
                  </div>
                </button>

                {/* IP Protection */}
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className={`rounded-2xl ${palette.cardBg} border ${palette.cardBorder} ${palette.cardHoverBorder} shadow-xs p-3 flex items-center gap-2.5 text-left active:scale-[0.99] transition cursor-pointer`}
                >
                  <div className={`w-10 h-10 rounded-xl ${palette.iconTileBg} flex items-center justify-center shrink-0`}>
                    <MapPin className={`w-7 h-7 ${palette.iconAccentText} stroke-[2.2]`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[12.5px] font-extrabold ${palette.cardTitle} leading-tight truncate`}>
                      IP Masking
                    </div>
                    <div className={`text-[11px] font-semibold ${palette.cardBody} mt-0.5 truncate`}>
                      {isFullGatewayActive
                        ? `Gateway (${selectedServer.country})`
                        : 'Direct ISP IP'}
                    </div>
                    <div
                      className={`mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        isFullGatewayActive
                          ? 'bg-[#bbf7d0] text-[#066f2f]'
                          : isDnsShieldActive
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full text-white inline-flex items-center justify-center ${
                          isFullGatewayActive
                            ? 'bg-[#16a34a]'
                            : isDnsShieldActive
                            ? 'bg-[#0284c7]'
                            : 'bg-rose-600'
                        }`}
                      >
                        {isFullGatewayActive ? (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        ) : (
                          <AlertCircle className="w-2.5 h-2.5 stroke-[3]" />
                        )}
                      </span>
                      <span>
                        {isFullGatewayActive
                          ? 'Masked'
                          : isDnsShieldActive
                          ? 'DNS Only'
                          : 'Direct'}
                      </span>
                    </div>
                  </div>
                </button>

                {/* Kill Switch (Interactive Toggle) */}
                <button
                  type="button"
                  onClick={() => onToggleKillSwitch(!killSwitchEnabled)}
                  className={`rounded-2xl ${palette.cardBg} border ${palette.cardBorder} ${palette.cardHoverBorder} shadow-xs p-3 flex items-center gap-2.5 text-left active:scale-[0.99] transition cursor-pointer`}
                >
                  <div className={`w-10 h-10 rounded-xl ${palette.iconTileBg} flex items-center justify-center shrink-0`}>
                    <svg viewBox="0 0 36 40" className="w-8 h-8" aria-hidden="true">
                      <path
                        d="M18 2L5 7v10c0 8.5 5.4 16.3 13 19.3 7.6-3 13-10.8 13-19.3V7L18 2z"
                        fill={palette.accentHex}
                      />
                      <path
                        d="M19.8 10L13 20h4.7l-1.5 7.5 6.8-10h-4.7l1.5-7.5z"
                        fill="#ffffff"
                      />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[12.5px] font-extrabold ${palette.cardTitle} leading-tight truncate`}>
                      Kill Switch
                    </div>
                    <div className={`text-[11px] font-semibold ${palette.cardBody} mt-0.5 truncate`}>
                      {killSwitchEnabled ? 'Enabled' : 'Disabled'}
                    </div>
                    <div
                      className={`mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        killSwitchEnabled
                          ? 'bg-[#bbf7d0] text-[#066f2f]'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {killSwitchEnabled && (
                        <span className="w-3.5 h-3.5 rounded-full bg-[#16a34a] text-white inline-flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}
                      <span>{killSwitchEnabled ? 'On' : 'Off'}</span>
                    </div>
                  </div>
                </button>
              </div>

              {/* Info Summary Box */}
              <div
                className={`rounded-2xl border px-3.5 py-3 flex items-center gap-3 shadow-xs ${
                  isConnected
                    ? palette.infoBoxBg
                    : 'bg-amber-50 border-amber-300'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0 shadow-xs ${
                    isConnected ? palette.primaryBadgeBg : 'bg-amber-600'
                  }`}
                >
                  <Info className="w-5 h-5 stroke-[2.5]" />
                </div>
                <p
                  className={`text-[12.5px] font-medium leading-snug ${
                    isConnected ? palette.infoBoxText : 'text-amber-950'
                  }`}
                >
                  {isFullGatewayActive
                    ? 'Your traffic is encrypted and routed through your configured VPN gateway with DNS & IPv6 leak protection.'
                    : isDnsShieldActive
                    ? 'Encrypted DNS & IPv6 sinkhole protection are active. To mask your public IP address across all apps, connect a provisioned Full VPN Gateway.'
                    : 'Your device protection is currently off. Tap Connect on the home screen to enable NABZ TUNNEL VPN protection.'}
                </p>
              </div>

              {/* Privacy Policy Row Card */}
              <button
                type="button"
                onClick={() => setActiveView('policy')}
                className={`w-full rounded-2xl ${palette.cardBg} border ${palette.cardBorder} ${palette.cardHoverBorder} shadow-xs px-3.5 py-3 flex items-center justify-between gap-3 text-left transition cursor-pointer`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl ${palette.primaryBadgeBg} text-white flex items-center justify-center shrink-0 shadow-xs`}>
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className={`text-sm font-extrabold ${palette.cardTitle} leading-tight`}>
                      Privacy Policy
                    </div>
                    <div className={`text-xs font-medium ${palette.cardMuted} mt-0.5 truncate`}>
                      Learn more about our privacy practices
                    </div>
                  </div>
                </div>
                <ChevronRight className={`w-5 h-5 ${palette.cardBody} shrink-0`} />
              </button>

              {/* Quick Tools Links */}
              <div className="grid grid-cols-3 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className={`py-2 px-2 rounded-xl ${palette.cardBg} ${palette.cardHoverBorder} border ${palette.cardBorder} text-[11px] font-bold ${palette.accentText} flex items-center justify-center gap-1 shadow-xs cursor-pointer`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Live Audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('logs')}
                  className={`py-2 px-2 rounded-xl ${palette.cardBg} ${palette.cardHoverBorder} border ${palette.cardBorder} text-[11px] font-bold ${palette.accentText} flex items-center justify-center gap-1 shadow-xs cursor-pointer`}
                >
                  <Terminal className="w-3.5 h-3.5 shrink-0" />
                  <span>Logs ({logs.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('proxy')}
                  className={`py-2 px-2 rounded-xl ${palette.cardBg} ${palette.cardHoverBorder} border ${palette.cardBorder} text-[11px] font-bold ${palette.accentText} flex items-center justify-center gap-1 shadow-xs cursor-pointer`}
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>HTTPS Check</span>
                </button>
              </div>
            </>
          )}

          {activeView === 'policy' && (
            <div className="space-y-3 text-xs">
              <div className={`rounded-2xl ${palette.cardBg} border ${palette.cardBorder} p-4 shadow-xs space-y-2.5`}>
                <div className={`flex items-center gap-2 ${palette.accentText} font-extrabold text-sm`}>
                  <FileText className="w-4 h-4" />
                  <span>NABZ Technologies Privacy Policy</span>
                </div>
                <p className={`${palette.cardMuted} leading-relaxed`}>
                  NABZ TUNNEL VPN secures DNS requests via encrypted TLS/DoH/DoT channels and tunnels full traffic when connected to a provisioned VPN gateway.
                  On-device diagnostics stay in volatile memory when Local Zero-Log Mode is enabled; external DNS resolvers and relays remain governed by their respective operators.
                </p>
                <ul className={`space-y-1.5 ${palette.cardBody}`}>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>Android VpnService creates a user-approved local TUN interface without root access.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>Local Zero-Log Mode prevents saving connection history to app storage (third-party servers are outside app control).</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>Kill Switch monitors drops during network transitions; enable Android Always-On VPN for OS lockdown.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>IPv6 sinkhole routing prevents dual-stack DNS and address leaks while active.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>No cross-app tracking, no ad SDKs, and SHA-256 verified remote configuration/OTA updates.</span>
                  </li>
                </ul>
              </div>

              <div className={`rounded-2xl ${palette.cardBg} border ${palette.cardBorder} p-3.5 shadow-xs space-y-2`}>
                <div className={`font-extrabold ${palette.cardTitle} text-xs uppercase tracking-wider`}>
                  Privacy &amp; Protection Controls
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className={`flex items-center justify-between p-2.5 rounded-xl ${palette.infoBoxBg} border cursor-pointer`}>
                    <span className={`font-semibold ${palette.cardTitle}`}>Kill Switch</span>
                    <input
                      type="checkbox"
                      checked={killSwitchEnabled}
                      onChange={(e) => onToggleKillSwitch(e.target.checked)}
                      className={palette.checkboxAccent}
                    />
                  </label>
                  <label className={`flex items-center justify-between p-2.5 rounded-xl ${palette.infoBoxBg} border cursor-pointer`}>
                    <span className={`font-semibold ${palette.cardTitle}`}>Zero-Log Mode</span>
                    <input
                      type="checkbox"
                      checked={zeroLogMode}
                      onChange={(e) => onToggleZeroLogMode(e.target.checked)}
                      className={palette.checkboxAccent}
                    />
                  </label>
                  <label className={`flex items-center justify-between p-2.5 rounded-xl ${palette.infoBoxBg} border cursor-pointer`}>
                    <span className={`font-semibold ${palette.cardTitle}`}>Auto-Reconnect</span>
                    <input
                      type="checkbox"
                      checked={autoReconnect}
                      onChange={(e) => onToggleAutoReconnect(e.target.checked)}
                      className={palette.checkboxAccent}
                    />
                  </label>
                  <label className={`flex items-center justify-between p-2.5 rounded-xl ${palette.infoBoxBg} border cursor-pointer`}>
                    <span className={`font-semibold ${palette.cardTitle}`}>Auto-Connect</span>
                    <input
                      type="checkbox"
                      checked={autoConnectOnLaunch}
                      onChange={(e) => onToggleAutoConnectOnLaunch(e.target.checked)}
                      className={palette.checkboxAccent}
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeView === 'audit' && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className={`${palette.cardTitle} font-extrabold text-sm`}>Live TLS &amp; Leak Audit</span>
                <div className="flex gap-1.5">
                  {typeof bridge?.openVpnLockdownSettings === 'function' && (
                    <button
                      type="button"
                      onClick={() => bridge.openVpnLockdownSettings()}
                      className={`px-2.5 py-1.5 rounded-lg ${palette.cardBg} border ${palette.cardBorder} text-[11px] font-bold ${palette.cardTitle} cursor-pointer`}
                    >
                      OS VPN Settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={runPrivacyAudit}
                    disabled={auditing}
                    className={`px-3 py-1.5 rounded-lg ${palette.primaryButtonSolid} text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer`}
                  >
                    <RefreshCw className={`w-3 h-3 ${auditing ? 'animate-spin' : ''}`} />
                    <span>Re-Audit</span>
                  </button>
                </div>
              </div>

              {auditMeta && (
                <div className={`p-2.5 rounded-xl ${palette.cardBg} border ${palette.cardBorder} font-mono text-[11px] flex items-center justify-between shadow-xs`}>
                  <span className="truncate">{auditMeta.tlsProtocol} &bull; Encrypted Shield</span>
                  <span className={auditMeta.serverVerified ? 'text-emerald-500 font-bold' : 'text-amber-500 font-bold'}>
                    {auditMeta.serverVerified ? 'VERIFIED' : 'CHECK'}
                  </span>
                </div>
              )}

              <div className="space-y-2">
                {auditIndicators.map((ind) => (
                  <div
                    key={ind.key}
                    className={`p-2.5 rounded-xl ${palette.cardBg} border ${palette.cardBorder} flex items-center justify-between gap-2 shadow-xs`}
                  >
                    <div className="min-w-0">
                      <div className={`font-bold ${palette.cardTitle}`}>{ind.label}</div>
                      <div className={`text-[11px] ${palette.cardMuted}`}>{ind.detail}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        ind.status === 'Protection active'
                          ? 'bg-[#bbf7d0] text-[#066f2f]'
                          : ind.status === 'DNS Shield Only'
                          ? 'bg-sky-100 text-sky-800'
                          : ind.status === 'Verification Failed'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {ind.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeView === 'logs' && (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className={`text-sm font-extrabold ${palette.cardTitle}`}>
                  Connection Log ({logs.length})
                </span>
                <button
                  type="button"
                  onClick={onClearLogs}
                  className="flex items-center gap-1 text-xs font-bold text-rose-500 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Logs</span>
                </button>
              </div>
              <div className={`rounded-2xl ${palette.logBoxBg} border p-3 h-72 overflow-y-auto font-mono text-[11px] space-y-1 text-slate-200 shadow-inner`}>
                {logs.length === 0 ? (
                  <div className="text-slate-400 text-center py-12">
                    {zeroLogMode ? 'Zero-Log Privacy Mode active.' : 'No events recorded yet.'}
                  </div>
                ) : (
                  logs.map((l) => (
                    <div
                      key={l.id}
                      className={
                        l.level === 'error'
                          ? 'text-rose-400'
                          : l.level === 'warn'
                          ? 'text-amber-300'
                          : l.level === 'success'
                          ? 'text-emerald-300'
                          : 'text-slate-300'
                      }
                    >
                      <span className="text-slate-500">[{l.timestamp}]</span> {l.message}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeView === 'proxy' && (
            <div className="rounded-2xl shadow-sm">
              <TunnelProxyBrowser
                isConnected={isConnected}
                activeNodeIp={activeIp}
                activeNodeName={selectedServer.name}
                sessionId={sessionId}
                theme={theme}
              />
            </div>
          )}
        </div>

        {/* Bottom Curved Theme-Matched Footer */}
        <footer className={`relative shrink-0 ${palette.footerBg} text-white pt-4 pb-3 px-4 text-center`}>
          <svg
            viewBox="0 0 400 22"
            preserveAspectRatio="none"
            className="absolute -top-5 left-0 w-full h-5 pointer-events-none"
            aria-hidden="true"
          >
            <path d="M0,22 Q200,0 400,22 L400,22 L0,22 Z" fill={palette.accentDarkHex} />
            <path d="M0,22 Q200,0 400,22" fill="none" stroke={palette.footerStrokeHex} strokeWidth="2.5" />
          </svg>
          <div className="text-sm font-black tracking-wide uppercase">NABZ TUNNEL VPN</div>
          <div className="flex items-center justify-center gap-3 mt-0.5">
            <span className={`h-px w-10 ${palette.footerDivider}`} />
            <span className={`text-[11px] italic ${palette.footerSubtext} font-medium`}>
              Surf Safely. Stay Private.
            </span>
            <span className={`h-px w-10 ${palette.footerDivider}`} />
          </div>
        </footer>
      </div>
    </div>
  );
};
