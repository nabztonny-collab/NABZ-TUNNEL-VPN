import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Smartphone,
  CloudDownload,
  Megaphone,
  Download,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import type { AppTheme, ConfigBundlePayload, NetworkPayload, UpdateManifest, VPNServer } from '../types/vpn';
import { getThemePalette } from '../utils/theme';
import { hasConfigBundleContentChanged, validateConfigBundleBrowser } from '../utils/configValidation';
import {
  APPLIED_BUNDLE_SHA_STORAGE_KEY,
  APPLIED_RELEASE_CODE_STORAGE_KEY,
  APPLIED_RELEASE_VERSION_STORAGE_KEY,
  OFFLINE_UPDATE_ERROR_MESSAGE,
  PENDING_UPDATE_SUCCESS_STORAGE_KEY,
  isOfflineOrNetworkError,
} from '../utils/updateState';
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
  theme?: AppTheme;
  activeServers?: VPNServer[];
  activePayloads?: NetworkPayload[];
  onUpdateSuccess: (newVersion: string) => void;
  onApplyConfigBundle?: (bundle: ConfigBundlePayload) => void;
  initialManifest?: UpdateManifest | null;
  onManifestUpdated?: (manifest: UpdateManifest, installedCode: number, installedVersion: string) => void;
  onShowSuccessPopup?: (message?: string) => void;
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

const WEB_DEFAULT_VERSION_CODE = 190088;
const WEB_DEFAULT_VERSION_NAME = '10.0.26';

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

async function computeArrayBufferSha256(buf: ArrayBuffer): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const digest = await window.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toLowerCase();
  }
  return '';
}

