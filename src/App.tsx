/**
 * NABZ TUNNEL VPN — Official Cross-Platform Android & Web Client
 * Developed by Nabz Technologies
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, Globe, Lock, Download, X, ShieldCheck } from 'lucide-react';
import type {
  AppTheme,
  ConfigBundlePayload,
  ConnectionLog,
  ConnectionState,
  ConnectivityClassification,
  NetworkPayload,
  UpdateManifest,
  VPNServer,
} from './types/vpn';
import {
  NETWORK_PAYLOADS_DATA,
  REGIONAL_GATEWAY_SLOTS,
  SERVERS_DATA,
} from './data/vpnData';
import { validateConfigBundleBrowser, hasConfigBundleContentChanged } from './utils/configValidation';
import {
  APPLIED_BUNDLE_SHA_STORAGE_KEY,
  DISMISSED_UPDATE_KEY_STORAGE_KEY,
  WELCOME_ACK_STORAGE_KEY,
  buildWelcomeVersionKey,
  getUpdateReleaseKey,
  shouldShowUpdateBanner,
  shouldShowWelcomePopup,
} from './utils/updateState';
import { soundManager } from './utils/soundEffects';
import { HeaderBar } from './components/HeaderBar';
import { NabzLogo } from './components/NabzLogo';
import { OperatorIcon } from './components/OperatorIcon';
import { ConnectButton } from './components/ConnectButton';
import { SpeedMeter } from './components/SpeedMeter';
import { BottomNavBar } from './components/BottomNavBar';
import { ServerModal } from './components/ServerModal';
import { PayloadModal } from './components/PayloadModal';
import { RealSpeedTestModal } from './components/RealSpeedTestModal';
import { HotshareModal } from './components/HotshareModal';
import { PrivacyLogsModal } from './components/PrivacyLogsModal';
import { UpdateConfigModal, compareVersions } from './components/UpdateConfigModal';
import { AppleSetupModal } from './components/AppleSetupModal';
import { WelcomePopupModal } from './components/WelcomePopupModal';

import { DEFAULT_UPDATE_ORIGIN, getEffectiveUpdateOrigin, isNativeAndroidRuntime, joinUpdateUrl } from './utils/updateOrigin';

const BUNDLED_CONFIG_VERSION = '10.0.22';
const BUNDLED_VERSION_CODE = 190084;
const MAX_AUTO_RECONNECT_ATTEMPTS = 6;
const RECONNECT_BACKOFF_MS = [1200, 2000, 3000, 4000, 5000, 6000];
const VPN_DISCLOSURE_STORAGE_KEY = 'nabz_vpn_disclosure_v1';

function readWelcomeVersionKey(): string {
  try {
    const raw = (window as any).AndroidVpn?.getInstalledAppVersion?.();
    if (raw) {
      const parsed = JSON.parse(raw);
      return buildWelcomeVersionKey(
        parsed.versionCode || BUNDLED_VERSION_CODE,
        parsed.versionName || BUNDLED_CONFIG_VERSION
      );
    }
  } catch {}
  return buildWelcomeVersionKey(BUNDLED_VERSION_CODE, BUNDLED_CONFIG_VERSION);
}

function readDismissedWelcomeKey(expectedKey: string): string {
  try {
    const localVal = localStorage.getItem(WELCOME_ACK_STORAGE_KEY) || '';
    if (localVal === expectedKey) return localVal;
  } catch {}
  try {
    const nativeVal = String((window as any).AndroidVpn?.getDismissedWelcomeKey?.() || '').trim();
    if (nativeVal) return nativeVal;
  } catch {}
  return '';
}

function readDismissedUpdateKey(): string {
  try {
    return localStorage.getItem(DISMISSED_UPDATE_KEY_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function readAppliedBundleSha256(): string {
  try {
    return (localStorage.getItem(APPLIED_BUNDLE_SHA_STORAGE_KEY) || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

interface ActiveSessionData {
  sessionId: string;
  virtualIp: string;
  nodeIp: string;
  nodeName?: string;
  nodeCity: string;
  nodeCountry: string;
  cipher: string;
  mtu: number;
  latencyMs?: number;
}

function resolveInitialTheme(): AppTheme {
  try {
    const nativeMode = (window as any).AndroidVpn?.getTheme?.();
    const stored = nativeMode || localStorage.getItem('nabz_theme_mode');
    if (nativeMode === 'D' || nativeMode === 'G' || nativeMode === 'B' || nativeMode === 'M') {
      localStorage.setItem('nabz_theme_mode', nativeMode);
    }
    if (stored === 'D') return 'dark';
    if (stored === 'G') return 'green';
    if (stored === 'B') return 'blue';
    if (stored === 'M') return 'magenta';
  } catch {}
  return 'magenta';
}

function themeCode(t: AppTheme): 'M' | 'D' | 'G' | 'B' {
  return t === 'dark' ? 'D' : t === 'green' ? 'G' : t === 'blue' ? 'B' : 'M';
}

function getThemeGradient(t: AppTheme): string {
  if (t === 'dark') {
    return 'linear-gradient(180deg, #22112e 0%, #180b21 60%, #0f0615 100%)';
  }
  if (t === 'green') {
    return 'linear-gradient(180deg, #065f46 0%, #044a37 55%, #022c22 100%)';
  }
  if (t === 'blue') {
    return 'linear-gradient(180deg, #2014ba 0%, #190f99 60%, #120b73 100%)';
  }
  return 'linear-gradient(180deg, #ab1d96 0%, #9b1988 60%, #841373 100%)';
}

const CUSTOM_SERVERS_STORAGE_KEY = 'nabz_custom_tunnel_servers_v1';

function loadSavedCustomServers(): VPNServer[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SERVERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s) => s && typeof s.id === 'string' && typeof s.ip === 'string' && typeof s.port === 'number'
    );
  } catch {
    return [];
  }
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-[#180b21] text-white text-center space-y-3">
          <h2 className="text-lg font-extrabold uppercase">NABZ TUNNEL VPN</h2>
          <p className="text-xs text-slate-300 max-w-xs">
            A display issue occurred: {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-[#ab1d96] text-white text-xs font-bold cursor-pointer"
          >
            Reload Interface
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <NabzMainApp />
    </AppErrorBoundary>
  );
}

function NabzMainApp() {
  const [theme, setTheme] = useState<AppTheme>(resolveInitialTheme);

  // Config & Endpoints
  const [configVersion, setConfigVersion] = useState<string>(BUNDLED_CONFIG_VERSION);
  const [serversList, setServersList] = useState<VPNServer[]>(() => [
    ...SERVERS_DATA,
    ...loadSavedCustomServers(),
  ]);
  const [gatewaysList, setGatewaysList] = useState<VPNServer[]>(REGIONAL_GATEWAY_SLOTS);
  const [payloadsList, setPayloadsList] = useState<NetworkPayload[]>(NETWORK_PAYLOADS_DATA);

  const [pinnedServerIds, setPinnedServerIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('nabz_favorite_servers_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string');
      }
    } catch {}
    return [];
  });

  const [selectedServer, setSelectedServer] = useState<VPNServer>(() => {
    try {
      const rawId = localStorage.getItem('nabz_selected_server_id');
      const savedId = rawId ? rawId.replace(/^ultra-/, 'super-') : null;
      if (savedId) {
        const combined = [...SERVERS_DATA, ...loadSavedCustomServers()];
        const foundDns = combined.find((s) => s.id === savedId);
        if (foundDns) return foundDns;
      }
    } catch {}
    return SERVERS_DATA[0];
  });

  const [selectedPayload, setSelectedPayload] = useState<NetworkPayload>(() => {
    try {
      const savedPid = localStorage.getItem('nabz_selected_payload_id');
      if (savedPid) {
        const found = NETWORK_PAYLOADS_DATA.find((p) => p.id === savedPid);
        if (found) return found;
      }
    } catch {}
    return NETWORK_PAYLOADS_DATA[0];
  });

  // Preferences
  const [autoConnectOnLaunch, setAutoConnectOnLaunch] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nabz_auto_connect_launch') === 'true';
    } catch {
      return false;
    }
  });
  const [autoReconnect, setAutoReconnect] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('nabz_auto_reconnect');
      return v === null ? true : v === 'true';
    } catch {
      return true;
    }
  });
  const [killSwitchEnabled, setKillSwitchEnabled] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('nabz_kill_switch');
      return v === null ? true : v === 'true';
    } catch {
      return true;
    }
  });
  const [zeroLogMode, setZeroLogMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nabz_zero_log_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('nabz_sound_enabled');
      const en = v === null ? true : v === 'true';
      soundManager.enabled = en;
      return en;
    } catch {
      return true;
    }
  });

  // Connection Lifecycle & Telemetry
  const [username] = useState<string>('Tonny12');
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [networkClass, setNetworkClass] = useState<ConnectivityClassification>('UNKNOWN');
  const [activeSession, setActiveSession] = useState<ActiveSessionData | null>(null);
  const [resolvedAutoServer, setResolvedAutoServer] = useState<VPNServer | null>(null);
  const [realPingMs, setRealPingMs] = useState<number | null>(null);
  const [downSpeed, setDownSpeed] = useState<number>(0);
  const [upSpeed, setUpSpeed] = useState<number>(0);

  // Modals & Prominent Disclosure
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);
  const [isPayloadModalOpen, setIsPayloadModalOpen] = useState(false);
  const [isSpeedTestOpen, setIsSpeedTestOpen] = useState(false);
  const [isHotshareModalOpen, setIsHotshareModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isAppleSetupOpen, setIsAppleSetupOpen] = useState(false);
  const [welcomeVersionKey] = useState<string>(readWelcomeVersionKey);
  const [isWelcomeOpen, setIsWelcomeOpen] = useState<boolean>(() => {
    const key = readWelcomeVersionKey();
    return shouldShowWelcomePopup(readDismissedWelcomeKey(key), key);
  });
  const [vpnDisclosureAccepted, setVpnDisclosureAccepted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(VPN_DISCLOSURE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [isVpnDisclosureOpen, setIsVpnDisclosureOpen] = useState<boolean>(false);
  const [themeTransitionReady, setThemeTransitionReady] = useState<boolean>(false);
  const [serverLockNotice, setServerLockNotice] = useState<string | null>(null);
  const serverLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Background Update State
  const [backgroundManifest, setBackgroundManifest] = useState<UpdateManifest | null>(null);
  const [hasUpdateAvailable, setHasUpdateAvailable] = useState<boolean>(false);
  const [dismissedUpdateKey, setDismissedUpdateKey] = useState<string>(readDismissedUpdateKey);
  const [hasConfigBackup, setHasConfigBackup] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem('nabz_backup_config_v1'));
    } catch {
      return false;
    }
  });

  // Stopwatch & Bounded Reconnect Refs
  const [durationSeconds, setDurationSeconds] = useState(0);
  const connectedAtRef = useRef<number | null>(null);
  const connectWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const wasConnectedInSessionRef = useRef<boolean>(false);
  const userInitiatedStopRef = useRef<boolean>(false);
  const autoReconnectRef = useRef<boolean>(autoReconnect);
  const configVersionRef = useRef<string>(configVersion);
  const serversListRef = useRef<VPNServer[]>(serversList);
  const payloadsListRef = useRef<NetworkPayload[]>(payloadsList);
  const appliedBundleSha256Ref = useRef<string>(readAppliedBundleSha256());
  const restoreDonePromiseRef = useRef<Promise<void>>(Promise.resolve());
  const zeroLogRef = useRef<boolean>(zeroLogMode);
  const autoConnectRanRef = useRef<boolean>(false);
  const performConnectRef = useRef<() => Promise<void>>(async () => {});

  // Apply saved theme immediately & signal native splash dismiss
  useEffect(() => {
    const code = themeCode(theme);
    const bg = getThemeGradient(theme);
    const bar =
      theme === 'dark'
        ? '#22112e'
        : theme === 'green'
        ? '#064e3b'
        : theme === 'blue'
        ? '#2014ba'
        : '#ab1d96';
    try {
      localStorage.setItem('nabz_theme_mode', code);
      document.documentElement.style.background = bg;
      document.body.style.background = bg;
      const initStyle = document.getElementById('nabz-init-bg');
      if (initStyle) initStyle.remove();
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', bar);
      (window as any).AndroidVpn?.setTheme?.(code);
    } catch {}
  }, [theme]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        (window as any).AndroidVpn?.onAppReady?.();
      } catch {}
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    zeroLogRef.current = zeroLogMode;
    try {
      localStorage.setItem('nabz_zero_log_mode', String(zeroLogMode));
      (window as any).AndroidVpn?.setZeroLogMode?.(zeroLogMode);
    } catch {}
  }, [zeroLogMode]);

  useEffect(() => {
    autoReconnectRef.current = autoReconnect;
    configVersionRef.current = configVersion;
    serversListRef.current = serversList;
    payloadsListRef.current = payloadsList;
  }, [autoReconnect, configVersion, serversList, payloadsList]);

  useEffect(() => {
    try {
      localStorage.setItem('nabz_auto_connect_launch', String(autoConnectOnLaunch));
      localStorage.setItem('nabz_auto_reconnect', String(autoReconnect));
      localStorage.setItem('nabz_kill_switch', String(killSwitchEnabled));
      localStorage.setItem('nabz_sound_enabled', String(soundEnabled));
    } catch {}
    soundManager.enabled = soundEnabled;
  }, [autoConnectOnLaunch, autoReconnect, killSwitchEnabled, soundEnabled]);

  const [logs, setLogs] = useState<ConnectionLog[]>(() =>
    zeroLogMode
      ? []
      : [
          {
            id: 'init-1',
            timestamp: new Date().toLocaleTimeString(),
            message: 'NABZ TUNNEL VPN initialized.',
            level: 'info',
          },
          {
            id: 'init-2',
            timestamp: new Date().toLocaleTimeString(),
            message: 'Encrypted shield & IPv6 leak guard ready.',
            level: 'success',
          },
        ]
  );

  const addLog = useCallback((message: string, level: ConnectionLog['level'] = 'info') => {
    if (zeroLogRef.current) return;
    setLogs((prev) => [
      ...prev.slice(-149),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toLocaleTimeString(),
        message,
        level,
      },
    ]);
  }, []);

  const isNativeWebView = () => isNativeAndroidRuntime();

  // Fetch Dynamic Endpoints & Gateways (never overwrite a verified stored config bundle when offline/404)
  useEffect(() => {
    const base = isNativeWebView() ? getEffectiveUpdateOrigin() : '';

    const safeFetchJson = async (url: string) => {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        const txt = await r.text();
        if (r.ok && txt.trim().startsWith('{')) return JSON.parse(txt);
      } catch {}
      return null;
    };

    Promise.all([
      restoreDonePromiseRef.current.catch(() => {}),
      safeFetchJson(`${base}/api/nodes`),
      safeFetchJson(`${base}/api/gateways`),
    ])
      .then(([, nodesData, gwData]) => {
        if (Array.isArray(nodesData?.nodes) && nodesData.nodes.length > 0) {
          setServersList((prev) => {
            if (appliedBundleSha256Ref.current) {
              return prev;
            }
            const savedCustom = loadSavedCustomServers();
            const embeddedOvpn = prev.filter((s) => s.tunnelMode === 'openvpn');
            const remoteNodes: VPNServer[] = nodesData.nodes.map((rn: VPNServer) => {
              const local = SERVERS_DATA.find((s) => s.id === rn.id);
              return local
                ? { ...local, ...rn, ip: local.ip, port: local.port, host: local.host, dns: local.dns }
                : rn;
            });
            const merged: VPNServer[] = [];
            const seen = new Set<string>();
            for (const item of [...remoteNodes, ...savedCustom, ...embeddedOvpn]) {
              if (item && item.id && !seen.has(item.id)) {
                seen.add(item.id);
                merged.push(item);
              }
            }
            const nextList = merged.length > 0 ? merged : prev;
            serversListRef.current = nextList;
            return nextList;
          });
        }

        if (Array.isArray(gwData?.gateways) && gwData.gateways.length > 0) {
          setGatewaysList(gwData.gateways);
        }
      })
      .catch(() => {});
  }, []);

  const applyVerifiedConfigBundle = useCallback((bundle: ConfigBundlePayload) => {
    const normBundleSha = String(bundle.bundleSha256 || '').trim().toLowerCase();
    try {
      const currentRaw = localStorage.getItem('nabz_active_config_v1');
      if (currentRaw) {
        localStorage.setItem('nabz_backup_config_v1', currentRaw);
        setHasConfigBackup(true);
      }
      localStorage.setItem('nabz_active_config_v1', JSON.stringify(bundle));
      localStorage.setItem('nabz_config_updated_at', new Date().toISOString());
      if (normBundleSha) {
        localStorage.setItem(APPLIED_BUNDLE_SHA_STORAGE_KEY, normBundleSha);
      }
    } catch {}
    appliedBundleSha256Ref.current = normBundleSha;
    const savedCustom = loadSavedCustomServers();
    setServersList((prev) => {
      const embeddedOvpn = prev.filter((s) => s.tunnelMode === 'openvpn');
      const mergedServers: VPNServer[] = [...bundle.servers];
      for (const cs of [...savedCustom, ...embeddedOvpn]) {
        if (!mergedServers.some((m) => m.id === cs.id)) mergedServers.push(cs);
      }
      serversListRef.current = mergedServers;
      setSelectedServer((cur) => mergedServers.find((s) => s.id === cur.id) || mergedServers[0]);
      return mergedServers;
    });
    setConfigVersion(bundle.version);
    configVersionRef.current = bundle.version;
    setPayloadsList(bundle.payloads);
    payloadsListRef.current = bundle.payloads;
    setSelectedPayload(
      (prev) => bundle.payloads.find((p) => p.id === prev.id) || bundle.payloads[0]
    );
    addLog(`Applied verified config bundle v${bundle.version}.`, 'success');
  }, [addLog]);

  const handleRollbackConfig = useCallback(async (): Promise<boolean> => {
    try {
      const bridge = (window as any).AndroidVpn;
      let rawBackup: string | null = null;
      if (typeof bridge?.rollbackConfig === 'function') {
        const resRaw = bridge.rollbackConfig();
        const res = JSON.parse(resRaw || '{}');
        if (res.ok && res.configBundle) {
          rawBackup = JSON.stringify(res.configBundle);
        }
      }
      if (!rawBackup) {
        rawBackup = localStorage.getItem('nabz_backup_config_v1');
      }
      if (!rawBackup) return false;
      const parsed = JSON.parse(rawBackup);
      const check = await validateConfigBundleBrowser(parsed);
      if (!check.ok) return false;
      const normBundleSha = String(check.bundle.bundleSha256 || '').trim().toLowerCase();
      appliedBundleSha256Ref.current = normBundleSha;
      const savedCustom = loadSavedCustomServers();
      setServersList((prev) => {
        const embeddedOvpn = prev.filter((s) => s.tunnelMode === 'openvpn');
        const mergedServers: VPNServer[] = [...check.bundle.servers];
        for (const cs of [...savedCustom, ...embeddedOvpn]) {
          if (!mergedServers.some((m) => m.id === cs.id)) mergedServers.push(cs);
        }
        serversListRef.current = mergedServers;
        setSelectedServer((cur) => mergedServers.find((s) => s.id === cur.id) || mergedServers[0]);
        return mergedServers;
      });
      setConfigVersion(check.bundle.version);
      configVersionRef.current = check.bundle.version;
      setPayloadsList(check.bundle.payloads);
      payloadsListRef.current = check.bundle.payloads;
      setSelectedPayload(
        (prev) => check.bundle.payloads.find((p) => p.id === prev.id) || check.bundle.payloads[0]
      );
      localStorage.setItem('nabz_active_config_v1', JSON.stringify(check.bundle));
      if (normBundleSha) {
        localStorage.setItem(APPLIED_BUNDLE_SHA_STORAGE_KEY, normBundleSha);
      }
      addLog(`Restored previous verified config v${check.bundle.version}.`, 'warn');
      return true;
    } catch {
      return false;
    }
  }, [addLog]);

  useEffect(() => {
    let active = true;
    async function restoreSavedConfig() {
      try {
        const nativeRaw = (window as any).AndroidVpn?.getStoredConfig?.();
        const rawStr =
          nativeRaw && String(nativeRaw).trim()
            ? String(nativeRaw)
            : localStorage.getItem('nabz_active_config_v1');
        if (!rawStr) return;
        const parsed = JSON.parse(rawStr);
        if (typeof parsed?.version === 'string' && /^19\./.test(parsed.version.trim())) {
          try {
            localStorage.removeItem('nabz_active_config_v1');
            localStorage.removeItem(APPLIED_BUNDLE_SHA_STORAGE_KEY);
          } catch {}
          appliedBundleSha256Ref.current = '';
          return;
        }
        const check = await validateConfigBundleBrowser(parsed);
        if (active && check.ok) {
          if (compareVersions(check.bundle.version, BUNDLED_CONFIG_VERSION) < 0) {
            try {
              localStorage.removeItem('nabz_active_config_v1');
              localStorage.removeItem(APPLIED_BUNDLE_SHA_STORAGE_KEY);
            } catch {}
            appliedBundleSha256Ref.current = '';
            return;
          }
          const normBundleSha = String(check.bundle.bundleSha256 || '').trim().toLowerCase();
          appliedBundleSha256Ref.current = normBundleSha;
          try {
            if (normBundleSha) {
              localStorage.setItem(APPLIED_BUNDLE_SHA_STORAGE_KEY, normBundleSha);
            }
          } catch {}
          const savedCustom = loadSavedCustomServers();
          setServersList((prev) => {
            const embeddedOvpn = prev.filter((s) => s.tunnelMode === 'openvpn');
            const mergedServers: VPNServer[] = [...check.bundle.servers];
            for (const cs of [...savedCustom, ...embeddedOvpn]) {
              if (!mergedServers.some((m) => m.id === cs.id)) mergedServers.push(cs);
            }
            serversListRef.current = mergedServers;
            setSelectedServer((cur) => mergedServers.find((s) => s.id === cur.id) || mergedServers[0]);
            return mergedServers;
          });
          setConfigVersion(check.bundle.version);
          configVersionRef.current = check.bundle.version;
          setPayloadsList(check.bundle.payloads);
          payloadsListRef.current = check.bundle.payloads;
          setSelectedPayload(
            (prev) =>
              check.bundle.payloads.find((p) => p.id === prev.id) || check.bundle.payloads[0]
          );
        }
      } catch {}
    }
    restoreDonePromiseRef.current = restoreSavedConfig();
    return () => {
      active = false;
    };
  }, []);

  const computePendingUpdateFlags = useCallback(
    (manifest: UpdateManifest, installedCode: number) => {
      const hasApk = Boolean(manifest && manifest.latestVersionCode > installedCode);
      const hasVersionBump = Boolean(
        manifest && compareVersions(manifest.configVersion, configVersionRef.current) > 0
      );
      const remoteBundleSha = String(manifest?.configBundle?.bundleSha256 || '')
        .trim()
        .toLowerCase();
      const alreadyAppliedBundle = Boolean(
        remoteBundleSha &&
          appliedBundleSha256Ref.current &&
          remoteBundleSha === appliedBundleSha256Ref.current &&
          !hasVersionBump
      );
      const hasContentChange = Boolean(
        !alreadyAppliedBundle &&
          manifest?.configBundle &&
          hasConfigBundleContentChanged(
            manifest.configBundle,
            serversListRef.current,
            payloadsListRef.current
          )
      );
      const hasCfg = hasVersionBump || hasContentChange;
      return { hasApk, hasCfg, hasAny: hasApk || hasCfg };
    },
    []
  );

  const evaluateUpdateManifest = useCallback(
    (manifest: UpdateManifest, installedCode: number) => {
      const { hasAny } = computePendingUpdateFlags(manifest, installedCode);
      setBackgroundManifest(manifest);
      if (hasAny) {
        setHasUpdateAvailable(true);
      } else {
        setHasUpdateAvailable(false);
        try {
          (window as any).AndroidVpn?.clearUpdateNotification?.();
        } catch {}
      }
    },
    [computePendingUpdateFlags]
  );

  // Silent background update check + auto-apply verified config & background APK install
  useEffect(() => {
    let active = true;
    (window as any).onOpenUpdateRequested = () => {
      setIsUpdateModalOpen(true);
    };

    const handleBackgroundManifest = async (manifest: UpdateManifest, installedCode: number, canInstallPkg: boolean) => {
      const bridge = (window as any).AndroidVpn;
      const effectiveOrigin = getEffectiveUpdateOrigin();
      const flags = computePendingUpdateFlags(manifest, installedCode);

      if (flags.hasCfg) {
        try {
          if (isNativeWebView() && typeof bridge?.downloadAndApplyConfig === 'function') {
            const cfgRes = await new Promise<any>((resolve) => {
              const prev = (window as any).onConfigUpdateResult;
              const t = setTimeout(() => {
                if ((window as any).onConfigUpdateResult === wrappedCfg) {
                  (window as any).onConfigUpdateResult = prev;
                }
                resolve(null);
              }, 15000);
              const wrappedCfg = (payload: any) => {
                clearTimeout(t);
                (window as any).onConfigUpdateResult = prev;
                resolve(payload);
              };
              (window as any).onConfigUpdateResult = wrappedCfg;
              bridge.downloadAndApplyConfig(effectiveOrigin);
            });
            if (active && cfgRes?.ok && cfgRes.configBundle) {
              const verified = await validateConfigBundleBrowser(cfgRes.configBundle);
              if (active && verified.ok) {
                applyVerifiedConfigBundle(verified.bundle);
              }
            }
          } else if (manifest.configBundle) {
            const verified = await validateConfigBundleBrowser(manifest.configBundle);
            if (active && verified.ok) {
              applyVerifiedConfigBundle(verified.bundle);
            }
          }
        } catch {}
      }

      if (!active) return;
      evaluateUpdateManifest(manifest, installedCode);
      const remaining = computePendingUpdateFlags(manifest, installedCode);
      if (remaining.hasAny) {
        addLog('Background check: Update available.', 'info');
      }

      // Silently download, verify, and trigger PackageInstaller background install when APK is newer
      if (
        remaining.hasApk &&
        isNativeWebView() &&
        canInstallPkg &&
        typeof bridge?.downloadAndInstallApk === 'function'
      ) {
        const bgAttemptKey = 'nabz_bg_apk_attempted_code_v1';
        let alreadyAttempted = '';
        try {
          alreadyAttempted = localStorage.getItem(bgAttemptKey) || '';
        } catch {}
        if (alreadyAttempted !== String(manifest.latestVersionCode)) {
          try {
            localStorage.setItem(bgAttemptKey, String(manifest.latestVersionCode));
          } catch {}
          try {
            const fullApkUrl = joinUpdateUrl(effectiveOrigin, manifest.apkUrl || '/updates/latest.apk');
            bridge.downloadAndInstallApk(
              fullApkUrl,
              manifest.apkSha256 || '',
              manifest.signingCertSha256 || ''
            );
          } catch {}
        }
      }
    };

    const runBackgroundCheck = async () => {
      await restoreDonePromiseRef.current.catch(() => {});
      if (!active) return;
      try {
        const bridge = (window as any).AndroidVpn;
        let installedCode = BUNDLED_VERSION_CODE;
        let canInstallPkg = false;
        if (typeof bridge?.getInstalledAppVersion === 'function') {
          try {
            const info = JSON.parse(bridge.getInstalledAppVersion());
            installedCode = Number(info.versionCode || BUNDLED_VERSION_CODE);
            canInstallPkg = Boolean(info.canInstallPackages);
          } catch {}
        }

        if (isNativeWebView() && typeof bridge?.checkForUpdates === 'function') {
          const prev = (window as any).onUpdateManifestResult;
          const res = await new Promise<any>((resolve) => {
            const t = setTimeout(() => {
              if ((window as any).onUpdateManifestResult === wrappedHandler) {
                (window as any).onUpdateManifestResult = prev;
              }
              resolve(null);
            }, 10000);
            const wrappedHandler = (payload: any) => {
              clearTimeout(t);
              (window as any).onUpdateManifestResult = prev;
              resolve(payload);
            };
            (window as any).onUpdateManifestResult = wrappedHandler;
            bridge.checkForUpdates(getEffectiveUpdateOrigin());
          });
          if (active && res?.ok && res.manifest) {
            const code = Number(res.installedVersionCode || installedCode);
            const m = res.manifest as UpdateManifest;
            await handleBackgroundManifest(m, code, canInstallPkg);
          }
          return;
        }

        const effectiveOrigin = getEffectiveUpdateOrigin();
        const endpoints = Array.from(
          new Set(
            isNativeWebView()
              ? [
                  joinUpdateUrl(effectiveOrigin, '/updates/manifest.json'),
                  joinUpdateUrl(effectiveOrigin, '/public/update-manifest.json'),
                  joinUpdateUrl(effectiveOrigin, '/api/updates/manifest'),
                  joinUpdateUrl(effectiveOrigin, '/update-manifest.json'),
                ]
              : [
                  '/updates/manifest.json',
                  '/api/updates/manifest',
                  './updates/manifest.json',
                  './public/update-manifest.json',
                  './update-manifest.json',
                  joinUpdateUrl(DEFAULT_UPDATE_ORIGIN, '/updates/manifest.json'),
                  joinUpdateUrl(DEFAULT_UPDATE_ORIGIN, '/public/update-manifest.json'),
                ]
          )
        );
        for (const endpoint of endpoints) {
          try {
            const r = await fetch(endpoint, { cache: 'no-store' });
            const rawText = await r.text();
            if (!r.ok || !rawText.trim().startsWith('{')) continue;
            if (!active) return;
            const manifest = JSON.parse(rawText) as UpdateManifest;
            await handleBackgroundManifest(manifest, installedCode, canInstallPkg);
            break;
          } catch {}
        }
      } catch {}
    };

    const initialTimer = setTimeout(runBackgroundCheck, 900);
    const periodicTimer = setInterval(runBackgroundCheck, 30 * 60 * 1000);
    return () => {
      active = false;
      clearTimeout(initialTimer);
      clearInterval(periodicTimer);
    };
  }, [addLog, applyVerifiedConfigBundle, computePendingUpdateFlags, evaluateUpdateManifest]);

  // Measure live RTT when server changes (when auto-select is active, benchmark fastest server live)
  useEffect(() => {
    let active = true;
    async function measureInitialPing() {
      try {
        if (selectedServer.id === 'auto-select') {
          if (typeof (window as any).AndroidVpn?.probeNodes === 'function') {
            const concrete = serversListRef.current.filter(
              (s) => s.id !== 'auto-select' && s.provisioned && s.supportedInNativeEngine && s.ip && s.tunnelMode !== 'openvpn'
            );
            if (concrete.length > 0) {
              const prevCb = (window as any).onNodesProbed;
              (window as any).onNodesProbed = (arr: any[]) => {
                if (prevCb) prevCb(arr);
                if (!active || !Array.isArray(arr)) return;
                const ranked = arr
                  .filter((r) => r && r.reachable && typeof r.ping === 'number' && r.ping > 0)
                  .sort(
                    (a, b) =>
                      (a.ping + (a.packetLossPct || 0) * 25 + (a.jitterMs || 0) * 0.5) -
                      (b.ping + (b.packetLossPct || 0) * 25 + (b.jitterMs || 0) * 0.5)
                  );
                if (ranked.length > 0) {
                  const bestNode = concrete.find((s) => s.id === ranked[0].nodeId);
                  if (bestNode) setResolvedAutoServer(bestNode);
                  setRealPingMs(ranked[0].ping);
                }
              };
              (window as any).AndroidVpn.probeNodes(
                JSON.stringify(concrete.map((n) => ({ nodeId: n.id, ip: n.ip, port: n.port })))
              );
            }
            return;
          }
          const bestRes = await fetch('/api/nodes/best', { method: 'POST' });
          if (active && bestRes.ok) {
            const bestData = await bestRes.json();
            if (bestData?.ok && bestData.bestNodeId) {
              const matched = serversListRef.current.find((s) => s.id === bestData.bestNodeId);
              if (matched) setResolvedAutoServer(matched);
              setRealPingMs(typeof bestData.ping === 'number' && bestData.ping > 0 ? bestData.ping : null);
            }
          }
          return;
        }

        if (typeof (window as any).AndroidVpn?.probeNode === 'function') {
          (window as any).onSingleNodeProbed = (nodeId: string, pingMs: number) => {
            if (active && nodeId === selectedServer.id) {
              setRealPingMs(pingMs > 0 ? pingMs : null);
            }
          };
          (window as any).AndroidVpn.probeNode(
            selectedServer.id,
            selectedServer.ip || '1.1.1.2',
            selectedServer.port
          );
          return;
        }
        const res = await fetch('/api/nodes/ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nodeId: selectedServer.id,
            ...(selectedServer.isCustomTunnel ? { customServer: selectedServer } : {}),
          }),
        });
        if (active && res.ok) {
          const data = await res.json();
          setRealPingMs(typeof data.ping === 'number' && data.ping > 0 ? data.ping : null);
        }
      } catch {}
    }
    measureInitialPing();
    return () => {
      active = false;
    };
  }, [selectedServer]);

  // Web Runtime Tunnel Telemetry Polling
  useEffect(() => {
    if (connectionState !== 'connected') {
      setDownSpeed(0);
      setUpSpeed(0);
      return;
    }
    if (typeof (window as any).AndroidVpn !== 'undefined' || !activeSession?.sessionId) {
      return;
    }
    let cancelled = false;
    const pollStatus = async () => {
      try {
        const res = await fetch(
          `/api/tunnel/status/${encodeURIComponent(activeSession.sessionId)}?probe=1`,
          { cache: 'no-store' }
        );
        if (cancelled) return;
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          if (typeof (window as any).__nabzWebSessionDropped === 'function') {
            (window as any).__nabzWebSessionDropped(
              errData.error || 'Lost connection to VPN endpoint.'
            );
          } else {
            wasConnectedInSessionRef.current = false;
            setActiveSession(null);
            setDownSpeed(0);
            setUpSpeed(0);
            setConnectionState('disconnected');
            soundManager.playDisconnect();
            addLog(errData.error || 'Lost connection to VPN endpoint.', 'warn');
          }
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        setDownSpeed(Number(data.downBps) || 0);
        setUpSpeed(Number(data.upBps) || 0);
        if (typeof data.latencyMs === 'number' && data.latencyMs > 0) {
          setRealPingMs(data.latencyMs);
        }
      } catch {}
    };
    pollStatus();
    const iv = setInterval(pollStatus, 2000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [connectionState, activeSession?.sessionId]);

  // Session Duration Stopwatch
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (connectionState === 'connected') {
      if (!connectedAtRef.current) connectedAtRef.current = Date.now();
      setDurationSeconds(Math.max(0, Math.floor((Date.now() - connectedAtRef.current) / 1000)));
      interval = setInterval(() => {
        if (connectedAtRef.current) {
          setDurationSeconds(Math.max(0, Math.floor((Date.now() - connectedAtRef.current) / 1000)));
        }
      }, 1000);
    } else {
      connectedAtRef.current = null;
      setDurationSeconds(0);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [connectionState]);

  const formatDuration = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs
      .toString()
      .padStart(2, '0')}`;
  };

  // Native Android VpnService Bridge Sync
  useEffect(() => {
    const clearWatchdog = () => {
      if (connectWatchdogRef.current) {
        clearTimeout(connectWatchdogRef.current);
        connectWatchdogRef.current = null;
      }
    };

    const clearPendingReconnect = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const scheduleBoundedReconnect = (reason: string) => {
      if (
        userInitiatedStopRef.current ||
        !autoReconnectRef.current ||
        reconnectAttemptRef.current >= MAX_AUTO_RECONNECT_ATTEMPTS
      ) {
        const exhausted =
          !userInitiatedStopRef.current &&
          autoReconnectRef.current &&
          reconnectAttemptRef.current >= MAX_AUTO_RECONNECT_ATTEMPTS;
        reconnectAttemptRef.current = 0;
        wasConnectedInSessionRef.current = false;
        clearPendingReconnect();
        connectedAtRef.current = null;
        setActiveSession(null);
        setDownSpeed(0);
        setUpSpeed(0);
        setConnectionState('disconnected');
        soundManager.playDisconnect();
        addLog(
          exhausted
            ? `Auto-reconnect limit reached (${MAX_AUTO_RECONNECT_ATTEMPTS}/${MAX_AUTO_RECONNECT_ATTEMPTS}). Disconnected.`
            : `VPN stopped: ${reason}`,
          'warn'
        );
        return;
      }

      const nextAttempt = reconnectAttemptRef.current + 1;
      reconnectAttemptRef.current = nextAttempt;
      const delayMs = RECONNECT_BACKOFF_MS[Math.min(nextAttempt - 1, RECONNECT_BACKOFF_MS.length - 1)];
      setActiveSession(null);
      setDownSpeed(0);
      setUpSpeed(0);
      setConnectionState(wasConnectedInSessionRef.current ? 'reconnecting' : 'connecting');
      addLog(
        `Connection interrupted (${reason}). Retrying attempt ${nextAttempt}/${MAX_AUTO_RECONNECT_ATTEMPTS}...`,
        'warn'
      );
      clearPendingReconnect();
      reconnectTimerRef.current = setTimeout(() => {
        if (!userInitiatedStopRef.current) {
          performConnectRef.current();
        }
      }, delayMs);
    };

    (window as any).__nabzWebSessionDropped = (msg: string) => {
      scheduleBoundedReconnect(msg);
    };

    const syncNativeState = () => {
      try {
        const raw = (window as any).AndroidVpn?.getVpnState?.();
        if (!raw) return;
        const st = JSON.parse(raw);
        const s = String(st.state || '').toUpperCase();
        const savedSelectionId = (() => {
          try {
            return localStorage.getItem('nabz_selected_server_id') || '';
          } catch {
            return '';
          }
        })();
        const isAutoSelected = Boolean(
          st.autoSelectActive ||
            st.logicalServerId === 'auto-select' ||
            savedSelectionId === 'auto-select'
        );

        if (st.serverId || st.serverIp) {
          const normalizedId = st.serverId ? String(st.serverId).replace(/^ultra-/, 'super-') : '';
          const matched = serversListRef.current.find(
            (srv) =>
              srv.id !== 'auto-select' &&
              ((normalizedId && srv.id === normalizedId) || (st.serverIp && srv.ip === st.serverIp))
          );
          if (isAutoSelected) {
            const autoNode = serversListRef.current.find((srv) => srv.id === 'auto-select') || SERVERS_DATA[0];
            setSelectedServer(autoNode);
            if (matched) setResolvedAutoServer(matched);
          } else if (matched) {
            setSelectedServer(matched);
          }
        }
        if (typeof st.pingMs === 'number' && st.pingMs > 0) setRealPingMs(st.pingMs);
        if (typeof st.networkClass === 'string' && st.networkClass) {
          setNetworkClass(st.networkClass as ConnectivityClassification);
        }
        if (s === 'CONNECTED') {
          clearWatchdog();
          clearPendingReconnect();
          reconnectAttemptRef.current = 0;
          wasConnectedInSessionRef.current = true;
          const since =
            typeof st.connectedSinceMs === 'number' && st.connectedSinceMs > 0
              ? st.connectedSinceMs
              : Date.now();
          connectedAtRef.current = since;
          setDurationSeconds(Math.max(0, Math.floor((Date.now() - since) / 1000)));
          setConnectionState('connected');
        } else if (s === 'CONNECTING') {
          setConnectionState('connecting');
        } else if (s === 'RECONNECTING') {
          setConnectionState(wasConnectedInSessionRef.current ? 'reconnecting' : 'connecting');
        } else if (s === 'ERROR' || s === 'DISCONNECTED') {
          clearWatchdog();
          wasConnectedInSessionRef.current = false;
          connectedAtRef.current = null;
          setConnectionState('disconnected');
        }
      } catch {}
    };

    (window as any).onVpnStateChanged = (stateStr: string, details?: string) => {
      const s = stateStr?.toUpperCase();
      if (s === 'CONNECTED') {
        clearWatchdog();
        clearPendingReconnect();
        reconnectAttemptRef.current = 0;
        wasConnectedInSessionRef.current = true;
        userInitiatedStopRef.current = false;
        let since = Date.now();
        try {
          const raw = (window as any).AndroidVpn?.getVpnState?.();
          if (raw) {
            const st = JSON.parse(raw);
            if (typeof st.connectedSinceMs === 'number' && st.connectedSinceMs > 0) {
              since = st.connectedSinceMs;
            }
            if (typeof st.pingMs === 'number' && st.pingMs > 0) setRealPingMs(st.pingMs);
          }
        } catch {}
        connectedAtRef.current = since;
        setDurationSeconds(Math.max(0, Math.floor((Date.now() - since) / 1000)));
        setConnectionState('connected');
        setNetworkClass('FULL_INTERNET');
        soundManager.playConnect();
        addLog('Tunnel ACTIVE: Encrypted shield & IPv6 leak guard running.', 'success');
      } else if (s === 'CONNECTING') {
        setConnectionState('connecting');
        addLog('Establishing encrypted tunnel...', 'info');
      } else if (s === 'RECONNECTING') {
        setConnectionState(wasConnectedInSessionRef.current ? 'reconnecting' : 'connecting');
        addLog(
          wasConnectedInSessionRef.current
            ? details || 'Network changed or dropped. Reconnecting...'
            : 'Establishing encrypted tunnel...',
          wasConnectedInSessionRef.current ? 'warn' : 'info'
        );
      } else if (s === 'DISCONNECTED' || s === 'ERROR') {
        clearWatchdog();
        clearPendingReconnect();
        reconnectAttemptRef.current = 0;
        wasConnectedInSessionRef.current = false;
        connectedAtRef.current = null;
        setConnectionState('disconnected');
        setActiveSession(null);
        setDownSpeed(0);
        setUpSpeed(0);
        if (s === 'ERROR') {
          soundManager.playDisconnect();
          addLog(details ? `VPN disconnected: ${details}` : 'VPN disconnected.', 'warn');
        } else {
          addLog('VPN disconnected.', 'info');
        }
      }
    };

    (window as any).onVpnTelemetry = (rxBps: number, txBps: number, pingMs?: number) => {
      setDownSpeed(Math.max(0, Number(rxBps) || 0));
      setUpSpeed(Math.max(0, Number(txBps) || 0));
      if (typeof pingMs === 'number' && pingMs > 0) setRealPingMs(pingMs);
    };

    const handleNativeEvent = (e: any) => {
      if (e.detail?.state) (window as any).onVpnStateChanged(e.detail.state, e.detail.error);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncNativeState();
    };

    window.addEventListener('vpn-state-changed', handleNativeEvent);
    window.addEventListener('focus', syncNativeState);
    document.addEventListener('visibilitychange', handleVisibility);
    syncNativeState();

    return () => {
      delete (window as any).__nabzWebSessionDropped;
      clearWatchdog();
      clearPendingReconnect();
      window.removeEventListener('vpn-state-changed', handleNativeEvent);
      window.removeEventListener('focus', syncNativeState);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [addLog]);

  const resolveBestAutoServer = useCallback(async (): Promise<{ server: VPNServer; pingMs: number | null }> => {
    const concreteCandidates = serversListRef.current.filter(
      (s) =>
        s.id !== 'auto-select' &&
        s.provisioned &&
        s.supportedInNativeEngine &&
        Boolean(s.ip) &&
        s.tunnelMode !== 'openvpn'
    );
    const fallbackNode = concreteCandidates[0] || selectedServer;
    const bridge = (window as any).AndroidVpn;

    if (typeof bridge?.probeNodes === 'function' && concreteCandidates.length > 0) {
      const results = await new Promise<any[]>((resolve) => {
        const prev = (window as any).onNodesProbed;
        const timer = setTimeout(() => {
          if ((window as any).onNodesProbed === handler) {
            (window as any).onNodesProbed = prev;
          }
          resolve([]);
        }, 1900);
        const handler = (arr: any[]) => {
          clearTimeout(timer);
          if ((window as any).onNodesProbed === handler) {
            (window as any).onNodesProbed = prev;
          }
          resolve(Array.isArray(arr) ? arr : []);
        };
        (window as any).onNodesProbed = handler;
        try {
          bridge.probeNodes(
            JSON.stringify(
              concreteCandidates.map((n) => ({ nodeId: n.id, ip: n.ip, port: n.port }))
            )
          );
        } catch {
          clearTimeout(timer);
          resolve([]);
        }
      });

      const bestMetric = results
        .filter((r) => r && r.reachable && typeof r.ping === 'number' && r.ping > 0)
        .sort(
          (a, b) =>
            (a.ping + (a.packetLossPct || 0) * 25 + (a.jitterMs || 0) * 0.5) -
            (b.ping + (b.packetLossPct || 0) * 25 + (b.jitterMs || 0) * 0.5)
        )[0];

      if (bestMetric) {
        const matched = concreteCandidates.find((s) => s.id === bestMetric.nodeId);
        if (matched) {
          return { server: matched, pingMs: Number(bestMetric.ping) || null };
        }
      }
      return { server: fallbackNode, pingMs: null };
    }

    try {
      const bestRes = await fetch('/api/nodes/best', {
        method: 'POST',
        signal: AbortSignal.timeout(2200),
      });
      if (bestRes.ok) {
        const bestData = await bestRes.json();
        if (bestData?.ok && bestData.bestNodeId) {
          const matched = concreteCandidates.find((s) => s.id === bestData.bestNodeId);
          if (matched) {
            return {
              server: matched,
              pingMs: typeof bestData.ping === 'number' && bestData.ping > 0 ? bestData.ping : null,
            };
          }
        }
      }
    } catch {}

    return { server: fallbackNode, pingMs: null };
  }, [selectedServer]);

  const performConnect = useCallback(async () => {
    if (!selectedPayload.supportedInNativeEngine) {
      wasConnectedInSessionRef.current = false;
      setConnectionState('disconnected');
      addLog(
        selectedPayload.unsupportedReason || 'Selected profile is for external app export only.',
        'warn'
      );
      return;
    }

    if (!selectedServer.provisioned || !selectedServer.ip) {
      wasConnectedInSessionRef.current = false;
      setConnectionState('disconnected');
      addLog('Selected gateway slot is unprovisioned. Pick an active endpoint.', 'warn');
      return;
    }

    // Immediate visual feedback so tapping Connect never lags
    setConnectionState(wasConnectedInSessionRef.current ? 'reconnecting' : 'connecting');

    const isAutoMode = selectedServer.id === 'auto-select';
    let targetServer = selectedServer;
    if (isAutoMode) {
      addLog('Benchmarking all servers to pick fastest route...', 'info');
      const bestPick = await resolveBestAutoServer();
      if (userInitiatedStopRef.current) {
        setConnectionState('disconnected');
        return;
      }
      targetServer = bestPick.server;
      setResolvedAutoServer(targetServer);
      if (bestPick.pingMs && bestPick.pingMs > 0) {
        setRealPingMs(bestPick.pingMs);
      }
      addLog(
        `Auto-selected fastest server: ${targetServer.name}${bestPick.pingMs ? ` (${bestPick.pingMs}ms)` : ''}`,
        'success'
      );
    } else {
      setResolvedAutoServer(null);
    }

    const effectiveTunnelMode = targetServer.tunnelMode || 'dns-shield';
    if (effectiveTunnelMode === 'openvpn' && targetServer.ovpnBase64) {
      const bridge = (window as any).AndroidVpn;
      if (typeof bridge?.openOvpnProfile === 'function') {
        try {
          const resRaw = bridge.openOvpnProfile(targetServer.ovpnBase64, targetServer.name);
          const res = JSON.parse(resRaw || '{}');
          if (res.launched) {
            wasConnectedInSessionRef.current = false;
            setConnectionState('disconnected');
            addLog(`Launched ${targetServer.name} in your OpenVPN client.`, 'success');
            return;
          }
          if (res.noClientInstalled) {
            wasConnectedInSessionRef.current = false;
            setConnectionState('disconnected');
            addLog('OpenVPN profile saved. Install OpenVPN Connect to connect this server.', 'warn');
            return;
          }
        } catch {}
      }
      try {
        const decoded = decodeURIComponent(escape(atob(targetServer.ovpnBase64)));
        const blob = new Blob([decoded], { type: 'application/x-openvpn-profile' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `nabz-${targetServer.countryCode.toLowerCase()}.ovpn`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        wasConnectedInSessionRef.current = false;
        setConnectionState('disconnected');
        addLog(`Downloaded OpenVPN profile for ${targetServer.name}.`, 'success');
      } catch {
        wasConnectedInSessionRef.current = false;
        setConnectionState('disconnected');
        addLog('Failed to prepare OpenVPN profile.', 'warn');
      }
      return;
    }

    const isNonDnsTunnel = effectiveTunnelMode !== 'dns-shield';
    const applyCustomDnsProfile = !isNonDnsTunnel && selectedPayload.id === 'custom-dns-profile';

    const useAdBlockOverride =
      !isNonDnsTunnel &&
      selectedPayload.id === 'ad-tracker-shield' &&
      !targetServer.adBlockEnabled &&
      Boolean(selectedPayload.dnsIp);

    const effectiveIp =
      applyCustomDnsProfile && selectedPayload.dnsIp
        ? selectedPayload.dnsIp
        : useAdBlockOverride
        ? selectedPayload.dnsIp!
        : targetServer.ip;
    const effectiveDns =
      selectedPayload.id === 'custom-dns-profile' && selectedPayload.dnsIp
        ? selectedPayload.dnsIp
        : useAdBlockOverride
        ? selectedPayload.dnsIp!
        : targetServer.dns || '1.1.1.2';
    const effectiveHost =
      applyCustomDnsProfile && selectedPayload.sniBugHost
        ? selectedPayload.sniBugHost
        : useAdBlockOverride && selectedPayload.sniBugHost
        ? selectedPayload.sniBugHost
        : targetServer.host;
    const effectiveDohPath =
      applyCustomDnsProfile
        ? selectedPayload.dohPath || '/dns-query'
        : useAdBlockOverride
        ? selectedPayload.dohPath || '/dns-query'
        : targetServer.dohPath || '/dns-query';
    const effectiveProtocol =
      effectiveTunnelMode !== 'dns-shield'
        ? targetServer.protocols[0] || 'NABZ Turbo Tunnel'
        : selectedPayload.protocol || targetServer.protocols[0] || 'Encrypted DNS Shield (DoH/DoT)';
    const effectiveAdBlock = Boolean(
      selectedPayload.adBlockEnabled || targetServer.adBlockEnabled
    );
    const effectiveBlockQuic = Boolean(
      effectiveAdBlock || effectiveTunnelMode !== 'dns-shield'
    );

    if (typeof (window as any).AndroidVpn !== 'undefined') {
      if (!isAutoMode) {
        addLog(`Connecting to ${targetServer.name}...`, 'info');
      }
      try {
        if (connectWatchdogRef.current) clearTimeout(connectWatchdogRef.current);
        connectWatchdogRef.current = setTimeout(() => {
          try {
            const raw = (window as any).AndroidVpn?.getVpnState?.();
            if (raw) {
              const st = JSON.parse(raw);
              const s = String(st.state || '').toUpperCase();
              if (s === 'CONNECTED') {
                (window as any).onVpnStateChanged?.('CONNECTED');
              } else if (s === 'DISCONNECTED' || s === 'ERROR') {
                (window as any).onVpnStateChanged?.(s, st.error || 'Connection timed out');
              }
            }
          } catch {}
        }, 45000);

        (window as any).AndroidVpn.connect(
          JSON.stringify({
            serverId: targetServer.id,
            logicalServerId: isAutoMode ? 'auto-select' : targetServer.id,
            autoSelectActive: isAutoMode,
            serverName: isAutoMode ? `Auto • ${targetServer.name}` : targetServer.name,
            serverIp: effectiveIp,
            serverPort: targetServer.port,
            serverHost: effectiveHost,
            dohPath: effectiveDohPath,
            tunnelMode: effectiveTunnelMode,
            tunnelPath: targetServer.tunnelPath || '/',
            authUser: targetServer.authUser || '',
            authSecret: targetServer.authSecret || '',
            adBlockEnabled: effectiveAdBlock,
            blockQuic: effectiveBlockQuic,
            protocol: effectiveProtocol,
            dns: effectiveDns,
            secondaryDns: targetServer.secondaryDns || '1.0.0.2',
            strictEncryptedDns: selectedPayload.strictEncryptedDns ?? true,
            killSwitchEnabled,
            autoReconnect,
            isFullVpnGateway: Boolean(targetServer.isFullVpnGateway),
          })
        );
        return;
      } catch (err: any) {
        wasConnectedInSessionRef.current = false;
        setConnectionState('disconnected');
        addLog(err?.message || 'Android VpnService failed to launch', 'warn');
        return;
      }
    }

    // Web Runtime Handshake with bounded automatic retry
    if (!isAutoMode) {
      addLog(`Verifying upstream endpoint ${targetServer.name}...`, 'info');
    }
    try {
      const connRes = await fetch('/api/tunnel/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: targetServer.id,
          logicalNodeId: isAutoMode ? 'auto-select' : targetServer.id,
          payloadId: selectedPayload.id,
          username,
          ...(targetServer.isCustomTunnel ? { customServer: targetServer } : {}),
        }),
      });
      const data = await connRes.json();
      if (!connRes.ok || data.status === 'error' || !data.session) {
        if (data.classification) setNetworkClass(data.classification as ConnectivityClassification);
        throw new Error(data.error || `Endpoint ${targetServer.name} unreachable`);
      }
      reconnectAttemptRef.current = 0;
      wasConnectedInSessionRef.current = true;
      setActiveSession(data.session);
      if (typeof data.session.latencyMs === 'number' && data.session.latencyMs > 0) {
        setRealPingMs(data.session.latencyMs);
      }
      setNetworkClass('FULL_INTERNET');
      setConnectionState('connected');
      soundManager.playConnect();
      addLog(
        `Connected to ${data.session.nodeName || targetServer.name} (${data.session.latencyMs ?? '--'}ms)`,
        'success'
      );
    } catch (err: any) {
      const errMsg = err?.message || 'Connection failed';
      if (
        !userInitiatedStopRef.current &&
        autoReconnectRef.current &&
        reconnectAttemptRef.current < MAX_AUTO_RECONNECT_ATTEMPTS
      ) {
        const nextAttempt = reconnectAttemptRef.current + 1;
        reconnectAttemptRef.current = nextAttempt;
        const delayMs = RECONNECT_BACKOFF_MS[Math.min(nextAttempt - 1, RECONNECT_BACKOFF_MS.length - 1)];
        const isPostDrop = wasConnectedInSessionRef.current;
        setConnectionState(isPostDrop ? 'reconnecting' : 'connecting');
        addLog(
          isPostDrop
            ? `Attempt failed (${errMsg}). Auto-reconnecting (${nextAttempt}/${MAX_AUTO_RECONNECT_ATTEMPTS})...`
            : `Attempt failed (${errMsg}). Retrying (${nextAttempt}/${MAX_AUTO_RECONNECT_ATTEMPTS})...`,
          'warn'
        );
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = setTimeout(() => {
          if (!userInitiatedStopRef.current) {
            performConnectRef.current();
          }
        }, delayMs);
      } else {
        const exhausted =
          !userInitiatedStopRef.current &&
          autoReconnectRef.current &&
          reconnectAttemptRef.current >= MAX_AUTO_RECONNECT_ATTEMPTS;
        reconnectAttemptRef.current = 0;
        wasConnectedInSessionRef.current = false;
        setConnectionState('disconnected');
        soundManager.playDisconnect();
        addLog(
          exhausted
            ? `Stopped retrying after ${MAX_AUTO_RECONNECT_ATTEMPTS} connection attempts.`
            : `Connection could not be completed: ${errMsg}`,
          'warn'
        );
      }
    }
  }, [
    selectedPayload,
    selectedServer,
    resolveBestAutoServer,
    killSwitchEnabled,
    autoReconnect,
    username,
    addLog,
  ]);

  useEffect(() => {
    performConnectRef.current = performConnect;
  }, [performConnect]);

  const handleToggleConnect = useCallback(async () => {
    soundManager.playClick();

    if (
      connectionState === 'connected' ||
      connectionState === 'connecting' ||
      connectionState === 'reconnecting'
    ) {
      userInitiatedStopRef.current = true;
      wasConnectedInSessionRef.current = false;
      reconnectAttemptRef.current = 0;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      soundManager.playDisconnect();
      addLog('Disconnecting tunnel...', 'warn');
      if (connectWatchdogRef.current) {
        clearTimeout(connectWatchdogRef.current);
        connectWatchdogRef.current = null;
      }

      if (typeof (window as any).AndroidVpn !== 'undefined') {
        try {
          (window as any).AndroidVpn.disconnect();
          return;
        } catch {}
      }

      if (activeSession) {
        try {
          await fetch('/api/tunnel/disconnect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: activeSession.sessionId }),
          });
        } catch {}
      }
      setActiveSession(null);
      setConnectionState('disconnected');
      return;
    }

    if (!vpnDisclosureAccepted) {
      setIsVpnDisclosureOpen(true);
      return;
    }

    userInitiatedStopRef.current = false;
    wasConnectedInSessionRef.current = false;
    reconnectAttemptRef.current = 0;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    await performConnect();
  }, [connectionState, activeSession, vpnDisclosureAccepted, performConnect, addLog]);

  useEffect(() => {
    if (autoConnectRanRef.current) return;
    autoConnectRanRef.current = true;
    if (autoConnectOnLaunch && connectionState === 'disconnected') {
      const t = setTimeout(() => handleToggleConnect(), 450);
      return () => clearTimeout(t);
    }
  }, [autoConnectOnLaunch, connectionState, handleToggleConnect]);

  const isConnecting =
    connectionState === 'connecting' ||
    connectionState === 'resolving_dns' ||
    connectionState === 'injecting_payload' ||
    connectionState === 'tls_handshake' ||
    connectionState === 'authenticating' ||
    connectionState === 'reconnecting';

  const isServerSwitchLocked = connectionState === 'connected' || isConnecting;

  const triggerServerLockNotice = () => {
    setServerLockNotice('Disconnect VPN first to switch server or service.');
    if (serverLockTimerRef.current) clearTimeout(serverLockTimerRef.current);
    serverLockTimerRef.current = setTimeout(() => {
      setServerLockNotice(null);
    }, 2600);
  };

  const handleSelectServer = (srv: VPNServer) => {
    if (isServerSwitchLocked) {
      triggerServerLockNotice();
      addLog('Server switching is locked while VPN is connected.', 'warn');
      return;
    }
    if (srv.id !== 'auto-select') {
      setResolvedAutoServer(null);
    }
    setSelectedServer(srv);
    try {
      localStorage.setItem('nabz_selected_server_id', srv.id);
    } catch {}
    addLog(`Selected server: ${srv.name}`, 'info');
  };

  const handleTogglePinServer = (id: string) => {
    setPinnedServerIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try {
        localStorage.setItem('nabz_favorite_servers_v1', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const handleAddCustomServers = (items: VPNServer[]) => {
    if (!items || items.length === 0) return;
    const validItems = items.filter((s) => s && s.id && s.ip);
    if (validItems.length === 0) return;
    try {
      const existing = loadSavedCustomServers();
      const incomingIds = new Set(validItems.map((x) => x.id));
      const next = [...validItems, ...existing.filter((x) => !incomingIds.has(x.id))].slice(0, 64);
      localStorage.setItem(CUSTOM_SERVERS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    setServersList((prev) => {
      const incomingIds = new Set(validItems.map((x) => x.id));
      const filtered = prev.filter((x) => !incomingIds.has(x.id));
      const head = filtered[0] ? [filtered[0]] : [];
      const tail = filtered.slice(1);
      const nextList = [...head, ...validItems, ...tail];
      serversListRef.current = nextList;
      return nextList;
    });
    addLog(
      validItems.length === 1
        ? `Added verified server: ${validItems[0].name}`
        : `Imported ${validItems.length} verified V2Ray servers`,
      'success'
    );
  };

  const handleAddCustomServer = (srv: VPNServer) => {
    handleAddCustomServers([srv]);
  };

  const handleRemoveCustomServer = (id: string) => {
    try {
      const existing = loadSavedCustomServers();
      const next = existing.filter((x) => x.id !== id);
      localStorage.setItem(CUSTOM_SERVERS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    setServersList((prev) => {
      const nextList = prev.filter((x) => x.id !== id);
      serversListRef.current = nextList;
      return nextList;
    });
    if (selectedServer.id === id) {
      setSelectedServer(SERVERS_DATA[0]);
      try {
        localStorage.setItem('nabz_selected_server_id', SERVERS_DATA[0].id);
      } catch {}
    }
  };

  const handleSelectPayload = (pld: NetworkPayload) => {
    if (isServerSwitchLocked) {
      triggerServerLockNotice();
      addLog('Service switching is locked while VPN is connected.', 'warn');
      return;
    }
    setSelectedPayload(pld);
    setKillSwitchEnabled(pld.killSwitchEnabled ?? true);
    try {
      localStorage.setItem('nabz_selected_payload_id', pld.id);
    } catch {}
    addLog(`Selected profile: ${pld.name}`, 'info');
  };

  return (
    <div
      className={`nabz-viewport w-full flex flex-col items-center justify-between text-white font-sans select-none ${
        themeTransitionReady ? 'transition-colors duration-200' : ''
      }`}
      style={{ background: getThemeGradient(theme) }}
    >
      <div className="w-full max-w-md sm:max-w-lg flex-1 min-h-0 flex flex-col justify-between pt-1.5">
        <div className="nabz-compact-stack flex-1 min-h-0 flex flex-col items-center justify-evenly px-3.5 sm:px-5 pb-1.5 gap-1.5">
          {/* Top Bar: Developer + M/D/G Switcher + Speaker */}
          <HeaderBar
            theme={theme}
            onSelectTheme={(t) => {
              soundManager.playClick();
              setThemeTransitionReady(true);
              setTheme(t);
            }}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((s) => !s)}
          />

          {/* Center Emblem & App Name */}
          <div className="flex flex-col items-center text-center shrink-0">
            <NabzLogo
              isConnecting={isConnecting}
              isConnected={connectionState === 'connected'}
            />
            <h1 className="text-[clamp(17px,2.7dvh,22px)] font-extrabold tracking-wide text-white uppercase mt-1 drop-shadow-xs">
              NABZ TUNNEL VPN
            </h1>
          </div>

          {/* Config Version & Duration Strip */}
          <div className="w-full grid grid-cols-2 px-2 text-white text-[clamp(12px,1.7dvh,14px)] shrink-0">
            <div className="text-center">
              <div className="font-medium text-white/95 leading-tight">Config Version :</div>
              <div className="font-semibold tabular-nums mt-0.5">{configVersion}</div>
            </div>
            <div className="text-center">
              <div className="font-medium text-white/95 leading-tight">Duration :</div>
              <div className="font-semibold tabular-nums mt-0.5">
                {formatDuration(durationSeconds)}
              </div>
            </div>
          </div>

          {/* Two White Selector Cards */}
          <div className="w-full space-y-2 shrink-0">
            {/* Server Card */}
            <button
              type="button"
              onClick={() => {
                soundManager.playClick();
                if (isServerSwitchLocked) {
                  triggerServerLockNotice();
                  return;
                }
                setIsServerModalOpen(true);
              }}
              aria-disabled={isServerSwitchLocked}
              className={`w-full rounded-xl bg-white shadow-md px-2.5 py-[clamp(6px,1.05dvh,9px)] flex items-center justify-between gap-2 text-left transition ${
                isServerSwitchLocked
                  ? 'opacity-95 cursor-not-allowed'
                  : 'hover:bg-slate-50 cursor-pointer'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border-2 border-[#168a28] flex items-center justify-center text-[#168a28] shrink-0">
                  <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.4]" />
                </div>
                <OperatorIcon
                  kind={
                    selectedServer.id === 'auto-select' && resolvedAutoServer
                      ? resolvedAutoServer.iconKind === 'nabz'
                        ? 'nabz'
                        : 'flag'
                      : selectedServer.iconKind === 'nabz'
                      ? 'nabz'
                      : 'flag'
                  }
                  flag={
                    selectedServer.id === 'auto-select' && resolvedAutoServer
                      ? resolvedAutoServer.flag
                      : selectedServer.flag
                  }
                  countryCode={
                    selectedServer.id === 'auto-select' && resolvedAutoServer
                      ? resolvedAutoServer.countryCode
                      : selectedServer.countryCode
                  }
                  sizeClass="w-7 h-7 sm:w-8 sm:h-8"
                />
                <div className="min-w-0 flex-1">
                  <span className="text-[clamp(13px,1.9dvh,15px)] font-extrabold text-slate-900 truncate block leading-tight">
                    {selectedServer.name}
                  </span>
                  <span className="text-[clamp(10px,1.4dvh,11px)] font-bold text-[#c81e1e] truncate block leading-tight">
                    {selectedServer.id === 'auto-select' && resolvedAutoServer
                      ? `Active: ${resolvedAutoServer.name}${realPingMs ? ` (${realPingMs}ms)` : ''}`
                      : selectedServer.subtitle || 'Fast Server'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`text-xs font-bold ${
                    selectedServer.badgeVariant === 'premium'
                      ? 'text-[#dc2626]'
                      : 'text-[#0284c7]'
                  }`}
                >
                  {selectedServer.badgeText ||
                    (selectedServer.id === 'auto-select' ? 'Random' : 'Premium')}
                </span>
                {isServerSwitchLocked ? (
                  <Lock className="w-3.5 h-3.5 text-slate-500" aria-label="Locked while connected" />
                ) : (
                  <span className="text-[10px] text-slate-600" aria-hidden="true">
                    ▼
                  </span>
                )}
              </div>
            </button>

            {serverLockNotice && (
              <div className="px-3 py-1 rounded-lg bg-black/50 border border-white/25 text-center text-[11px] font-semibold text-amber-200">
                {serverLockNotice}
              </div>
            )}

            {/* Payload / Services Card */}
            <button
              type="button"
              onClick={() => {
                soundManager.playClick();
                if (isServerSwitchLocked) {
                  triggerServerLockNotice();
                  return;
                }
                setIsPayloadModalOpen(true);
              }}
              aria-disabled={isServerSwitchLocked}
              className={`w-full rounded-xl bg-white shadow-md px-2.5 py-[clamp(6px,1.05dvh,9px)] flex items-center justify-between gap-2 text-left transition ${
                isServerSwitchLocked
                  ? 'opacity-95 cursor-not-allowed'
                  : 'hover:bg-slate-50 cursor-pointer'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border-2 border-[#168a28] flex items-center justify-center text-[#168a28] shrink-0">
                  <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.2]" />
                </div>
                <OperatorIcon kind={selectedPayload.iconType} sizeClass="w-7 h-7 sm:w-8 sm:h-8" />
                <div className="min-w-0 flex-1">
                  <span className="text-[clamp(13px,1.9dvh,15px)] font-extrabold text-slate-900 truncate block leading-tight">
                    {selectedPayload.name}
                  </span>
                  <span className="text-[clamp(10px,1.4dvh,11px)] font-bold text-[#15803d] truncate block leading-tight">
                    {selectedPayload.description}
                  </span>
                </div>
              </div>
              {isServerSwitchLocked ? (
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-label="Locked while connected" />
              ) : (
                <span className="text-[10px] text-slate-600 shrink-0" aria-hidden="true">
                  ▼
                </span>
              )}
            </button>
          </div>

          {shouldShowUpdateBanner({
            hasUpdateAvailable,
            mandatory: Boolean(backgroundManifest?.mandatory),
            dismissedUpdateKey,
            manifest: backgroundManifest,
          }) && (
            <div className="w-full rounded-xl bg-white/95 text-[#0b1f51] border border-blue-200 shadow-lg px-3 py-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  soundManager.playClick();
                  setIsUpdateModalOpen(true);
                }}
                className="flex items-center gap-2 text-left flex-1 min-w-0 cursor-pointer"
              >
                <span className="w-7 h-7 rounded-full bg-[#006be6] text-white flex items-center justify-center shrink-0">
                  <Download className="w-3.5 h-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold leading-tight truncate">
                    {backgroundManifest?.mandatory ? 'Mandatory Update Required' : 'Update Available'}
                  </span>
                </span>
              </button>
              {!backgroundManifest?.mandatory && (
                <button
                  type="button"
                  onClick={() => {
                    const releaseKey = getUpdateReleaseKey(backgroundManifest);
                    if (releaseKey) {
                      try {
                        localStorage.setItem(DISMISSED_UPDATE_KEY_STORAGE_KEY, releaseKey);
                      } catch {}
                      setDismissedUpdateKey(releaseKey);
                    }
                    try {
                      (window as any).AndroidVpn?.clearUpdateNotification?.();
                    } catch {}
                  }}
                  aria-label="Dismiss update notification"
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Inline Protocol + Status + Cloud Speed Row */}
          <SpeedMeter
            downBps={downSpeed}
            upBps={upSpeed}
            protocol={selectedServer.protocols[0] || 'NABZ Secure Tunnel'}
            status={connectionState}
            networkClass={networkClass}
          />

          {/* Glossy Spherical Power Button + Ping */}
          <ConnectButton
            status={connectionState}
            onToggle={handleToggleConnect}
            pingMs={realPingMs}
          />
        </div>

        {/* White Rounded-Top 4-Icon Dock */}
        <BottomNavBar
          hasUpdateBadge={hasUpdateAvailable}
          onOpenUpdate={() => {
            soundManager.playClick();
            setIsUpdateModalOpen(true);
          }}
          onOpenSpeedTest={() => {
            soundManager.playClick();
            setIsSpeedTestOpen(true);
          }}
          onOpenHotshare={() => {
            soundManager.playClick();
            setIsHotshareModalOpen(true);
          }}
          onOpenPrivacy={() => {
            soundManager.playClick();
            setIsPrivacyModalOpen(true);
          }}
        />
      </div>

      {/* Modals */}
      <ServerModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        selectedServer={selectedServer}
        servers={serversList}
        gateways={gatewaysList}
        pinnedServerIds={pinnedServerIds}
        onSelectServer={handleSelectServer}
        onTogglePinServer={handleTogglePinServer}
        onAddCustomServer={handleAddCustomServer}
        onAddCustomServers={handleAddCustomServers}
        onRemoveCustomServer={handleRemoveCustomServer}
        isLocked={isServerSwitchLocked}
      />

      <PayloadModal
        isOpen={isPayloadModalOpen}
        onClose={() => setIsPayloadModalOpen(false)}
        selectedPayload={selectedPayload}
        payloads={payloadsList}
        onSelectPayload={handleSelectPayload}
        isLocked={isServerSwitchLocked}
      />

      <RealSpeedTestModal
        isOpen={isSpeedTestOpen}
        onClose={() => setIsSpeedTestOpen(false)}
        activeNodeName={
          activeSession?.nodeName ||
          (selectedServer.id === 'auto-select' && resolvedAutoServer
            ? resolvedAutoServer.name
            : selectedServer.name)
        }
        nodeId={
          selectedServer.id === 'auto-select' && resolvedAutoServer
            ? resolvedAutoServer.id
            : selectedServer.id
        }
        serverIp={
          selectedServer.id === 'auto-select' && resolvedAutoServer
            ? resolvedAutoServer.ip
            : selectedServer.ip
        }
        serverPort={
          selectedServer.id === 'auto-select' && resolvedAutoServer
            ? resolvedAutoServer.port
            : selectedServer.port
        }
        sessionId={activeSession?.sessionId || null}
        vpnConnected={connectionState === 'connected'}
        vpnProtocol="NABZ Secure Tunnel"
      />

      <HotshareModal
        isOpen={isHotshareModalOpen}
        onClose={() => setIsHotshareModalOpen(false)}
        isVpnConnected={connectionState === 'connected'}
        isFullVpnGateway={Boolean(
          (selectedServer.id === 'auto-select' && resolvedAutoServer
            ? resolvedAutoServer
            : selectedServer
          ).isFullVpnGateway
        )}
        onOpenAppleSetup={() => setIsAppleSetupOpen(true)}
      />

      <PrivacyLogsModal
        isOpen={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
        logs={logs}
        onClearLogs={() => setLogs([])}
        isConnected={connectionState === 'connected'}
        selectedServer={
          selectedServer.id === 'auto-select' && resolvedAutoServer
            ? resolvedAutoServer
            : selectedServer
        }
        activeIp={
          activeSession?.nodeIp ||
          activeSession?.virtualIp ||
          (selectedServer.id === 'auto-select' && resolvedAutoServer
            ? resolvedAutoServer.ip
            : selectedServer.ip)
        }
        sessionId={activeSession?.sessionId || null}
        autoConnectOnLaunch={autoConnectOnLaunch}
        autoReconnect={autoReconnect}
        killSwitchEnabled={killSwitchEnabled}
        zeroLogMode={zeroLogMode}
        onToggleAutoConnectOnLaunch={setAutoConnectOnLaunch}
        onToggleAutoReconnect={setAutoReconnect}
        onToggleKillSwitch={setKillSwitchEnabled}
        onToggleZeroLogMode={(enabled) => {
          setZeroLogMode(enabled);
          if (enabled) {
            setLogs([]);
          } else {
            setLogs([
              {
                id: 'zlog-off',
                timestamp: new Date().toLocaleTimeString(),
                message: 'Zero-Log Privacy Mode disabled.',
                level: 'info',
              },
            ]);
          }
        }}
      />

      <UpdateConfigModal
        isOpen={isUpdateModalOpen}
        onClose={() => setIsUpdateModalOpen(false)}
        currentVersion={configVersion}
        activeServers={serversList}
        activePayloads={payloadsList}
        initialManifest={backgroundManifest}
        hasConfigBackup={hasConfigBackup}
        onRollbackConfig={handleRollbackConfig}
        onManifestUpdated={(m, instCode) => {
          evaluateUpdateManifest(m, instCode);
        }}
        onUpdateSuccess={(newVer) => {
          setConfigVersion(newVer);
          configVersionRef.current = newVer;
          addLog(`Updated to config version ${newVer}`, 'success');
        }}
        onApplyConfigBundle={applyVerifiedConfigBundle}
      />

      <AppleSetupModal
        isOpen={isAppleSetupOpen}
        onClose={() => setIsAppleSetupOpen(false)}
        selectedServer={selectedServer}
        selectedPayload={selectedPayload}
        username={username}
      />

      <WelcomePopupModal
        isOpen={isWelcomeOpen}
        version={configVersion}
        onClose={() => {
          try {
            localStorage.setItem(WELCOME_ACK_STORAGE_KEY, welcomeVersionKey);
          } catch {}
          try {
            (window as any).AndroidVpn?.setDismissedWelcomeKey?.(welcomeVersionKey);
          } catch {}
          setIsWelcomeOpen(false);
        }}
      />

      {isVpnDisclosureOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-[#042474] to-[#0a3ea6] px-4 py-3.5 text-white flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-300 shrink-0" />
              <h3 className="text-sm font-extrabold tracking-wide uppercase">
                Encrypted Tunnel Disclosure
              </h3>
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-700 leading-relaxed">
              <p>
                <strong>NABZ TUNNEL VPN</strong> uses the Android <strong>VpnService</strong> API to create a secure encrypted device-level tunnel that protects DNS queries and shields your traffic.
              </p>
              <p className="text-slate-600">
                No browsing history or personal activity is collected, sold, or shared. You may revoke tunnel access at any time by tapping Disconnect.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsVpnDisclosureOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      localStorage.setItem(VPN_DISCLOSURE_STORAGE_KEY, 'true');
                    } catch {}
                    setVpnDisclosureAccepted(true);
                    setIsVpnDisclosureOpen(false);
                    userInitiatedStopRef.current = false;
                    wasConnectedInSessionRef.current = false;
                    reconnectAttemptRef.current = 0;
                    performConnectRef.current();
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#006be6] to-[#0440a8] text-white font-extrabold shadow-md cursor-pointer"
                >
                  Agree &amp; Connect
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
