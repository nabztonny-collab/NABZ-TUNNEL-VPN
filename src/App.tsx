/**
 * NABZ TUNNEL VPN — Official Cross-Platform Android & Web Client
 * Developed by Nabz Technologies
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, Globe, Lock, Download, X } from 'lucide-react';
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

const BUNDLED_CONFIG_VERSION = '10.0.20';
const BUNDLED_VERSION_CODE = 190082;
const MAX_AUTO_RECONNECT_ATTEMPTS = 6;
const RECONNECT_BACKOFF_MS = [1200, 2000, 3000, 4000, 5000, 6000];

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
    if (nativeMode === 'D' || nativeMode === 'G' || nativeMode === 'M') {
      localStorage.setItem('nabz_theme_mode', nativeMode);
    }
    if (stored === 'D') return 'dark';
    if (stored === 'G') return 'green';
    if (stored === 'M') return 'magenta';
  } catch {}
  return 'magenta';
}

function themeCode(t: AppTheme): 'M' | 'D' | 'G' {
  return t === 'dark' ? 'D' : t === 'green' ? 'G' : 'M';
}

function getThemeGradient(t: AppTheme): string {
  if (t === 'dark') {
    return 'linear-gradient(180deg, #22112e 0%, #180b21 60%, #0f0615 100%)';
  }
  if (t === 'green') {
    return 'linear-gradient(180deg, #065f46 0%, #044a37 55%, #022c22 100%)';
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

export default function App() {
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
  const [realPingMs, setRealPingMs] = useState<number | null>(null);
  const [downSpeed, setDownSpeed] = useState<number>(0);
  const [upSpeed, setUpSpeed] = useState<number>(0);

  // Modals
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);
  const [isPayloadModalOpen, setIsPayloadModalOpen] = useState(false);
  const [isSpeedTestOpen, setIsSpeedTestOpen] = useState(false);
  const [isHotshareModalOpen, setIsHotshareModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isAppleSetupOpen, setIsAppleSetupOpen] = useState(false);
  const [isWelcomeOpen, setIsWelcomeOpen] = useState<boolean>(true);
  const [themeTransitionReady, setThemeTransitionReady] = useState<boolean>(false);
  const [serverLockNotice, setServerLockNotice] = useState<string | null>(null);
  const serverLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Background Update State
  const [backgroundManifest, setBackgroundManifest] = useState<UpdateManifest | null>(null);
  const [hasUpdateAvailable, setHasUpdateAvailable] = useState<boolean>(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState<boolean>(false);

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
  const zeroLogRef = useRef<boolean>(zeroLogMode);
  const autoConnectRanRef = useRef<boolean>(false);
  const performConnectRef = useRef<() => Promise<void>>(async () => {});

  // Apply saved theme immediately & signal native splash dismiss
  useEffect(() => {
    const code = themeCode(theme);
    const bg = getThemeGradient(theme);
    const bar = theme === 'dark' ? '#22112e' : theme === 'green' ? '#064e3b' : '#ab1d96';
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

  // Fetch Dynamic Endpoints & Gateways (merged safely with native bundled definitions)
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
      safeFetchJson(`${base}/api/nodes`),
      safeFetchJson(`${base}/api/gateways`),
    ])
      .then(([nodesData, gwData]) => {
        const remoteNodes: VPNServer[] =
          Array.isArray(nodesData?.nodes) && nodesData.nodes.length > 0
            ? nodesData.nodes.map((rn: VPNServer) => {
                const local = SERVERS_DATA.find((s) => s.id === rn.id);
                return local ? { ...local, ...rn, ip: local.ip, port: local.port, host: local.host, dns: local.dns } : rn;
              })
            : SERVERS_DATA;
        const merged: VPNServer[] = [];
        const seen = new Set<string>();
        for (const item of remoteNodes) {
          if (item && item.id && item.tunnelMode !== 'openvpn' && !seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        setServersList(merged.length > 0 ? merged : SERVERS_DATA);

        if (Array.isArray(gwData?.gateways) && gwData.gateways.length > 0) {
          setGatewaysList(gwData.gateways);
        }
      })
      .catch(() => {});
  }, []);

  const applyVerifiedConfigBundle = (bundle: ConfigBundlePayload) => {
    const savedCustom = loadSavedCustomServers();
    setServersList((prev) => {
      const embeddedOvpn = prev.filter((s) => s.tunnelMode === 'openvpn');
      const mergedServers: VPNServer[] = [...bundle.servers];
      for (const cs of [...savedCustom, ...embeddedOvpn]) {
        if (!mergedServers.some((m) => m.id === cs.id)) mergedServers.push(cs);
      }
      setSelectedServer((cur) => mergedServers.find((s) => s.id === cur.id) || mergedServers[0]);
      return mergedServers;
    });
    setConfigVersion(bundle.version);
    setPayloadsList(bundle.payloads);
    setSelectedPayload(
      (prev) => bundle.payloads.find((p) => p.id === prev.id) || bundle.payloads[0]
    );
    addLog(`Applied verified config bundle v${bundle.version}.`, 'success');
  };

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
          } catch {}
          return;
        }
        const check = await validateConfigBundleBrowser(parsed);
        if (active && check.ok) {
          if (compareVersions(check.bundle.version, BUNDLED_CONFIG_VERSION) < 0) {
            try {
              localStorage.removeItem('nabz_active_config_v1');
            } catch {}
            return;
          }
          const savedCustom = loadSavedCustomServers();
          setServersList((prev) => {
            const embeddedOvpn = prev.filter((s) => s.tunnelMode === 'openvpn');
            const mergedServers: VPNServer[] = [...check.bundle.servers];
            for (const cs of [...savedCustom, ...embeddedOvpn]) {
              if (!mergedServers.some((m) => m.id === cs.id)) mergedServers.push(cs);
            }
            setSelectedServer((cur) => mergedServers.find((s) => s.id === cur.id) || mergedServers[0]);
            return mergedServers;
          });
          setConfigVersion(check.bundle.version);
          setPayloadsList(check.bundle.payloads);
          setSelectedPayload(
            (prev) =>
              check.bundle.payloads.find((p) => p.id === prev.id) || check.bundle.payloads[0]
          );
        }
      } catch {}
    }
    restoreSavedConfig();
    return () => {
      active = false;
    };
  }, []);

  const evaluateUpdateManifest = useCallback(
    (manifest: UpdateManifest, installedCode: number) => {
      const hasApk = Boolean(manifest && manifest.latestVersionCode > installedCode);
      const hasVersionBump = Boolean(
        manifest && compareVersions(manifest.configVersion, configVersionRef.current) > 0
      );
      const hasContentChange = Boolean(
        manifest?.configBundle &&
          hasConfigBundleContentChanged(
            manifest.configBundle,
            serversListRef.current,
            payloadsListRef.current
          )
      );
      const hasCfg = hasVersionBump || hasContentChange;
      setBackgroundManifest(manifest);
      if (hasApk || hasCfg) {
        setHasUpdateAvailable(true);
      } else {
        setHasUpdateAvailable(false);
      }
    },
    []
  );

  // Silent background update check + notification trigger
  useEffect(() => {
    let active = true;
    (window as any).onOpenUpdateRequested = () => {
      setIsUpdateModalOpen(true);
    };

    const runBackgroundCheck = async () => {
      if (!active) return;
      try {
        const bridge = (window as any).AndroidVpn;
        let installedCode = BUNDLED_VERSION_CODE;
        if (typeof bridge?.getInstalledAppVersion === 'function') {
          try {
            const info = JSON.parse(bridge.getInstalledAppVersion());
            installedCode = Number(info.versionCode || BUNDLED_VERSION_CODE);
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
            evaluateUpdateManifest(res.manifest as UpdateManifest, code);
            const hasApk = res.manifest.latestVersionCode > code;
            const hasCfg =
              compareVersions(res.manifest.configVersion, configVersionRef.current) > 0 ||
              hasConfigBundleContentChanged(
                res.manifest.configBundle,
                serversListRef.current,
                payloadsListRef.current
              );
            if (hasApk || hasCfg) {
              addLog(
                `Background check: Update ${hasApk ? `v${res.manifest.latestVersion}` : `v${res.manifest.configVersion}`} available.`,
                'info'
              );
            }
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
            evaluateUpdateManifest(manifest, installedCode);
            if (
              manifest.latestVersionCode > installedCode ||
              compareVersions(manifest.configVersion, configVersionRef.current) > 0 ||
              hasConfigBundleContentChanged(
                manifest.configBundle,
                serversListRef.current,
                payloadsListRef.current
              )
            ) {
              addLog(`Background check: Update available (v${manifest.latestVersion}).`, 'info');
            }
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
  }, [addLog, evaluateUpdateManifest]);

  // Measure live RTT when server changes
  useEffect(() => {
    async function measureInitialPing() {
      try {
        if (typeof (window as any).AndroidVpn?.probeNode === 'function') {
          (window as any).onSingleNodeProbed = (nodeId: string, pingMs: number) => {
            if (nodeId === selectedServer.id) {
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
        if (res.ok) {
          const data = await res.json();
          setRealPingMs(typeof data.ping === 'number' && data.ping > 0 ? data.ping : null);
        }
      } catch {}
    }
    measureInitialPing();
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
        if (st.serverId || st.serverIp) {
          const normalizedId = st.serverId ? String(st.serverId).replace(/^ultra-/, 'super-') : '';
          const matched = SERVERS_DATA.find(
            (srv) =>
              (normalizedId && srv.id === normalizedId) || (st.serverIp && srv.ip === st.serverIp)
          );
          if (matched) setSelectedServer(matched);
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

    setConnectionState(wasConnectedInSessionRef.current ? 'reconnecting' : 'connecting');

    const effectiveTunnelMode = selectedServer.tunnelMode || 'dns-shield';
    if (effectiveTunnelMode === 'openvpn' && selectedServer.ovpnBase64) {
      const bridge = (window as any).AndroidVpn;
      if (typeof bridge?.openOvpnProfile === 'function') {
        try {
          const resRaw = bridge.openOvpnProfile(selectedServer.ovpnBase64, selectedServer.name);
          const res = JSON.parse(resRaw || '{}');
          if (res.launched) {
            wasConnectedInSessionRef.current = false;
            setConnectionState('disconnected');
            addLog(`Launched ${selectedServer.name} in your OpenVPN client.`, 'success');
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
        const decoded = decodeURIComponent(escape(atob(selectedServer.ovpnBase64)));
        const blob = new Blob([decoded], { type: 'application/x-openvpn-profile' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `nabz-${selectedServer.countryCode.toLowerCase()}.ovpn`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        wasConnectedInSessionRef.current = false;
        setConnectionState('disconnected');
        addLog(`Downloaded OpenVPN profile for ${selectedServer.name}.`, 'success');
      } catch {
        wasConnectedInSessionRef.current = false;
        setConnectionState('disconnected');
        addLog('Failed to prepare OpenVPN profile.', 'warn');
      }
      return;
    }

    const effectiveIp =
      selectedPayload.id === 'custom-dns-profile' && selectedPayload.dnsIp
        ? selectedPayload.dnsIp
        : selectedServer.ip;
    const effectiveDns =
      selectedPayload.id === 'custom-dns-profile' && selectedPayload.dnsIp
        ? selectedPayload.dnsIp
        : selectedServer.dns || '1.1.1.2';
    const effectiveHost =
      selectedPayload.id === 'custom-dns-profile' && selectedPayload.sniBugHost
        ? selectedPayload.sniBugHost
        : selectedServer.host;
    const effectiveDohPath =
      selectedPayload.id === 'custom-dns-profile'
        ? selectedPayload.dohPath || '/dns-query'
        : selectedServer.dohPath || '/dns-query';
    const effectiveProtocol =
      effectiveTunnelMode !== 'dns-shield'
        ? selectedServer.protocols[0] || 'V2Ray VLESS-WS-TLS'
        : selectedPayload.protocol || selectedServer.protocols[0] || 'Encrypted DNS Shield (DoH/DoT)';
    const effectiveAdBlock = Boolean(
      selectedPayload.adBlockEnabled || selectedServer.adBlockEnabled
    );
    const effectiveBlockQuic = Boolean(
      effectiveAdBlock || effectiveTunnelMode !== 'dns-shield'
    );

    if (typeof (window as any).AndroidVpn !== 'undefined') {
      addLog(`Connecting to ${selectedServer.name}...`, 'info');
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
            serverId: selectedServer.id,
            serverName: selectedServer.name,
            serverIp: effectiveIp,
            serverPort: selectedServer.port,
            serverHost: effectiveHost,
            dohPath: effectiveDohPath,
            tunnelMode: effectiveTunnelMode,
            tunnelPath: selectedServer.tunnelPath || '/',
            authUser: selectedServer.authUser || '',
            authSecret: selectedServer.authSecret || '',
            adBlockEnabled: effectiveAdBlock,
            blockQuic: effectiveBlockQuic,
            protocol: effectiveProtocol,
            dns: effectiveDns,
            secondaryDns: selectedServer.secondaryDns || '1.0.0.2',
            strictEncryptedDns: selectedPayload.strictEncryptedDns ?? true,
            killSwitchEnabled,
            autoReconnect,
            isFullVpnGateway: Boolean(selectedServer.isFullVpnGateway),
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
    addLog(`Verifying upstream endpoint ${selectedServer.name}...`, 'info');
    try {
      const connRes = await fetch('/api/tunnel/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: selectedServer.id,
          payloadId: selectedPayload.id,
          username,
          ...(selectedServer.isCustomTunnel ? { customServer: selectedServer } : {}),
        }),
      });
      const data = await connRes.json();
      if (!connRes.ok || data.status === 'error' || !data.session) {
        if (data.classification) setNetworkClass(data.classification as ConnectivityClassification);
        throw new Error(data.error || `Endpoint ${selectedServer.name} unreachable`);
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
        `Connected to ${data.session.nodeName || selectedServer.name} (${data.session.latencyMs ?? '--'}ms)`,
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

    userInitiatedStopRef.current = false;
    wasConnectedInSessionRef.current = false;
    reconnectAttemptRef.current = 0;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    await performConnect();
  }, [connectionState, activeSession, performConnect, addLog]);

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

  const handleAddCustomServer = (srv: VPNServer) => {
    try {
      const existing = loadSavedCustomServers();
      const next = [srv, ...existing.filter((x) => x.id !== srv.id)];
      localStorage.setItem(CUSTOM_SERVERS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    setServersList((prev) => {
      const filtered = prev.filter((x) => x.id !== srv.id);
      return [filtered[0], srv, ...filtered.slice(1)].filter(Boolean);
    });
    addLog(`Added verified server: ${srv.name}`, 'success');
  };

  const handleRemoveCustomServer = (id: string) => {
    try {
      const existing = loadSavedCustomServers();
      const next = existing.filter((x) => x.id !== id);
      localStorage.setItem(CUSTOM_SERVERS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    setServersList((prev) => prev.filter((x) => x.id !== id));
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
                  kind={selectedServer.iconKind === 'nabz' ? 'nabz' : 'flag'}
                  flag={selectedServer.flag}
                  countryCode={selectedServer.countryCode}
                  sizeClass="w-7 h-7 sm:w-8 sm:h-8"
                />
                <div className="min-w-0 flex-1">
                  <span className="text-[clamp(13px,1.9dvh,15px)] font-extrabold text-slate-900 truncate block leading-tight">
                    {selectedServer.name}
                  </span>
                  <span className="text-[clamp(10px,1.4dvh,11px)] font-bold text-[#c81e1e] truncate block leading-tight">
                    {selectedServer.subtitle || 'Fast Server'}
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

          {hasUpdateAvailable && !updateBannerDismissed && (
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
                    Update Available
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setUpdateBannerDismissed(true)}
                aria-label="Dismiss update notification"
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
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
        activeNodeName={activeSession?.nodeName || selectedServer.name}
        nodeId={selectedServer.id}
        serverIp={selectedServer.ip}
        serverPort={selectedServer.port}
        sessionId={activeSession?.sessionId || null}
        vpnConnected={connectionState === 'connected'}
        vpnProtocol="NABZ Secure Tunnel"
      />

      <HotshareModal
        isOpen={isHotshareModalOpen}
        onClose={() => setIsHotshareModalOpen(false)}
        isVpnConnected={connectionState === 'connected'}
        onOpenAppleSetup={() => setIsAppleSetupOpen(true)}
      />

      <PrivacyLogsModal
        isOpen={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
        logs={logs}
        onClearLogs={() => setLogs([])}
        isConnected={connectionState === 'connected'}
        selectedServer={selectedServer}
        activeIp={activeSession?.nodeIp || activeSession?.virtualIp || selectedServer.ip}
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
        onClose={() => setIsWelcomeOpen(false)}
      />
    </div>
  );
}
