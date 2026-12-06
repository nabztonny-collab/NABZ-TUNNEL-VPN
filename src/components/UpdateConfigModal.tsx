import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Smartphone,
  CloudDownload,
  Megaphone,
  Download,
  AlertCircle,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type { ConfigBundlePayload, NetworkPayload, UpdateManifest, VPNServer } from '../types/vpn';
import { hasConfigBundleContentChanged, validateConfigBundleBrowser } from '../utils/configValidation';
import { APPLIED_BUNDLE_SHA_STORAGE_KEY } from '../utils/updateState';
import {
  DEFAULT_UPDATE_ORIGIN,
  getEffectiveUpdateOrigin,
  isNativeAndroidRuntime,
  joinUpdateUrl,
} from '../utils/updateOrigin';

interface UpdateConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentVersion: string;
  activeServers?: VPNServer[];
  activePayloads?: NetworkPayload[];
  onUpdateSuccess: (newVersion: string) => void;
  onApplyConfigBundle?: (bundle: ConfigBundlePayload) => void;
  onRollbackConfig?: () => Promise<boolean> | boolean;
  hasConfigBackup?: boolean;
  initialManifest?: UpdateManifest | null;
  onManifestUpdated?: (manifest: UpdateManifest, installedCode: number, installedVersion: string) => void;
}

interface InstalledAppInfo {
  versionName: string;
  versionCode: number;
  signingCertSha256?: string;
  canInstallPackages?: boolean;
  storedConfigVersion?: string;
  lastConfigUpdatedAt?: string;
  lastApkUpdatedAt?: string;
}

const WEB_DEFAULT_VERSION_CODE = 190083;
const WEB_DEFAULT_VERSION_NAME = '10.0.21';

