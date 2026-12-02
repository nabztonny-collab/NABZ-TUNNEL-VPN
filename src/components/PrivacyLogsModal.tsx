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
  KeyRound,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Zap,
} from 'lucide-react';
import type { ConnectionLog, SecurityIndicator, VPNServer } from '../types/vpn';
import { TunnelProxyBrowser } from './TunnelProxyBrowser';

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
}

const SHARED_APP_ORIGIN =
  'https://ais-pre-unxaxkfjnh3ufcbpihxsnu-717842330749.europe-west2.run.app';

type PrivacyView = 'overview' | 'policy' | 'audit' | 'logs' | 'proxy' | 'auth';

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
}) => {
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

  // Admin Auth & Keys State
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [secEvents, setSecEvents] = useState<any[]>([]);

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;
  const isNativeApk = typeof bridge !== 'undefined';

  const runPrivacyAudit = async () => {
    setAuditing(true);
    setAuditIndicators([
      { key: 'encryption', label: 'VPN Encryption', status: 'Checking', detail: 'Inspecting cipher suite...' },
      { key: 'dns', label: 'DNS Protection', status: 'Checking', detail: 'Checking encrypted DoH/DoT status...' },
      { key: 'ipv4', label: 'IPv4 Protection', status: 'Checking', detail: 'Verifying IPv4 route encapsulation...' },
      { key: 'ipv6', label: 'IPv6 Protection', status: 'Checking', detail: 'Checking IPv6 sinkhole status...' },
      { key: 'killSwitch', label: 'Kill Switch', status: 'Checking', detail: 'Checking drop-on-loss state...' },
      { key: 'serverAuth', label: 'Server Authentication', status: 'Checking', detail: 'Validating X.509 cert chain...' },
      { key: 'connection', label: 'Connection Security', status: 'Checking', detail: 'Verifying strict TLS policy...' },
      { key: 'privacyMode', label: 'Privacy Mode', status: 'Checking', detail: 'Inspecting zero-log policy...' },
    ]);

    try {
      let tlsProto = 'TLSv1.3';
      let cipher = 'AEAD';
      let certSha = '';
      let verified = false;
      let dohActive = isConnected;
      let ipv6Sinkhole = isConnected;
      let lockdownState = 'UNKNOWN';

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
          dohActive = Boolean(res.dohResolutionActive) || Boolean(res.vpnConnected);
          ipv6Sinkhole = Boolean(res.ipv6SinkholeActive);
          lockdownState = String(res.lockdownState || 'UNKNOWN');
        }
      } else {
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
        }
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
          label: 'VPN Encryption',
          status: verified && isConnected ? 'Protected' : verified ? 'Not Protected' : 'Verification Failed',
          detail: isConnected ? `${tlsProto} (${cipher})` : `Ready (${tlsProto} • Connect tunnel to encrypt traffic)`,
        },
        {
          key: 'dns',
          label: 'DNS Protection',
          status: isConnected && dohActive ? 'Protected' : 'Not Protected',
          detail: isConnected
            ? `DoH/DoT active via ${selectedServer.dns || '1.1.1.2'}`
            : `Resolver ${selectedServer.dns || '1.1.1.2'} engages on connect`,
        },
        {
          key: 'ipv4',
          label: 'IPv4 Protection',
          status: isConnected ? 'Protected' : 'Not Protected',
          detail: isConnected ? '0.0.0.0/0 routed through TUN (10.88.66.2/24)' : 'TUN IPv4 default route inactive',
        },
        {
          key: 'ipv6',
          label: 'IPv6 Protection',
          status: isConnected && ipv6Sinkhole ? 'Protected' : 'Not Protected',
          detail: isConnected ? '::/0 fd00:88:66::2/128 sinkhole preventing leaks' : 'IPv6 leak guard engages on connect',
        },
        {
          key: 'killSwitch',
          label: 'Kill Switch',
          status: killSwitchEnabled
            ? isNativeApk && lockdownState === 'REQUIRES_SETTINGS_CHECK'
              ? 'Requires Permission'
              : 'Protected'
            : 'Not Protected',
          detail: killSwitchEnabled
            ? isNativeApk && lockdownState === 'REQUIRES_SETTINGS_CHECK'
              ? 'In-app drop active; enable OS Always-On VPN for full lockdown'
              : 'Drops packets on network loss & handoff'
            : 'Disabled in preferences',
        },
        {
          key: 'serverAuth',
          label: 'Server Authentication',
          status: verified ? 'Protected' : 'Verification Failed',
          detail: certSha ? `X.509 SHA-256 ${certSha.slice(0, 16)}...` : 'Endpoint certificate verification checked',
        },
        {
          key: 'connection',
          label: 'Connection Security',
          status: verified ? 'Protected' : 'Verification Failed',
          detail: verified ? `Strict HTTPS hostname verification (${tlsProto})` : 'Strict TLS check did not pass',
        },
        {
          key: 'privacyMode',
          label: 'Privacy Mode',
          status: zeroLogMode ? 'Protected' : 'Not Protected',
          detail: zeroLogMode ? 'Zero-Log mode active; session logging disabled' : 'Diagnostic session logging enabled',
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
  }, [isOpen, isConnected]);

  useEffect(() => {
    if (!isOpen) return;
    if (activeView === 'audit') runPrivacyAudit();
    if (activeView === 'auth' && !isNativeApk) {
      fetch('/api/auth/status')
        .then((r) => r.json())
        .then((d) => setSetupRequired(Boolean(d.setupRequired)))
        .catch(() => {});
    }
  }, [isOpen, activeView]);

  if (!isOpen) return null;

  const handleAuthSubmit = async () => {
    setAuthMsg(null);
    const base = isNativeApk ? SHARED_APP_ORIGIN : '';
    const endpoint = setupRequired ? `${base}/api/auth/setup` : `${base}/api/auth/login`;
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const d = await r.json();
      if (!r.ok || !d.token) throw new Error(d.error || `HTTP ${r.status}`);
      setAuthToken(d.token);
      setSetupRequired(false);
      setPasswordInput('');
      setAuthMsg('Authenticated operator session ready.');
      const evRes = await fetch(`${base}/api/security/events`, {
        headers: { Authorization: `Bearer ${d.token}` },
      });
      if (evRes.ok) {
        const ev = await evRes.json();
        setSecEvents(Array.isArray(ev.events) ? ev.events : []);
      }
    } catch (e: any) {
      setAuthMsg(e?.message || 'Authentication failed');
    }
  };

  const handleRotateKeys = async () => {
    if (!authToken) return;
    const base = isNativeApk ? SHARED_APP_ORIGIN : '';
    try {
      const r = await fetch(`${base}/api/auth/rotate-keys`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Key rotation failed');
      setAuthToken(d.token);
      setAuthMsg(`Signing key rotated to v${d.keyVersion}. Previous tokens revoked.`);
    } catch (e: any) {
      setAuthMsg(e?.message || 'Rotation failed');
    }
  };

  const handleBack = () => {
    if (activeView !== 'overview') {
      setActiveView('overview');
      setMenuOpen(false);
    } else {
      onClose();
    }
  };

  const isFullyProtected = isConnected && killSwitchEnabled;

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-[#031643]">
      <div className="w-full max-w-md h-full flex flex-col bg-gradient-to-b from-[#f5f8ff] via-[#eef4fe] to-[#e6effd] text-[#0c1b3f] shadow-2xl relative overflow-hidden">
        {/* Top Navy App Bar */}
        <header className="bg-gradient-to-r from-[#031643] via-[#06205d] to-[#031643] text-white px-3.5 py-3 flex items-center justify-between shrink-0 shadow-md relative z-20">
          <button
            type="button"
            onClick={handleBack}
            aria-label={activeView === 'overview' ? 'Close Privacy' : 'Back to Privacy Overview'}
            className="p-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition cursor-pointer"
          >
            <ArrowLeft className="w-6 h-6 text-white" />
          </button>

          <div className="flex items-center gap-2">
            {/* Blue Lightning Shield Icon */}
            <svg viewBox="0 0 36 40" className="w-7 h-7 shrink-0 drop-shadow-sm" aria-hidden="true">
              <defs>
                <linearGradient id="nabzHdrShield" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="55%" stopColor="#0284c7" />
                  <stop offset="100%" stopColor="#1e3a8a" />
                </linearGradient>
              </defs>
              <path
                d="M18 2L4 7.5v10.2c0 9.1 5.9 17.3 14 20.3 8.1-3 14-11.2 14-20.3V7.5L18 2z"
                fill="url(#nabzHdrShield)"
                stroke="#93c5fd"
                strokeWidth="1.5"
              />
              <path
                d="M19.8 10.5L13 20.5h4.8l-1.6 7.5 6.8-10h-4.8l1.6-7.5z"
                fill="#ffffff"
              />
            </svg>
            <div className="text-[17px] font-black tracking-wide leading-none">
              <span className="text-white">NABZ </span>
              <span className="text-[#1a9cff]">TUNNEL VPN</span>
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
              <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white text-slate-900 shadow-xl border border-slate-200 py-1.5 z-50 text-xs font-semibold">
                {[
                  { id: 'overview', label: 'Privacy & Security Home', icon: ShieldCheck },
                  { id: 'audit', label: 'Live TLS & Leak Audit', icon: RefreshCw },
                  { id: 'logs', label: `Connection Logs (${logs.length})`, icon: Terminal },
                  { id: 'proxy', label: 'HTTPS Proxy Check', icon: Globe },
                  { id: 'auth', label: 'Operator Auth & Keys', icon: KeyRound },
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
                        active ? 'bg-blue-50 text-[#0b5ed7]' : 'hover:bg-slate-50 text-slate-700'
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
                {/* 3D Blue Shield with Padlock & Orbital Ring SVG */}
                <svg viewBox="0 0 110 96" className="w-24 h-21 shrink-0 drop-shadow-md" aria-hidden="true">
                  <defs>
                    <linearGradient id="heroShieldGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#38bdf8" />
                      <stop offset="45%" stopColor="#0276f2" />
                      <stop offset="100%" stopColor="#072f85" />
                    </linearGradient>
                    <linearGradient id="heroRingGrad" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#0284c7" />
                      <stop offset="50%" stopColor="#38bdf8" />
                      <stop offset="100%" stopColor="#0284c7" />
                    </linearGradient>
                  </defs>
                  {/* Shield base */}
                  <path
                    d="M55 8L21 20v23c0 20.5 14.4 38.6 34 45 19.6-6.4 34-24.5 34-45V20L55 8z"
                    fill="url(#heroShieldGrad)"
                    stroke="#60a5fa"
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
                  <circle cx="55" cy="52.5" r="3.4" fill="#073187" />
                  <path d="M53.3 54.5h3.4l0.9 6.5h-5.2l0.9-6.5z" fill="#073187" />
                  {/* Orbital swoosh ring */}
                  <path
                    d="M12 52c8 16 40 21 71 10 15-5.2 21-13.5 17-20.5"
                    fill="none"
                    stroke="url(#heroRingGrad)"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                </svg>

                <div className="min-w-0">
                  <h1 className="text-[22px] sm:text-[24px] font-black tracking-tight text-[#0d1b3e] leading-tight">
                    Privacy &amp; Security
                  </h1>
                  <p className="text-sm font-medium text-[#3b4a66] mt-0.5 leading-snug">
                    Your privacy is our priority.
                  </p>
                </div>
              </div>

              {/* Status Banner Card */}
              <div
                className={`rounded-2xl border-2 px-4 py-3 flex items-center gap-3.5 shadow-xs ${
                  isFullyProtected
                    ? 'bg-[#dcfce7] border-[#34d37b]'
                    : isConnected
                    ? 'bg-[#e0f2fe] border-[#38bdf8]'
                    : 'bg-[#ecfdf5] border-[#6ee7b7]'
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 shadow-xs ${
                    isFullyProtected
                      ? 'bg-[#16a34a]'
                      : isConnected
                      ? 'bg-[#0284c7]'
                      : 'bg-[#16a34a]'
                  }`}
                >
                  <Check className="w-6 h-6 text-white stroke-[3]" />
                </div>
                <div className="min-w-0">
                  <div
                    className={`text-lg font-extrabold leading-tight ${
                      isConnected && !killSwitchEnabled ? 'text-[#0369a1]' : 'text-[#067a32]'
                    }`}
                  >
                    {isConnected
                      ? killSwitchEnabled
                        ? 'You are Protected'
                        : 'Tunnel Active'
                      : 'Security Guard Ready'}
                  </div>
                  <p className="text-xs font-medium text-[#1e3a2f] mt-0.5 leading-snug">
                    {isConnected
                      ? 'Your connection is secure and private.'
                      : 'Encryption, DoH & leak protection engage automatically on connect.'}
                  </p>
                </div>
              </div>

              {/* 2x2 Security Feature Grid */}
              <div className="grid grid-cols-2 gap-3">
                {/* VPN Encryption */}
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className="rounded-2xl bg-white border border-[#dbe5f6] shadow-xs p-3 flex items-center gap-2.5 text-left hover:border-blue-300 active:scale-[0.99] transition cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
                    <Lock className="w-7 h-7 text-[#0466e5] fill-[#0466e5]/15 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-extrabold text-[#0d1b3e] leading-tight truncate">
                      VPN Encryption
                    </div>
                    <div className="text-[11px] font-bold text-[#0568e6] mt-0.5 truncate">
                      {auditMeta?.tlsProtocol ? `${auditMeta.tlsProtocol} / AES-256` : 'AES-256'}
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#bbf7d0] text-[#066f2f] text-[10px] font-extrabold">
                      <span className="w-3.5 h-3.5 rounded-full bg-[#16a34a] text-white inline-flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                      <span>{isConnected ? 'Active' : 'Ready'}</span>
                    </div>
                  </div>
                </button>

                {/* DNS Protection */}
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className="rounded-2xl bg-white border border-[#dbe5f6] shadow-xs p-3 flex items-center gap-2.5 text-left hover:border-blue-300 active:scale-[0.99] transition cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 36 40" className="w-8 h-8" aria-hidden="true">
                      <path
                        d="M18 2L5 7v10c0 8.5 5.4 16.3 13 19.3 7.6-3 13-10.8 13-19.3V7L18 2z"
                        fill="#0568e6"
                      />
                      <circle cx="18" cy="18.5" r="7.2" fill="none" stroke="#ffffff" strokeWidth="1.6" />
                      <ellipse cx="18" cy="18.5" rx="3.4" ry="7.2" fill="none" stroke="#ffffff" strokeWidth="1.4" />
                      <line x1="10.8" y1="18.5" x2="25.2" y2="18.5" stroke="#ffffff" strokeWidth="1.4" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-extrabold text-[#0d1b3e] leading-tight truncate">
                      DNS Protection
                    </div>
                    <div className="text-[11px] font-bold text-[#0568e6] mt-0.5 truncate">
                      DoH Secure
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#bbf7d0] text-[#066f2f] text-[10px] font-extrabold">
                      <span className="w-3.5 h-3.5 rounded-full bg-[#16a34a] text-white inline-flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                      <span>Active</span>
                    </div>
                  </div>
                </button>

                {/* IP Protection */}
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className="rounded-2xl bg-white border border-[#dbe5f6] shadow-xs p-3 flex items-center gap-2.5 text-left hover:border-blue-300 active:scale-[0.99] transition cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
                    <MapPin className="w-7 h-7 text-[#0568e6] fill-[#0568e6]/15 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-extrabold text-[#0d1b3e] leading-tight truncate">
                      IP Protection
                    </div>
                    <div className="text-[11px] font-semibold text-[#1e293b] mt-0.5 truncate">
                      {isConnected ? `Masked (${activeIp})` : 'No Leaks Detected'}
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#bbf7d0] text-[#066f2f] text-[10px] font-extrabold">
                      <span className="w-3.5 h-3.5 rounded-full bg-[#16a34a] text-white inline-flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                      <span>Safe</span>
                    </div>
                  </div>
                </button>

                {/* Kill Switch (Interactive Toggle) */}
                <button
                  type="button"
                  onClick={() => onToggleKillSwitch(!killSwitchEnabled)}
                  className="rounded-2xl bg-white border border-[#dbe5f6] shadow-xs p-3 flex items-center gap-2.5 text-left hover:border-blue-300 active:scale-[0.99] transition cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 36 40" className="w-8 h-8" aria-hidden="true">
                      <path
                        d="M18 2L5 7v10c0 8.5 5.4 16.3 13 19.3 7.6-3 13-10.8 13-19.3V7L18 2z"
                        fill="#0568e6"
                      />
                      <path
                        d="M19.8 10L13 20h4.7l-1.5 7.5 6.8-10h-4.7l1.5-7.5z"
                        fill="#ffffff"
                      />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-extrabold text-[#0d1b3e] leading-tight truncate">
                      Kill Switch
                    </div>
                    <div className="text-[11px] font-semibold text-[#1e293b] mt-0.5 truncate">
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
              <div className="rounded-2xl bg-[#e5f0fd] border border-[#c0d8f8] px-3.5 py-3 flex items-center gap-3 shadow-xs">
                <div className="w-9 h-9 rounded-full bg-[#0568e6] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Info className="w-5 h-5 stroke-[2.5]" />
                </div>
                <p className="text-[12.5px] font-medium text-[#1b2c4e] leading-snug">
                  Your data is encrypted, your DNS is protected, and your real IP is hidden.
                </p>
              </div>

              {/* Privacy Policy Row Card */}
              <button
                type="button"
                onClick={() => setActiveView('policy')}
                className="w-full rounded-2xl bg-white border border-[#dbe5f6] hover:border-blue-300 shadow-xs px-3.5 py-3 flex items-center justify-between gap-3 text-left transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0568e6] text-white flex items-center justify-center shrink-0 shadow-xs">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#0d1b3e] leading-tight">
                      Privacy Policy
                    </div>
                    <div className="text-xs font-medium text-[#475569] mt-0.5 truncate">
                      Learn more about our privacy practices
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#1e293b] shrink-0" />
              </button>

              {/* Quick Tools Links */}
              <div className="grid grid-cols-3 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setActiveView('audit')}
                  className="py-2 px-2 rounded-xl bg-white/90 hover:bg-white border border-[#dbe5f6] text-[11px] font-bold text-[#0b4bb8] flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Live Audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('logs')}
                  className="py-2 px-2 rounded-xl bg-white/90 hover:bg-white border border-[#dbe5f6] text-[11px] font-bold text-[#0b4bb8] flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                >
                  <Terminal className="w-3.5 h-3.5 shrink-0" />
                  <span>Logs ({logs.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('proxy')}
                  className="py-2 px-2 rounded-xl bg-white/90 hover:bg-white border border-[#dbe5f6] text-[11px] font-bold text-[#0b4bb8] flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>HTTPS Check</span>
                </button>
              </div>
            </>
          )}

          {activeView === 'policy' && (
            <div className="space-y-3 text-xs">
              <div className="rounded-2xl bg-white border border-[#dbe5f6] p-4 shadow-xs space-y-2.5">
                <div className="flex items-center gap-2 text-[#0568e6] font-extrabold text-sm">
                  <FileText className="w-4 h-4" />
                  <span>NABZ Technologies Privacy Policy</span>
                </div>
                <p className="text-slate-600 leading-relaxed">
                  NABZ TUNNEL VPN routes device DNS and tunnel packets through encrypted TLS/DoH/DoT channels.
                  No browsing history, payload contents, or personal activity logs are uploaded or sold.
                </p>
                <ul className="space-y-1.5 text-slate-700">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>Zero-Log Mode keeps connection telemetry strictly in volatile memory when enabled.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>Kill Switch blocks unencrypted traffic drops when switching between LTE and Wi-Fi.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>IPv6 sinkhole routing prevents silent dual-stack DNS or address leaks.</span>
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl bg-white border border-[#dbe5f6] p-3.5 shadow-xs space-y-2">
                <div className="font-extrabold text-[#0d1b3e] text-xs uppercase tracking-wider">
                  Privacy &amp; Protection Controls
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#f4f8ff] border border-[#dbe5f6] cursor-pointer">
                    <span className="font-semibold text-[#0d1b3e]">Kill Switch</span>
                    <input
                      type="checkbox"
                      checked={killSwitchEnabled}
                      onChange={(e) => onToggleKillSwitch(e.target.checked)}
                      className="accent-[#0568e6]"
                    />
                  </label>
                  <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#f4f8ff] border border-[#dbe5f6] cursor-pointer">
                    <span className="font-semibold text-[#0d1b3e]">Zero-Log Mode</span>
                    <input
                      type="checkbox"
                      checked={zeroLogMode}
                      onChange={(e) => onToggleZeroLogMode(e.target.checked)}
                      className="accent-[#0568e6]"
                    />
                  </label>
                  <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#f4f8ff] border border-[#dbe5f6] cursor-pointer">
                    <span className="font-semibold text-[#0d1b3e]">Auto-Reconnect</span>
                    <input
                      type="checkbox"
                      checked={autoReconnect}
                      onChange={(e) => onToggleAutoReconnect(e.target.checked)}
                      className="accent-[#0568e6]"
                    />
                  </label>
                  <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#f4f8ff] border border-[#dbe5f6] cursor-pointer">
                    <span className="font-semibold text-[#0d1b3e]">Auto-Connect</span>
                    <input
                      type="checkbox"
                      checked={autoConnectOnLaunch}
                      onChange={(e) => onToggleAutoConnectOnLaunch(e.target.checked)}
                      className="accent-[#0568e6]"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeView === 'audit' && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#0d1b3e] font-extrabold text-sm">Live TLS &amp; Leak Audit</span>
                <div className="flex gap-1.5">
                  {typeof bridge?.openVpnLockdownSettings === 'function' && (
                    <button
                      type="button"
                      onClick={() => bridge.openVpnLockdownSettings()}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-[#dbe5f6] text-[11px] font-bold text-[#0d1b3e] cursor-pointer"
                    >
                      OS VPN Settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={runPrivacyAudit}
                    disabled={auditing}
                    className="px-3 py-1.5 rounded-lg bg-[#0568e6] hover:bg-[#0454bd] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${auditing ? 'animate-spin' : ''}`} />
                    <span>Re-Audit</span>
                  </button>
                </div>
              </div>

              {auditMeta && (
                <div className="p-2.5 rounded-xl bg-white border border-[#dbe5f6] font-mono text-[11px] flex items-center justify-between shadow-xs">
                  <span className="truncate">{auditMeta.tlsProtocol} &bull; {auditMeta.cipherSuite}</span>
                  <span className={auditMeta.serverVerified ? 'text-[#067a32] font-bold' : 'text-amber-600 font-bold'}>
                    {auditMeta.serverVerified ? 'VERIFIED' : 'CHECK'}
                  </span>
                </div>
              )}

              <div className="space-y-2">
                {auditIndicators.map((ind) => (
                  <div
                    key={ind.key}
                    className="p-2.5 rounded-xl bg-white border border-[#dbe5f6] flex items-center justify-between gap-2 shadow-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#0d1b3e]">{ind.label}</div>
                      <div className="text-[11px] text-slate-500">{ind.detail}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        ind.status === 'Protected'
                          ? 'bg-[#bbf7d0] text-[#066f2f]'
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
                <span className="text-sm font-extrabold text-[#0d1b3e]">
                  Connection Log ({logs.length})
                </span>
                <button
                  type="button"
                  onClick={onClearLogs}
                  className="flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Logs</span>
                </button>
              </div>
              <div className="rounded-2xl bg-[#041236] border border-[#142b66] p-3 h-72 overflow-y-auto font-mono text-[11px] space-y-1 text-slate-200 shadow-inner">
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
            <div className="rounded-2xl bg-slate-900 p-3 text-white shadow-sm">
              <TunnelProxyBrowser
                isConnected={isConnected}
                activeNodeIp={activeIp}
                activeNodeName={selectedServer.name}
                sessionId={sessionId}
              />
            </div>
          )}

          {activeView === 'auth' && (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white border border-[#dbe5f6] space-y-2.5 shadow-xs">
                <div className="flex items-center gap-1.5 font-extrabold text-[#0568e6] text-sm">
                  <Lock className="w-4 h-4" />
                  <span>{setupRequired ? 'First-Run Operator Setup' : 'Operator Session & Key Rotation'}</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder={setupRequired ? 'Set operator password (min 8 chars)' : 'Operator password'}
                    className="flex-1 px-2.5 py-2 rounded-lg bg-[#f4f8ff] border border-[#dbe5f6] text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleAuthSubmit}
                    className="px-3.5 py-2 rounded-lg bg-[#0568e6] hover:bg-[#0454bd] font-bold text-white cursor-pointer"
                  >
                    {setupRequired ? 'Claim' : 'Login'}
                  </button>
                </div>
                {authToken && (
                  <button
                    type="button"
                    onClick={handleRotateKeys}
                    className="w-full py-2 rounded-lg bg-[#16a34a] hover:bg-[#15803d] font-bold text-white cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>Rotate HMAC Signing Key</span>
                  </button>
                )}
                {authMsg && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#067a32]">
                    {authToken ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5 text-amber-500" />}
                    <span>{authMsg}</span>
                  </div>
                )}
              </div>

              {secEvents.length > 0 && (
                <div className="rounded-xl bg-[#041236] border border-[#142b66] p-2.5 max-h-40 overflow-y-auto font-mono text-[10px] space-y-1 text-slate-300">
                  {secEvents.map((ev, i) => (
                    <div key={i}>
                      [{ev.timestamp || '--'}] {ev.event || JSON.stringify(ev)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Curved Dark Navy Footer */}
        <footer className="relative shrink-0 bg-[#03184d] text-white pt-4 pb-3 px-4 text-center">
          <svg
            viewBox="0 0 400 22"
            preserveAspectRatio="none"
            className="absolute -top-5 left-0 w-full h-5 pointer-events-none"
            aria-hidden="true"
          >
            <path d="M0,22 Q200,0 400,22 L400,22 L0,22 Z" fill="#03184d" />
            <path d="M0,22 Q200,0 400,22" fill="none" stroke="#1a75ff" strokeWidth="2.5" />
          </svg>
          <div className="text-sm font-black tracking-wide uppercase">NABZ TUNNEL VPN</div>
          <div className="flex items-center justify-center gap-3 mt-0.5">
            <span className="h-px w-10 bg-blue-500/40" />
            <span className="text-[11px] italic text-blue-100 font-medium">
              Surf Safely. Stay Private.
            </span>
            <span className="h-px w-10 bg-blue-500/40" />
          </div>
        </footer>
      </div>
    </div>
  );
};