export const UpdateConfigModal: React.FC<UpdateConfigModalProps> = ({
  isOpen,
  onClose,
  currentVersion,
  theme = 'magenta',
  activeServers = [],
  activePayloads = [],
  onUpdateSuccess,
  onApplyConfigBundle,
  initialManifest = null,
  onManifestUpdated,
  onShowSuccessPopup,
}) => {
  const tp = getThemePalette(theme);
  const [checking, setChecking] = useState(false);
  const [updatingNow, setUpdatingNow] = useState(false);
  const [updateStageLabel, setUpdateStageLabel] = useState('Applying update in background...');
  const [localSuccessPopup, setLocalSuccessPopup] = useState<string | null>(null);

  const [manifest, setManifest] = useState<UpdateManifest | null>(initialManifest);
  const [installedInfo, setInstalledInfo] = useState<InstalledAppInfo>({
    versionName: WEB_DEFAULT_VERSION_NAME,
    versionCode: WEB_DEFAULT_VERSION_CODE,
  });

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warn';
    text: string;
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

  const showFloatingUpdateSuccess = (message = 'Update Success') => {
    if (onShowSuccessPopup) {
      onShowSuccessPopup(message);
      return;
    }
    setLocalSuccessPopup(message);
    setTimeout(() => {
      setLocalSuccessPopup(null);
    }, 3600);
  };

  const readEffectiveReleaseState = () => {
    return {
      appliedCode: WEB_DEFAULT_VERSION_CODE,
      appliedVersion: WEB_DEFAULT_VERSION_NAME,
    };
  };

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
        const nativeCode = Number(parsed.versionCode || WEB_DEFAULT_VERSION_CODE);
        const nativeName = String(parsed.versionName || WEB_DEFAULT_VERSION_NAME);
        // The JS bundle running right now defines the true active web/OTA code level
        const effCode = Math.max(nativeCode, WEB_DEFAULT_VERSION_CODE);
        const effName =
          WEB_DEFAULT_VERSION_CODE >= nativeCode &&
          compareVersions(WEB_DEFAULT_VERSION_NAME, nativeName) >= 0
            ? WEB_DEFAULT_VERSION_NAME
            : nativeName;
        next = {
          versionName: effName,
          versionCode: effCode,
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

  const handleSearchUpdate = async (overrideOrigin?: string) => {
    setChecking(true);
    setFeedback(null);
    const activeOrigin = resolveRemoteOrigin(overrideOrigin);

    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error(OFFLINE_UPDATE_ERROR_MESSAGE);
      }
      const currentInstalled = refreshInstalledInfo();
      if (isNativeApk && typeof bridge?.checkForUpdates === 'function') {
        const res = await new Promise<any>((resolve, reject) => {
          const prev = (window as any).onUpdateManifestResult;
          const timer = setTimeout(() => {
            (window as any).onUpdateManifestResult = prev;
            reject(new Error(OFFLINE_UPDATE_ERROR_MESSAGE));
          }, 25000);

          (window as any).onUpdateManifestResult = (payload: any) => {
            clearTimeout(timer);
            (window as any).onUpdateManifestResult = prev;
            resolve(payload);
          };

          bridge.checkForUpdates(activeOrigin);
        });

        if (!res?.ok || !res.manifest) {
          if (res?.offline || isOfflineOrNetworkError(res?.error)) {
            throw new Error(OFFLINE_UPDATE_ERROR_MESSAGE);
          }
          throw new Error(res?.error || OFFLINE_UPDATE_ERROR_MESSAGE);
        }
        const m = res.manifest as UpdateManifest;
        const instCode = Math.max(Number(res.installedVersionCode || currentInstalled.versionCode), WEB_DEFAULT_VERSION_CODE);
        const baseName = String(res.installedVersion || currentInstalled.versionName);
        const instName =
          WEB_DEFAULT_VERSION_CODE >= Number(res.installedVersionCode || 0) &&
          compareVersions(WEB_DEFAULT_VERSION_NAME, baseName) >= 0
            ? WEB_DEFAULT_VERSION_NAME
            : baseName;
        setManifest(m);
        setInstalledInfo((prev) => ({
          ...prev,
          versionName: instName,
          versionCode: instCode,
          signingCertSha256: res.ownSigningCertSha256 || prev.signingCertSha256,
        }));
        onManifestUpdated?.(m, instCode, instName);
      } else {
        const cacheBust = `t=${Date.now()}`;
        const candidates = Array.from(
          new Set(
            isNativeApk
              ? [
                  `${joinUpdateUrl(activeOrigin, '/updates/manifest.json')}?${cacheBust}`,
                  `${joinUpdateUrl(activeOrigin, '/public/update-manifest.json')}?${cacheBust}`,
                  `${joinUpdateUrl(activeOrigin, '/api/updates/manifest')}?${cacheBust}`,
                  `${joinUpdateUrl(activeOrigin, '/update-manifest.json')}?${cacheBust}`,
                ]
              : [
                  `/updates/manifest.json?${cacheBust}`,
                  `/api/updates/manifest?${cacheBust}`,
                  `./updates/manifest.json?${cacheBust}`,
                  `./public/update-manifest.json?${cacheBust}`,
                  `./update-manifest.json?${cacheBust}`,
                  `${joinUpdateUrl(DEFAULT_UPDATE_ORIGIN, '/updates/manifest.json')}?${cacheBust}`,
                  `${joinUpdateUrl(DEFAULT_UPDATE_ORIGIN, '/public/update-manifest.json')}?${cacheBust}`,
                ]
          )
        );
        let parsedManifest: UpdateManifest | null = null;
        let lastErr = OFFLINE_UPDATE_ERROR_MESSAGE;
        let sawNetworkFailure = false;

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
            if (isOfflineOrNetworkError(e)) {
              sawNetworkFailure = true;
            }
            lastErr = e?.message || lastErr;
          }
        }

        if (!parsedManifest) {
          throw new Error(
            sawNetworkFailure || (typeof navigator !== 'undefined' && navigator.onLine === false)
              ? OFFLINE_UPDATE_ERROR_MESSAGE
              : lastErr
          );
        }
        setManifest(parsedManifest);
        onManifestUpdated?.(
          parsedManifest,
          currentInstalled.versionCode,
          currentInstalled.versionName
        );
      }
    } catch (err: any) {
      const msg = err?.message || OFFLINE_UPDATE_ERROR_MESSAGE;
      setFeedback({
        type: 'error',
        text: isOfflineOrNetworkError(msg)
          ? OFFLINE_UPDATE_ERROR_MESSAGE
          : /login|sign in|cloud run|html|404/i.test(msg)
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

  const { appliedCode } = readEffectiveReleaseState();
  const currentCode = Math.max(installedInfo.versionCode || WEB_DEFAULT_VERSION_CODE, appliedCode);
  const hasReleaseUpdate = Boolean(manifest && manifest.latestVersionCode > currentCode);
  const isMandatoryUpdate = Boolean(
    hasReleaseUpdate &&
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
  const hasUpdateFound = Boolean(hasReleaseUpdate || hasConfigUpdate);

  const handleUpdateNow = async () => {
    if (!manifest) return;
    const activeOrigin = resolveRemoteOrigin();
    setUpdatingNow(true);
    setUpdateStageLabel('Downloading verified update bundle...');
    setFeedback(null);

    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error(OFFLINE_UPDATE_ERROR_MESSAGE);
      }

      let appliedVersion = manifest.latestVersion || manifest.configVersion || currentVersion;
      const targetReleaseCode = Number(manifest.latestVersionCode || currentCode);
      const needsReleaseUpgrade = targetReleaseCode > currentCode;

      if (isNativeApk) {
        if (typeof bridge?.downloadAndApplyOtaUpdate === 'function') {
          const prevProgress = (window as any).onOtaUpdateProgress;
          (window as any).onOtaUpdateProgress = (stage: string) => {
            if (stage) setUpdateStageLabel(stage);
          };

          const result = await new Promise<any>((resolve, reject) => {
            const prev = (window as any).onConfigUpdateResult;
            const timer = setTimeout(() => {
              (window as any).onConfigUpdateResult = prev;
              (window as any).onOtaUpdateProgress = prevProgress;
              reject(new Error(OFFLINE_UPDATE_ERROR_MESSAGE));
            }, 45000);
            (window as any).onConfigUpdateResult = (payload: any) => {
              clearTimeout(timer);
              (window as any).onConfigUpdateResult = prev;
              (window as any).onOtaUpdateProgress = prevProgress;
              resolve(payload);
            };
            bridge.downloadAndApplyOtaUpdate(activeOrigin);
          });

          if (!result?.ok || !result.configBundle) {
            if (result?.offline || isOfflineOrNetworkError(result?.error)) {
              throw new Error(OFFLINE_UPDATE_ERROR_MESSAGE);
            }
            throw new Error(result?.error || 'Background update failed. Please try again.');
          }

          if (needsReleaseUpgrade && !result.otaInstalled) {
            throw new Error('New app features did not finish installing. Please try again.');
          }

          setUpdateStageLabel('Verifying installed configuration...');
          const verified = await validateConfigBundleBrowser(result.configBundle);
          if (!verified.ok) throw new Error(verified.error);

          appliedVersion = manifest.latestVersion || verified.bundle.version || appliedVersion;
          try {
            localStorage.removeItem('nabz_backup_config_v1');
            localStorage.setItem('nabz_active_config_v1', JSON.stringify(verified.bundle));
            localStorage.setItem('nabz_config_updated_at', new Date().toISOString());
            localStorage.setItem(APPLIED_BUNDLE_SHA_STORAGE_KEY, verified.bundle.bundleSha256);
          } catch {}
          onApplyConfigBundle?.(verified.bundle);

          if (result.reloading) {
            // Keep loading state while WebView reloads into the newly extracted ota_dist/current bundle.
            // App.tsx verifies the booted bundle version before triggering Update Success.
            setUpdateStageLabel('Activating updated features...');
            return;
          }
        } else if (needsReleaseUpgrade) {
          // Legacy APK binary without OTA bundle support: never fake success via config-only update.
          if (manifest.apkAvailable && manifest.apkUrl && typeof bridge?.downloadAndInstallApk === 'function') {
            setUpdateStageLabel('Downloading signed v' + appliedVersion + ' update package...');
            const apkTargetUrl = joinUpdateUrl(activeOrigin, manifest.apkUrl);
            const installRes = await new Promise<any>((resolve, reject) => {
              const prevProg = (window as any).onApkDownloadProgress;
              const prevVer = (window as any).onApkInstallVerificationResult;
              const prevInst = (window as any).onApkInstallResult;
              const cleanup = () => {
                (window as any).onApkDownloadProgress = prevProg;
                (window as any).onApkInstallVerificationResult = prevVer;
                (window as any).onApkInstallResult = prevInst;
              };
              const timer = setTimeout(() => {
                cleanup();
                reject(new Error('Update package installation timed out. Please try again.'));
              }, 120000);
              (window as any).onApkDownloadProgress = (pct: number) => {
                setUpdateStageLabel(`Downloading verified update (${pct}%)...`);
              };
              const handleResult = (res: any) => {
                if (res?.pendingUserAction) {
                  setUpdateStageLabel('Confirm installation to finish updating...');
                  return;
                }
                clearTimeout(timer);
                cleanup();
                resolve(res);
              };
              (window as any).onApkInstallVerificationResult = handleResult;
              (window as any).onApkInstallResult = (res: any) => {
                if (res && res.ok === false) {
                  clearTimeout(timer);
                  cleanup();
                  reject(new Error(res.error || 'Package installation failed.'));
                }
              };
              bridge.downloadAndInstallApk(
                apkTargetUrl,
                manifest.apkSha256 || '',
                manifest.signingCertSha256 || ''
              );
            });

            if (!installRes?.verified || Number(installRes.installedVersionCode || 0) < targetReleaseCode) {
              throw new Error(
                installRes?.cancelled
                  ? 'Update was cancelled before installation completed.'
                  : installRes?.error || 'App package upgrade has not finished installing yet.'
              );
            }
          } else {
            throw new Error(
              `This APK build does not support background code upgrades yet. Install the v${appliedVersion} APK first.`
            );
          }
        } else if (typeof bridge?.downloadAndApplyConfig === 'function') {
          const result = await new Promise<any>((resolve, reject) => {
            const prev = (window as any).onConfigUpdateResult;
            const timer = setTimeout(() => {
              (window as any).onConfigUpdateResult = prev;
              reject(new Error(OFFLINE_UPDATE_ERROR_MESSAGE));
            }, 25000);
            (window as any).onConfigUpdateResult = (payload: any) => {
              clearTimeout(timer);
              (window as any).onConfigUpdateResult = prev;
              resolve(payload);
            };
            bridge.downloadAndApplyConfig(activeOrigin);
          });
          if (!result?.ok || !result.configBundle) {
            throw new Error(result?.error || 'Configuration update failed.');
          }
          const verified = await validateConfigBundleBrowser(result.configBundle);
          if (!verified.ok) throw new Error(verified.error);
          try {
            localStorage.setItem('nabz_active_config_v1', JSON.stringify(verified.bundle));
            localStorage.setItem('nabz_config_updated_at', new Date().toISOString());
            localStorage.setItem(APPLIED_BUNDLE_SHA_STORAGE_KEY, verified.bundle.bundleSha256);
          } catch {}
          onApplyConfigBundle?.(verified.bundle);
        } else {
          throw new Error('Native updater bridge unavailable.');
        }
      } else {
        // Web / PWA: verify OTA archive & configBundle, purge old service worker caches,
        // and reload BEFORE declaring Update Success when a new app release is available.
        if (manifest.otaAvailable && manifest.otaUrl) {
          setUpdateStageLabel('Downloading & verifying web OTA bundle...');
          const otaTarget = `${manifest.otaUrl}${manifest.otaUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;
          const otaRes = await fetch(otaTarget, { cache: 'no-store' });
          if (!otaRes.ok) {
            throw new Error(`Failed to fetch update bundle (HTTP ${otaRes.status}).`);
          }
          const otaBuf = await otaRes.arrayBuffer();
          if (otaBuf.byteLength === 0) {
            throw new Error('Downloaded update bundle was empty.');
          }
          if (manifest.otaSha256 && /^[a-f0-9]{64}$/i.test(manifest.otaSha256)) {
            const actualSha = await computeArrayBufferSha256(otaBuf);
            if (actualSha && actualSha !== manifest.otaSha256.trim().toLowerCase()) {
              throw new Error('Update bundle SHA-256 verification failed.');
            }
          }
        }

        if (manifest.configBundle) {
          setUpdateStageLabel('Verifying & committing configuration...');
          const verified = await validateConfigBundleBrowser(manifest.configBundle);
          if (!verified.ok) throw new Error(verified.error);
          appliedVersion = manifest.latestVersion || verified.bundle.version || appliedVersion;
          try {
            localStorage.removeItem('nabz_backup_config_v1');
            localStorage.setItem('nabz_active_config_v1', JSON.stringify(verified.bundle));
            localStorage.setItem('nabz_config_updated_at', new Date().toISOString());
            localStorage.setItem(APPLIED_BUNDLE_SHA_STORAGE_KEY, verified.bundle.bundleSha256);
          } catch {}
          onApplyConfigBundle?.(verified.bundle);
        }

        if (typeof window !== 'undefined' && 'caches' in window) {
          try {
            const keys = await window.caches.keys();
            await Promise.all(keys.map((k) => window.caches.delete(k)));
          } catch {}
        }

        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          try {
            const regs = await navigator.serviceWorker.getRegistrations();
            for (const reg of regs) {
              await reg.update().catch(() => {});
              if (reg.waiting) {
                reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              }
            }
          } catch {}
        }

        if (needsReleaseUpgrade) {
          setUpdateStageLabel('Activating updated app features...');
          try {
            localStorage.setItem(
              PENDING_UPDATE_SUCCESS_STORAGE_KEY,
              JSON.stringify({
                message: 'Update Success',
                targetCode: targetReleaseCode,
                targetVersion: appliedVersion,
              })
            );
          } catch {}
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.set('v', String(targetReleaseCode));
          nextUrl.searchParams.set('t', String(Date.now()));
          window.location.replace(nextUrl.toString());
          return;
        }
      }

      const nextReleaseCode = Math.max(currentCode, targetReleaseCode);
      try {
        localStorage.setItem(APPLIED_RELEASE_CODE_STORAGE_KEY, String(nextReleaseCode));
        localStorage.setItem(APPLIED_RELEASE_VERSION_STORAGE_KEY, appliedVersion);
      } catch {}

      try {
        bridge?.clearUpdateNotification?.();
      } catch {}

      setInstalledInfo((prev) => ({
        ...prev,
        versionCode: nextReleaseCode,
        versionName: appliedVersion,
        storedConfigVersion: appliedVersion,
      }));
      onUpdateSuccess(appliedVersion);
      onManifestUpdated?.(manifest, nextReleaseCode, appliedVersion);

      refreshInstalledInfo();
      setFeedback({
        type: 'success',
        text: `Updated to v${appliedVersion}.`,
      });
      showFloatingUpdateSuccess('Update Success');
      setUpdatingNow(false);
    } catch (err: any) {
      const msg = err?.message || 'Update failed. Please try again.';
      setFeedback({
        type: 'error',
        text: isOfflineOrNetworkError(msg) ? OFFLINE_UPDATE_ERROR_MESSAGE : msg,
      });
      setUpdatingNow(false);
    }
  };

  const activeDisplayVersion =
    compareVersions(currentVersion, installedInfo.versionName) >= 0
      ? currentVersion
      : installedInfo.versionName;
  const installedLabel = `v${activeDisplayVersion}`;

  const updateStatusLabel = checking
    ? 'Checking...'
    : updatingNow
    ? 'Updating...'
    : feedback?.type === 'error'
    ? 'Update failed'
    : hasUpdateFound
    ? isMandatoryUpdate
      ? 'Mandatory Update'
      : 'Update available'
    : 'Up to date';

  return (
    <div className={`fixed inset-0 z-50 flex justify-center ${tp.backdropBg}`}>
      <div className={`w-full max-w-md h-full flex flex-col ${tp.pageBgGradient} shadow-2xl relative overflow-hidden`}>
        {/* Soft Wave Decorative SVG Background */}
        <svg
          viewBox="0 0 400 220"
          preserveAspectRatio="none"
          className="absolute top-12 left-0 w-full h-52 opacity-40 pointer-events-none"
          aria-hidden="true"
        >
          <path d="M0,45 Q120,105 260,35 T400,60 L400,0 L0,0 Z" fill={tp.wavePrimaryHex} />
          <path d="M0,120 Q160,65 300,130 T400,105 L400,0 L0,0 Z" fill={tp.waveSecondaryHex} fillOpacity="0.65" />
        </svg>

        {/* Top Header */}
        <header className={`${tp.headerGradient} text-white px-3.5 py-3 flex items-center justify-between shadow-md relative z-20 shrink-0`}>
          {!isMandatoryUpdate ? (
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

        {localSuccessPopup && (
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[120] pointer-events-none px-4">
            <div className="pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-600 text-white shadow-2xl border border-emerald-300/60">
              <ShieldCheck className="w-5 h-5 text-white shrink-0" />
              <span className="text-sm font-extrabold tracking-wide whitespace-nowrap">
                {localSuccessPopup}
              </span>
            </div>
          </div>
        )}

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

            {/* Glossy Capsule: APP UPDATE */}
            <div className={`inline-flex items-center gap-2.5 px-6 py-1.5 rounded-full ${tp.primaryButtonGradient} text-white shadow-md border border-white/25`}>
              <RefreshCw className={`w-5 h-5 ${checking || updatingNow ? 'animate-spin' : ''}`} />
              <span className="h-5 w-px bg-white/40" />
              <span className="text-lg font-black tracking-wide uppercase">APP UPDATE</span>
            </div>

            <div>
              <p className={`text-base font-extrabold ${tp.cardTitle} leading-snug`}>
                Keep NABZ TUNNEL VPN up to date.
              </p>
            </div>

            {/* Version Comparison Pill Box */}
            <div className={`w-full rounded-2xl ${tp.cardBg} border ${tp.cardBorder} shadow-xs px-3 py-3 grid grid-cols-[1fr_auto_1fr] items-center`}>
              <div className="flex items-center justify-center gap-2.5">
                <Smartphone className={`w-8 h-8 ${tp.iconAccentText} stroke-[1.8] shrink-0`} />
                <div className="text-left">
                  <span className={`text-[11px] font-semibold ${tp.cardMuted} block leading-tight`}>
                    Installed Version
                  </span>
                  <span className={`text-base font-black ${tp.cardTitle} tabular-nums`}>
                    {installedLabel}
                  </span>
                </div>
              </div>

              <div className={`w-px h-10 ${tp.pillDivider} mx-2`} />

              <div className="flex items-center justify-center gap-2.5">
                <CloudDownload className={`w-8 h-8 ${tp.iconAccentText} stroke-[1.9] shrink-0`} />
                <div className="text-left">
                  <span className={`text-[11px] font-semibold ${tp.cardMuted} block leading-tight`}>
                    Update Status
                  </span>
                  <span className={`text-sm font-black ${tp.cardTitle}`}>
                    {updateStatusLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* Update Available card */}
            {hasUpdateFound && manifest ? (
              <div className="w-full space-y-3 pt-0.5">
                <div className={`w-full rounded-2xl ${tp.cardBg} border-2 ${tp.cardBorder} shadow-md overflow-hidden text-left`}>
                  <div className={`${tp.headerGradient} text-white px-4 py-2.5 flex items-center justify-between gap-2`}>
                    <div className="flex items-center gap-2">
                      <Megaphone className="w-5 h-5 text-white -rotate-12 shrink-0" />
                      <span className="text-sm font-extrabold tracking-wide">
                        {isMandatoryUpdate ? 'Mandatory Update Required' : 'Update Available'}
                      </span>
                    </div>
                    {isMandatoryUpdate && (
                      <span className="px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-black uppercase">
                        Required
                      </span>
                    )}
                  </div>

                  {updatingNow && (
                    <div className={`px-4 py-3 flex items-center gap-2.5 text-xs font-bold ${tp.accentText}`}>
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      <span>{updateStageLabel}</span>
                    </div>
                  )}
                </div>

                {feedback && (
                  <div
                    className={`w-full rounded-xl p-2.5 text-xs border flex flex-col gap-2 text-left ${
                      feedback.type === 'success'
                        ? tp.isDark
                          ? 'bg-emerald-950/70 border-emerald-700 text-emerald-200'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : feedback.type === 'warn'
                        ? tp.isDark
                          ? 'bg-amber-950/70 border-amber-700 text-amber-200'
                          : 'bg-amber-50 border-amber-300 text-amber-900'
                        : tp.isDark
                        ? 'bg-rose-950/70 border-rose-700 text-rose-200'
                        : 'bg-rose-50 border-rose-300 text-rose-900'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{feedback.text}</span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleUpdateNow}
                  disabled={updatingNow || checking}
                  className={`w-full py-3 px-6 rounded-full ${tp.primaryButtonGradient} hover:opacity-95 disabled:opacity-60 text-white font-black text-base tracking-wide shadow-lg flex items-center justify-center gap-2.5 active:scale-[0.99] transition cursor-pointer`}
                >
                  {updatingNow ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : (
                    <Download className="w-5 h-5" />
                  )}
                  <span>{updatingNow ? 'UPDATING IN BACKGROUND...' : 'UPDATE NOW'}</span>
                </button>
              </div>
            ) : (
              <div className="w-full space-y-3 pt-1">
                <div className={`w-full rounded-2xl ${tp.cardBg} border ${tp.cardBorder} p-4 shadow-xs space-y-2 text-center`}>
                  {checking ? (
                    <div className={`flex items-center justify-center gap-2 text-sm font-bold ${tp.accentText}`}>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Searching server for updates...</span>
                    </div>
                  ) : feedback?.type === 'error' ? (
                    <div className={`flex items-center justify-center gap-2 text-xs font-semibold ${tp.isDark ? 'text-rose-300' : 'text-rose-700'}`}>
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{feedback.text}</span>
                    </div>
                  ) : feedback?.type === 'warn' ? (
                    <div className={`flex items-center justify-center gap-2 text-xs font-semibold ${tp.isDark ? 'text-amber-300' : 'text-amber-800'}`}>
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{feedback.text}</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1">
                      <div className={`flex items-center gap-1.5 text-sm font-extrabold ${tp.isDark ? 'text-emerald-300' : 'text-[#067a32]'}`}>
                        <ShieldCheck className={`w-5 h-5 ${tp.isDark ? 'text-emerald-400' : 'text-[#16a34a]'}`} />
                        <span>You are up to date</span>
                      </div>
                      <p className={`text-xs ${tp.cardMuted}`}>
                        {feedback?.type === 'success' ? feedback.text : 'No updates pending.'}
                      </p>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleSearchUpdate()}
                  disabled={checking}
                  className={`w-full py-3 px-6 rounded-full ${tp.primaryButtonGradient} hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-sm tracking-wide shadow-md flex items-center justify-center gap-2 active:scale-[0.99] transition cursor-pointer`}
                >
                  <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                  <span>{checking ? 'SEARCHING FOR UPDATES...' : 'SEARCH FOR UPDATES'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Bottom Attribution */}
          <div className={`w-full flex items-center justify-center gap-2.5 pt-2 text-[11px] font-bold ${tp.accentText}`}>
            <span className={`h-px flex-1 ${tp.pillDivider}`} />
            <span className="whitespace-nowrap">
              Developed by <span className="font-black">NABZ TECHNOLOGIES</span>
            </span>
            <span className={`h-px flex-1 ${tp.pillDivider}`} />
          </div>
        </div>

        {/* Bottom Accent Wave Rim */}
        <div className={`h-2.5 ${tp.headerGradient} shrink-0`} />
      </div>
    </div>
  );
};
