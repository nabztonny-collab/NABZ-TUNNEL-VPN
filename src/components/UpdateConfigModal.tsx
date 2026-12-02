import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Home,
  RefreshCw,
  Smartphone,
  CloudDownload,
  Megaphone,
  CheckCircle2,
  Download,
  AlertCircle,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type { ConfigBundlePayload, UpdateManifest } from '../types/vpn';
import { validateConfigBundleBrowser } from '../utils/configValidation';

interface UpdateConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentVersion: string;
  onUpdateSuccess: (newVersion: string) => void;
  onApplyConfigBundle?: (bundle: ConfigBundlePayload) => void;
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

const SHARED_APP_ORIGIN = 'https://ais-pre-unxaxkfjnh3ufcbpihxsnu-717842330749.europe-west2.run.app';
const WEB_DEFAULT_VERSION_CODE = 190074;
const WEB_DEFAULT_VERSION_NAME = '19.0.71';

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
  onUpdateSuccess,
  onApplyConfigBundle,
  initialManifest = null,
  onManifestUpdated,
}) => {
  const [checking, setChecking] = useState(false);
  const [updatingNow, setUpdatingNow] = useState(false);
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
  const isNativeApk =
    typeof bridge !== 'undefined' ||
    (typeof window !== 'undefined' &&
      (window.location.hostname === 'appassets.nabz.local' || window.location.protocol === 'file:'));

  const remoteOrigin = isNativeApk
    ? SHARED_APP_ORIGIN
    : typeof window !== 'undefined'
    ? window.location.origin
    : SHARED_APP_ORIGIN;

  useEffect(() => {
    if (initialManifest) {
      setManifest(initialManifest);
    }
  }, [initialManifest]);

  const refreshInstalledInfo = (): InstalledAppInfo => {
    let next: InstalledAppInfo = {
      versionName: WEB_DEFAULT_VERSION_NAME,
      versionCode: WEB_DEFAULT_VERSION_CODE,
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
          lastConfigUpdatedAt: parsed.lastConfigUpdatedAt ? String(parsed.lastConfigUpdatedAt) : undefined,
          lastApkUpdatedAt: parsed.lastApkUpdatedAt ? String(parsed.lastApkUpdatedAt) : undefined,
        };
        setInstalledInfo(next);
      }
    } catch {}
    return next;
  };

  const handleSearchUpdate = async () => {
    setChecking(true);
    setFeedback(null);

    try {
      const currentInstalled = refreshInstalledInfo();
      if (isNativeApk && typeof bridge?.checkForUpdates === 'function') {
        const res = await new Promise<any>((resolve, reject) => {
          const prev = (window as any).onUpdateManifestResult;
          const timer = setTimeout(() => {
            (window as any).onUpdateManifestResult = prev;
            reject(new Error('Update check timed out. Check your internet connection.'));
          }, 12000);

          (window as any).onUpdateManifestResult = (payload: any) => {
            clearTimeout(timer);
            (window as any).onUpdateManifestResult = prev;
            resolve(payload);
          };

          bridge.checkForUpdates(remoteOrigin);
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
        const endpoint = isNativeApk
          ? `${SHARED_APP_ORIGIN}/api/updates/manifest`
          : '/api/updates/manifest';
        const r = await fetch(endpoint, { cache: 'no-store' });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || `Server error HTTP ${r.status}`);
        const m = data as UpdateManifest;
        setManifest(m);
        onManifestUpdated?.(m, currentInstalled.versionCode, currentInstalled.versionName);
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Unable to connect to the update server right now.',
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

  const hasApkUpdate = Boolean(
    manifest && manifest.latestVersionCode > (installedInfo.versionCode || WEB_DEFAULT_VERSION_CODE)
  );
  const hasConfigUpdate = Boolean(
    manifest && compareVersions(manifest.configVersion, currentVersion) > 0
  );
  const hasUpdateFound = Boolean(hasApkUpdate || hasConfigUpdate);

  const handleUpdateNow = async () => {
    if (!manifest) return;
    setUpdatingNow(true);
    setFeedback(null);
    setApkProgressPct(0);
    setApkTransferredBytes(0);
    setApkTotalBytes(manifest.apkSizeBytes || 0);

    try {
      // 1. Automatically apply verified configuration update if newer config exists
      if (hasConfigUpdate) {
        if (isNativeApk && typeof bridge?.downloadAndApplyConfig === 'function') {
          const result = await new Promise<any>((resolve, reject) => {
            const prev = (window as any).onConfigUpdateResult;
            const timer = setTimeout(() => {
              (window as any).onConfigUpdateResult = prev;
              reject(new Error('Configuration download timed out'));
            }, 12000);
            (window as any).onConfigUpdateResult = (payload: any) => {
              clearTimeout(timer);
              (window as any).onConfigUpdateResult = prev;
              resolve(payload);
            };
            bridge.downloadAndApplyConfig(remoteOrigin);
          });

          if (!result?.ok || !result.configBundle) {
            throw new Error(result?.error || 'Configuration verification failed');
          }
          const verified = await validateConfigBundleBrowser(result.configBundle);
          if (!verified.ok) throw new Error(verified.error);
          onApplyConfigBundle?.(verified.bundle);
          onUpdateSuccess(verified.bundle.version);
        } else if (manifest.configBundle) {
          const verified = await validateConfigBundleBrowser(manifest.configBundle);
          if (!verified.ok) throw new Error(verified.error);
          try {
            localStorage.setItem('nabz_active_config_v1', JSON.stringify(verified.bundle));
            localStorage.setItem('nabz_config_updated_at', new Date().toISOString());
          } catch {}
          onApplyConfigBundle?.(verified.bundle);
          onUpdateSuccess(verified.bundle.version);
        }
      }

      // 2. Automatically download, verify SHA-256 + signing cert, and launch Android installer if APK update exists
      if (hasApkUpdate) {
        if (isNativeApk && typeof bridge?.downloadAndInstallApk === 'function') {
          const apkPath = manifest.apkUrl || '/api/download/apk';
          const fullApkUrl = apkPath.startsWith('https://') ? apkPath : `${remoteOrigin}${apkPath}`;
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
              text: 'Update verified! Enable "Allow from this source" in Settings, then tap UPDATE NOW to finish installing.',
            });
            return;
          }

          setApkProgressPct(100);
          refreshInstalledInfo();
          setFeedback({
            type: 'success',
            text: `Update v${manifest.latestVersion} verified and installer launched automatically.`,
          });
          return;
        }

        const link = document.createElement('a');
        link.href = `${remoteOrigin}${manifest.apkUrl || '/api/download/apk'}`;
        link.download = `nabz-tunnel-vpn-v${manifest.latestVersion}.apk`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setApkProgressPct(100);
        setFeedback({
          type: 'success',
          text: `Downloading signed update package v${manifest.latestVersion}...`,
        });
        return;
      }

      setFeedback({
        type: 'success',
        text: `Updated successfully to configuration v${manifest.configVersion}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Update installation failed; previous files preserved.',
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

  const latestLabel = manifest
    ? hasApkUpdate
      ? `v${manifest.latestVersion}`
      : hasConfigUpdate
      ? `v${manifest.configVersion}`
      : `v${manifest.latestVersion}`
    : checking
    ? 'Checking...'
    : '--';

  const whatsNewNotes =
    manifest?.releaseNotes && manifest.releaseNotes.length > 0
      ? manifest.releaseNotes
      : [
          'Improved VPN connection stability.',
          'Better performance.',
          'Bug fixes and enhancements.',
        ];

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
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="p-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition cursor-pointer"
          >
            <ArrowLeft className="w-6 h-6 text-white" />
          </button>

          <h2 className="text-lg font-extrabold tracking-wide uppercase">NABZ TUNNEL VPN</h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Home"
            className="p-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition cursor-pointer"
          >
            <Home className="w-6 h-6 text-white" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4 flex flex-col items-center justify-between gap-3 relative z-10">
          <div className="w-full flex flex-col items-center text-center space-y-2.5">
            {/* Circular White-Bordered NABZ Emblem */}
            <div className="w-24 h-24 rounded-full bg-white border-[3px] border-white ring-2 ring-blue-300/70 shadow-lg overflow-hidden shrink-0">
              <img
                src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
                alt="NABZ TUNNEL VPN"
                className="w-full h-full object-cover"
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
              <p className="text-xs font-medium text-[#3b4e7a] leading-snug">
                Get the latest improvements and bug fixes.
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
                    Latest Version
                  </span>
                  <span className="text-base font-black text-[#0b1f51] tabular-nums">
                    {latestLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* CONDITIONAL: ONLY appear once background/online search finds an update */}
            {hasUpdateFound && manifest ? (
              <div className="w-full space-y-3 pt-0.5">
                <div className="w-full rounded-2xl bg-white border-2 border-[#7eb2ff] shadow-md overflow-hidden">
                  <div className="bg-gradient-to-r from-[#0073e6] via-[#0250bf] to-[#043696] text-white px-4 py-2 flex items-center justify-center gap-2">
                    <Megaphone className="w-5 h-5 text-white -rotate-12" />
                    <span className="text-base font-extrabold tracking-wide">
                      New Update Available!
                    </span>
                  </div>

                  <div className="p-3.5 space-y-2.5 text-left">
                    <div className="text-center text-base font-extrabold text-[#0b1f51]">
                      Version{' '}
                      <span className="text-[#0254c7]">
                        v{hasApkUpdate ? manifest.latestVersion : manifest.configVersion}
                      </span>{' '}
                      is ready.
                    </div>

                    <div>
                      <span className="inline-block px-3 py-0.5 rounded-full bg-[#0652dd] text-white text-xs font-extrabold">
                        What&apos;s New:
                      </span>
                    </div>

                    <ul className="space-y-1.5 text-xs font-semibold text-[#1e293b]">
                      {whatsNewNotes.map((note, idx) => (
                        <li key={idx} className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[#16a34a] shrink-0 fill-[#16a34a]/15" />
                          <span>{note}</span>
                        </li>
                      ))}
                    </ul>

                    {updatingNow && hasApkUpdate && (
                      <div className="pt-1 space-y-1">
                        <div className="flex justify-between text-[11px] font-mono text-slate-600">
                          <span>Downloading &amp; verifying package...</span>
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
                        ? `INSTALLING UPDATE (${apkProgressPct}%)`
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
                  ) : (
                    <div className="flex flex-col items-center gap-1">
                      <div className="flex items-center gap-1.5 text-sm font-extrabold text-[#067a32]">
                        <ShieldCheck className="w-5 h-5 text-[#16a34a]" />
                        <span>You are up to date</span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {feedback?.type === 'success'
                          ? feedback.text
                          : `Config v${currentVersion} • App v${installedInfo.versionName} is verified and current.`}
                      </p>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSearchUpdate}
                  disabled={checking}
                  className="w-full py-3 px-6 rounded-full bg-gradient-to-r from-[#006be6] via-[#0450c8] to-[#003a9e] hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-sm tracking-wide shadow-md flex items-center justify-center gap-2 active:scale-[0.99] transition cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                  <span>{checking ? 'SEARCHING FOR UPDATES...' : 'SEARCH FOR UPDATES'}</span>
                </button>
              </div>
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