export function compareVersions(a: string, b: string): number {
  const pa = String(a || '0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '--';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UpdateConfigModal: React.FC<UpdateConfigModalProps> = ({
  isOpen,
  onClose,
  currentVersion,
  activeServers = [],
  activePayloads = [],
  onUpdateSuccess,
  onApplyConfigBundle,
  onRollbackConfig,
  hasConfigBackup = false,
  initialManifest = null,
  onManifestUpdated,
}) => {
  const [checking, setChecking] = useState(false);
  const [updatingNow, setUpdatingNow] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [awaitingInstallConfirm, setAwaitingInstallConfirm] = useState(false);
  const [apkProgressPct, setApkProgressPct] = useState(0);
  const [apkTransferredBytes, setApkTransferredBytes] = useState(0);
  const [apkTotalBytes, setApkTotalBytes] = useState(0);

  const [manifest, setManifest] = useState<UpdateManifest | null>(initialManifest);
  const [installedInfo, setInstalledInfo] = useState<InstalledAppInfo>({
    versionName: WEB_DEFAULT_VERSION_NAME,
    versionCode: WEB_DEFAULT_VERSION_CODE,
  });

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warn';
    text: string;
    needsInstallPerm?: boolean;
  } | null>(null);

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;
  const isNativeApk = isNativeAndroidRuntime();

  const resolveRemoteOrigin = (explicitOrigin?: string): string => {
    if (explicitOrigin && explicitOrigin.trim()) {
      return explicitOrigin.trim();
    }
    return getEffectiveUpdateOrigin();
  };

  useEffect(() => {
    if (initialManifest) {
      setManifest(initialManifest);
    }
  }, [initialManifest]);

  const refreshInstalledInfo = (): InstalledAppInfo => {
    let lastBrowserUpdate: string | undefined;
    try {
      lastBrowserUpdate = localStorage.getItem('nabz_config_updated_at') || undefined;
    } catch {}
    let next: InstalledAppInfo = {
      versionName: WEB_DEFAULT_VERSION_NAME,
      versionCode: WEB_DEFAULT_VERSION_CODE,
      lastConfigUpdatedAt: lastBrowserUpdate,
    };
    try {
      if (typeof bridge?.getInstalledAppVersion === 'function') {
        const parsed = JSON.parse(bridge.getInstalledAppVersion());
        next = {
          versionName: String(parsed.versionName || WEB_DEFAULT_VERSION_NAME),
          versionCode: Number(parsed.versionCode || WEB_DEFAULT_VERSION_CODE),
          signingCertSha256: parsed.signingCertSha256 ? String(parsed.signingCertSha256) : undefined,
          canInstallPackages: Boolean(parsed.canInstallPackages),
          storedConfigVersion: parsed.storedConfigVersion ? String(parsed.storedConfigVersion) : undefined,
          lastConfigUpdatedAt: parsed.lastConfigUpdatedAt
            ? String(parsed.lastConfigUpdatedAt)
            : lastBrowserUpdate,
          lastApkUpdatedAt: parsed.lastApkUpdatedAt ? String(parsed.lastApkUpdatedAt) : undefined,
        };
        setInstalledInfo(next);
      } else {
        setInstalledInfo(next);
      }
    } catch {}
    return next;
  };

  // Listen for actual Android package installer verification result on Activity resume
  useEffect(() => {
    if (!isOpen) return;
    const prevVerify = (window as any).onApkInstallVerificationResult;
    (window as any).onApkInstallVerificationResult = (payload: any) => {
      setAwaitingInstallConfirm(false);
      refreshInstalledInfo();
      if (payload?.verified) {
        setFeedback({
          type: 'success',
          text: `Update installed and verified: v${payload.installedVersion || ''}.`,
        });
      } else if (payload?.cancelled) {
        setFeedback({
          type: 'warn',
          text: 'Android installation did not complete. Tap UPDATE NOW to resume.',
        });
      }
    };
    const onFocus = () => {
      if (awaitingInstallConfirm) {
        const latest = refreshInstalledInfo();
        if (manifest && latest.versionCode >= manifest.latestVersionCode) {
          setAwaitingInstallConfirm(false);
          setFeedback({
            type: 'success',
            text: `Update installed and verified: v${latest.versionName}.`,
          });
        }
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      (window as any).onApkInstallVerificationResult = prevVerify;
    };
  }, [isOpen, awaitingInstallConfirm, manifest]);

  const handleSearchUpdate = async (overrideOrigin?: string) => {
    setChecking(true);
    setFeedback(null);
    const activeOrigin = resolveRemoteOrigin(overrideOrigin);

    try {
      const currentInstalled = refreshInstalledInfo();
      if (isNativeApk && typeof bridge?.checkForUpdates === 'function') {
        const res = await new Promise<any>((resolve, reject) => {
          const prev = (window as any).onUpdateManifestResult;
          const timer = setTimeout(() => {
            (window as any).onUpdateManifestResult = prev;
            reject(new Error('Update check timed out. Check your internet connection.'));
          }, 25000);

          (window as any).onUpdateManifestResult = (payload: any) => {
            clearTimeout(timer);
            (window as any).onUpdateManifestResult = prev;
            resolve(payload);
          };

          bridge.checkForUpdates(activeOrigin);
        });

        if (!res?.ok || !res.manifest) {
          throw new Error(res?.error || 'Unable to reach NABZ update server');
        }
        const m = res.manifest as UpdateManifest;
        const instCode = Number(res.installedVersionCode || currentInstalled.versionCode);
        const instName = String(res.installedVersion || currentInstalled.versionName);
        setManifest(m);
        setInstalledInfo((prev) => ({
          ...prev,
          versionName: instName,
          versionCode: instCode,
          signingCertSha256: res.ownSigningCertSha256 || prev.signingCertSha256,
        }));
        onManifestUpdated?.(m, instCode, instName);
      } else {
        const candidates = Array.from(
          new Set(
            isNativeApk
              ? [
                  joinUpdateUrl(activeOrigin, '/updates/manifest.json'),
                  joinUpdateUrl(activeOrigin, '/public/update-manifest.json'),
                  joinUpdateUrl(activeOrigin, '/api/updates/manifest'),
                  joinUpdateUrl(activeOrigin, '/update-manifest.json'),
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
        let parsedManifest: UpdateManifest | null = null;
        let lastErr = 'Update server unavailable. Please try again later.';

        for (const url of candidates) {
          try {
            const r = await fetch(url, { cache: 'no-store' });
            const rawText = await r.text();
            const trimmed = rawText.trim();
            if (r.ok && trimmed.startsWith('{')) {
              const data = JSON.parse(trimmed);
              if (data && data.latestVersion && data.configVersion) {
                parsedManifest = data as UpdateManifest;
                break;
              }
            } else if (!r.ok && !trimmed.startsWith('<')) {
              try {
                const errObj = JSON.parse(trimmed);
                if (errObj?.error) lastErr = String(errObj.error);
              } catch {}
            } else if (trimmed.startsWith('<')) {
              lastErr = 'Update server unavailable. Please try again later.';
            }
          } catch (e: any) {
            lastErr = e?.message || lastErr;
          }
        }

        if (!parsedManifest) {
          throw new Error(lastErr);
        }
        setManifest(parsedManifest);
        onManifestUpdated?.(
          parsedManifest,
          currentInstalled.versionCode,
          currentInstalled.versionName
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Update server unavailable. Please try again later.';
      setFeedback({
        type: 'error',
        text: /login|sign in|cloud run|html|404/i.test(msg)
          ? 'Update server unavailable. Please try again later.'
          : msg,
      });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    refreshInstalledInfo();
    handleSearchUpdate();
  }, [isOpen]);

  if (!isOpen) return null;

  const currentCode = installedInfo.versionCode || WEB_DEFAULT_VERSION_CODE;
  const hasApkUpdate = Boolean(manifest && manifest.latestVersionCode > currentCode);
  const isMandatoryApkUpdate = Boolean(
    hasApkUpdate &&
      manifest &&
      (manifest.mandatory ||
        (typeof manifest.minSupportedVersionCode === 'number' &&
          currentCode < manifest.minSupportedVersionCode))
  );
  const hasVersionConfigUpdate = Boolean(
    manifest && compareVersions(manifest.configVersion, currentVersion) > 0
  );
  let appliedBundleSha = '';
  try {
    appliedBundleSha = (localStorage.getItem(APPLIED_BUNDLE_SHA_STORAGE_KEY) || '').trim().toLowerCase();
  } catch {}
  const remoteBundleSha = String(manifest?.configBundle?.bundleSha256 || '').trim().toLowerCase();
  const alreadyAppliedBundle = Boolean(
    remoteBundleSha &&
      appliedBundleSha &&
      remoteBundleSha === appliedBundleSha &&
      !hasVersionConfigUpdate
  );
  const hasBundleDiff = Boolean(
    !alreadyAppliedBundle &&
      manifest?.configBundle &&
      activeServers.length > 0 &&
      hasConfigBundleContentChanged(manifest.configBundle, activeServers, activePayloads)
  );
  const hasConfigUpdate = Boolean(hasVersionConfigUpdate || hasBundleDiff);
  const hasUpdateFound = Boolean(hasApkUpdate || hasConfigUpdate);
  const releaseNotes = Array.isArray(manifest?.releaseNotes)
    ? manifest.releaseNotes.filter((line) => typeof line === 'string' && line.trim().length > 0)
    : [];

  const handleRollback = async () => {
    if (!onRollbackConfig && typeof bridge?.rollbackConfig !== 'function') return;
    setRollingBack(true);
    setFeedback(null);
    try {
      const ok = onRollbackConfig ? await onRollbackConfig() : false;
      refreshInstalledInfo();
      if (ok) {
        setFeedback({
          type: 'success',
          text: 'Rolled back to previous verified configuration snapshot.',
        });
      } else {
        setFeedback({
          type: 'warn',
          text: 'No previous configuration snapshot is available to restore.',
        });
      }
    } catch (e: any) {
      setFeedback({
        type: 'error',
        text: e?.message || 'Rollback failed.',
      });
    } finally {
      setRollingBack(false);
    }
  };

  const handleUpdateNow = async () => {
    if (!manifest) return;
    const activeOrigin = resolveRemoteOrigin();
    setUpdatingNow(true);
    setFeedback(null);
    setApkProgressPct(0);
    setApkTransferredBytes(0);
    setApkTotalBytes(manifest.apkSizeBytes || 0);

    try {
      // 1. Apply verified configuration update if newer config exists
      if (hasConfigUpdate) {
        if (isNativeApk && typeof bridge?.downloadAndApplyConfig === 'function') {
          const result = await new Promise<any>((resolve, reject) => {
            const prev = (window as any).onConfigUpdateResult;
            const timer = setTimeout(() => {
              (window as any).onConfigUpdateResult = prev;
              reject(new Error('Configuration download timed out'));
            }, 20000);
            (window as any).onConfigUpdateResult = (payload: any) => {
              clearTimeout(timer);
              (window as any).onConfigUpdateResult = prev;
              resolve(payload);
            };
            bridge.downloadAndApplyConfig(activeOrigin);
          });

          if (!result?.ok || !result.configBundle) {
            throw new Error(result?.error || 'Configuration verification failed');
          }
          const verified = await validateConfigBundleBrowser(result.configBundle);
          if (!verified.ok) throw new Error(verified.error);
          onApplyConfigBundle?.(verified.bundle);
          onUpdateSuccess(verified.bundle.version);
          refreshInstalledInfo();
        } else if (manifest.configBundle) {
          const verified = await validateConfigBundleBrowser(manifest.configBundle);
          if (!verified.ok) throw new Error(verified.error);
          try {
            const currentRaw = localStorage.getItem('nabz_active_config_v1');
            if (currentRaw) {
              localStorage.setItem('nabz_backup_config_v1', currentRaw);
            }
            localStorage.setItem('nabz_active_config_v1', JSON.stringify(verified.bundle));
            localStorage.setItem('nabz_config_updated_at', new Date().toISOString());
          } catch {}
          try {
            localStorage.setItem(APPLIED_BUNDLE_SHA_STORAGE_KEY, verified.bundle.bundleSha256);
          } catch {}
          onApplyConfigBundle?.(verified.bundle);
          onUpdateSuccess(verified.bundle.version);
          refreshInstalledInfo();
        }
      }

      // 2. Download, verify SHA-256 + signing cert + package ID, and launch Android installer if APK update exists
      if (hasApkUpdate) {
        if (isNativeApk && typeof bridge?.downloadAndInstallApk === 'function') {
          const apkPath = manifest.apkUrl || '/updates/latest.apk';
          const fullApkUrl = joinUpdateUrl(activeOrigin, apkPath);
          const expectedSha = manifest.apkSha256 || '';
          const expectedCert = manifest.signingCertSha256 || '';

          const prevProgress = (window as any).onApkDownloadProgress;
          (window as any).onApkDownloadProgress = (pct: number, rxBytes: number, total: number) => {
            setApkProgressPct(Math.max(0, Math.min(100, Number(pct) || 0)));
            setApkTransferredBytes(Number(rxBytes) || 0);
            if (total > 0) setApkTotalBytes(Number(total));
          };

          const installRes = await new Promise<any>((resolve, reject) => {
            const prevRes = (window as any).onApkInstallResult;
            const timer = setTimeout(() => {
              (window as any).onApkInstallResult = prevRes;
              (window as any).onApkDownloadProgress = prevProgress;
              reject(new Error('APK download timed out'));
            }, 90000);
            (window as any).onApkInstallResult = (payload: any) => {
              clearTimeout(timer);
              (window as any).onApkInstallResult = prevRes;
              (window as any).onApkDownloadProgress = prevProgress;
              resolve(payload);
            };
            bridge.downloadAndInstallApk(fullApkUrl, expectedSha, expectedCert);
          });

          if (!installRes?.ok) {
            throw new Error(installRes?.error || 'APK verification or download failed.');
          }

          if (installRes.requiresInstallPermission) {
            setApkProgressPct(100);
            setFeedback({
              type: 'warn',
              needsInstallPerm: true,
              text: 'APK verified! Enable "Allow from this source" in Settings, then tap UPDATE NOW to finish installing.',
            });
            return;
          }

          setApkProgressPct(100);
          setAwaitingInstallConfirm(true);
          refreshInstalledInfo();
          setFeedback({
            type: 'warn',
            text: 'APK signature & SHA-256 verified. Confirm the Android "Install" prompt to complete the update.',
          });
          return;
        }

        const link = document.createElement('a');
        link.href = joinUpdateUrl(activeOrigin, manifest.apkUrl || '/updates/latest.apk');
        link.download = `nabz-tunnel-vpn-v${manifest.latestVersion}.apk`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setApkProgressPct(100);
        setFeedback({
          type: 'warn',
          text: 'APK installer download started in your browser. Open the downloaded file on Android to complete installation.',
        });
        return;
      }

      try {
        bridge?.clearUpdateNotification?.();
      } catch {}
      setFeedback({
        type: 'success',
        text: `Configuration updated and verified (v${manifest.configVersion}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Update failed; previous configuration and app preserved.',
      });
    } finally {
      setUpdatingNow(false);
    }
  };

  const installedLabel = hasApkUpdate
    ? `v${installedInfo.versionName}`
    : hasConfigUpdate
    ? `v${currentVersion}`
    : `v${installedInfo.versionName}`;

  const updateStatusLabel = checking
    ? 'Checking...'
    : updatingNow
    ? 'Downloading update'
    : feedback?.type === 'error'
    ? 'Update failed'
    : hasUpdateFound
    ? isMandatoryApkUpdate
      ? 'Mandatory Update'
      : 'Update available'
    : 'Up to date';

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-[#042474]">
      <div className="w-full max-w-md h-full flex flex-col bg-gradient-to-b from-[#e4f0ff] via-[#f4f8ff] to-[#dfeeff] text-[#0b1f51] shadow-2xl relative overflow-hidden">
        {/* Soft Wave Decorative SVG Background */}
        <svg
          viewBox="0 0 400 220"
          preserveAspectRatio="none"
          className="absolute top-12 left-0 w-full h-52 opacity-40 pointer-events-none"
          aria-hidden="true"
        >
          <path d="M0,45 Q120,105 260,35 T400,60 L400,0 L0,0 Z" fill="#93c5fd" />
          <path d="M0,120 Q160,65 300,130 T400,105 L400,0 L0,0 Z" fill="#bfdbfe" fillOpacity="0.65" />
        </svg>

        {/* Top Royal Blue Header */}
        <header className="bg-gradient-to-r from-[#042474] via-[#0a3ea6] to-[#042474] text-white px-3.5 py-3 flex items-center justify-between shadow-md relative z-20 shrink-0">
          {!isMandatoryApkUpdate ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="p-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition cursor-pointer"
            >
              <ArrowLeft className="w-6 h-6 text-white" />
            </button>
          ) : (
            <div className="w-9" aria-hidden="true" />
          )}

          <h2 className="text-lg font-extrabold tracking-wide uppercase">NABZ TUNNEL VPN</h2>

          <div className="w-9" aria-hidden="true" />
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4 flex flex-col items-center justify-between gap-3 relative z-10">
          <div className="w-full flex flex-col items-center text-center space-y-2.5">
            {/* Circular NABZ Badge Emblem */}
            <div className="w-24 h-24 rounded-full shadow-lg overflow-hidden shrink-0">
              <img
                src="./nabz-badge-circle.png"
                alt="NABZ TUNNEL VPN"
                className="w-full h-full object-contain"
                draggable={false}
              />
            </div>

            {/* Blue Glossy Capsule: APP UPDATE */}
            <div className="inline-flex items-center gap-2.5 px-6 py-1.5 rounded-full bg-gradient-to-r from-[#006be6] via-[#0450c8] to-[#003ca3] text-white shadow-md border border-blue-300/40">
              <RefreshCw className={`w-5 h-5 ${checking ? 'animate-spin' : ''}`} />
              <span className="h-5 w-px bg-white/40" />
              <span className="text-lg font-black tracking-wide uppercase">APP UPDATE</span>
            </div>

            <div>
              <p className="text-base font-extrabold text-[#0b1f51] leading-snug">
                Keep NABZ TUNNEL VPN up to date.
              </p>
            </div>

            {/* Version Comparison Pill Box */}
            <div className="w-full rounded-2xl bg-[#eaf2ff]/95 border border-[#c4dcff] shadow-xs px-3 py-3 grid grid-cols-[1fr_auto_1fr] items-center">
              <div className="flex items-center justify-center gap-2.5">
                <Smartphone className="w-8 h-8 text-[#0d3b9c] stroke-[1.8] shrink-0" />
                <div className="text-left">
                  <span className="text-[11px] font-semibold text-[#33497a] block leading-tight">
                    Installed Version
                  </span>
                  <span className="text-base font-black text-[#0b1f51] tabular-nums">
                    {installedLabel}
                  </span>
                </div>
              </div>

              <div className="w-px h-10 bg-[#3b82f6]/45 mx-2" />

              <div className="flex items-center justify-center gap-2.5">
                <CloudDownload className="w-8 h-8 text-[#0070f3] stroke-[1.9] shrink-0" />
                <div className="text-left">
                  <span className="text-[11px] font-semibold text-[#33497a] block leading-tight">
                    Update Status
                  </span>
                  <span className="text-sm font-black text-[#0b1f51]">
                    {updateStatusLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* Release details & Update Available card */}
            {hasUpdateFound && manifest ? (
              <div className="w-full space-y-3 pt-0.5">
                <div className="w-full rounded-2xl bg-white border-2 border-[#7eb2ff] shadow-md overflow-hidden text-left">
                  <div className="bg-gradient-to-r from-[#0073e6] via-[#0250bf] to-[#043696] text-white px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Megaphone className="w-5 h-5 text-white -rotate-12 shrink-0" />
                      <span className="text-sm font-extrabold tracking-wide">
                        {hasApkUpdate
                          ? `Update v${manifest.latestVersion} Available`
                          : `Config v${manifest.configVersion} Available`}
                      </span>
                    </div>
                    {isMandatoryApkUpdate && (
                      <span className="px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-black uppercase">
                        Required
                      </span>
                    )}
                  </div>

                  {releaseNotes.length > 0 && (
                    <div className="px-3.5 py-2.5 text-xs text-slate-700 space-y-1 border-b border-slate-100">
                      <div className="font-extrabold text-[#0b1f51] text-[11px] uppercase tracking-wide">
                        Release Notes
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {releaseNotes.slice(0, 5).map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                      {hasApkUpdate && manifest.apkSizeBytes > 0 && (
                        <div className="text-[11px] text-slate-500 pt-0.5 font-mono">
                          Package size: {formatBytes(manifest.apkSizeBytes)} &bull; SHA-256 verified
                        </div>
                      )}
                    </div>
                  )}

                  {updatingNow && hasApkUpdate && (
                    <div className="p-3.5 space-y-1">
                      <div className="flex justify-between text-[11px] font-mono text-slate-600">
                        <span>Downloading update...</span>
                        <span>
                          {apkProgressPct}% ({formatBytes(apkTransferredBytes)}
                          {apkTotalBytes > 0 ? ` / ${formatBytes(apkTotalBytes)}` : ''})
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-2 bg-gradient-to-r from-[#006be6] to-[#16a34a] rounded-full transition-all duration-150"
                          style={{ width: `${apkProgressPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {feedback && (
                  <div
                    className={`w-full rounded-xl p-2.5 text-xs border flex flex-col gap-2 text-left ${
                      feedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : feedback.type === 'warn'
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-rose-50 border-rose-300 text-rose-900'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{feedback.text}</span>
                    </div>
                    {feedback.needsInstallPerm && typeof bridge?.openUnknownSourcesSettings === 'function' && (
                      <button
                        type="button"
                        onClick={() => bridge.openUnknownSourcesSettings()}
                        className="w-full py-1.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Allow Package Installer Permission</span>
                      </button>
                    )}
                    {feedback.type === 'error' && hasApkUpdate && manifest && (
                      typeof bridge?.openExternalDownload === 'function' ? (
                        <button
                          type="button"
                          onClick={() => bridge.openExternalDownload('apk')}
                          className="w-full py-1.5 px-3 rounded-lg bg-[#0450c8] hover:bg-[#003a9e] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Installer in Browser</span>
                        </button>
                      ) : (
                        <a
                          href={joinUpdateUrl(resolveRemoteOrigin(), manifest.apkUrl || '/updates/latest.apk')}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-1.5 px-3 rounded-lg bg-[#0450c8] hover:bg-[#003a9e] text-white font-bold flex items-center justify-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Installer in Browser</span>
                        </a>
                      )
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleUpdateNow}
                  disabled={updatingNow || checking}
                  className="w-full py-3 px-6 rounded-full bg-gradient-to-r from-[#006be6] via-[#0450c8] to-[#003a9e] hover:opacity-95 disabled:opacity-60 text-white font-black text-base tracking-wide shadow-lg flex items-center justify-center gap-2.5 active:scale-[0.99] transition cursor-pointer"
                >
                  <Download className="w-5 h-5" />
                  <span>
                    {updatingNow
                      ? hasApkUpdate && apkProgressPct > 0
                        ? `DOWNLOADING (${apkProgressPct}%)`
                        : 'DOWNLOADING UPDATE...'
                      : 'UPDATE NOW'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="w-full space-y-3 pt-1">
                <div className="w-full rounded-2xl bg-white/95 border border-[#c7dcff] p-4 shadow-xs space-y-2 text-center">
                  {checking ? (
                    <div className="flex items-center justify-center gap-2 text-sm font-bold text-[#0552cc]">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Searching server for updates...</span>
                    </div>
                  ) : feedback?.type === 'error' ? (
                    <div className="flex items-center justify-center gap-2 text-xs font-semibold text-rose-700">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{feedback.text}</span>
                    </div>
                  ) : feedback?.type === 'warn' ? (
                    <div className="flex items-center justify-center gap-2 text-xs font-semibold text-amber-800">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{feedback.text}</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1">
                      <div className="flex items-center gap-1.5 text-sm font-extrabold text-[#067a32]">
                        <ShieldCheck className="w-5 h-5 text-[#16a34a]" />
                        <span>You are up to date</span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {feedback?.type === 'success'
                          ? feedback.text
                          : installedInfo.lastConfigUpdatedAt
                          ? `Config verified: ${new Date(installedInfo.lastConfigUpdatedAt).toLocaleDateString()}`
                          : 'No updates pending.'}
                      </p>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleSearchUpdate()}
                  disabled={checking}
                  className="w-full py-3 px-6 rounded-full bg-gradient-to-r from-[#006be6] via-[#0450c8] to-[#003a9e] hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-sm tracking-wide shadow-md flex items-center justify-center gap-2 active:scale-[0.99] transition cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                  <span>{checking ? 'SEARCHING FOR UPDATES...' : 'SEARCH FOR UPDATES'}</span>
                </button>
              </div>
            )}

            {(hasConfigBackup || typeof bridge?.rollbackConfig === 'function') && (
              <button
                type="button"
                onClick={handleRollback}
                disabled={rollingBack || updatingNow || checking}
                className="text-xs font-bold text-[#0c3592] hover:underline disabled:opacity-50 cursor-pointer pt-1"
              >
                {rollingBack ? 'Restoring Previous Config...' : 'Restore Previous Verified Configuration'}
              </button>
            )}
          </div>

          {/* Bottom Attribution */}
          <div className="w-full flex items-center justify-center gap-2.5 pt-2 text-[11px] font-bold text-[#0c3592]">
            <span className="h-px flex-1 bg-[#7ea8f8]" />
            <span className="whitespace-nowrap">
              Developed by <span className="font-black">NABZ TECHNOLOGIES</span>
            </span>
            <span className="h-px flex-1 bg-[#7ea8f8]" />
          </div>
        </div>

        {/* Bottom Blue Wave Rim */}
        <div className="h-2.5 bg-gradient-to-r from-[#006be6] via-[#043b9e] to-[#006be6] shrink-0" />
      </div>
    </div>
  );
};
