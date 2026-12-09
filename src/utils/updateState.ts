import type { UpdateManifest } from '../types/vpn';

export const WELCOME_ACK_STORAGE_KEY = 'nabz_welcome_dismissed_version_v1';
export const DISMISSED_UPDATE_KEY_STORAGE_KEY = 'nabz_dismissed_update_key_v1';
export const APPLIED_BUNDLE_SHA_STORAGE_KEY = 'nabz_applied_bundle_sha256_v1';
export const APPLIED_RELEASE_CODE_STORAGE_KEY = 'nabz_applied_release_code_v1';
export const APPLIED_RELEASE_VERSION_STORAGE_KEY = 'nabz_applied_release_version_v1';
export const OFFLINE_UPDATE_ERROR_MESSAGE =
  'Failed to check for updates. Make sure you have internet connection.';

export function isOfflineOrNetworkError(errOrMessage: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const raw =
    typeof errOrMessage === 'string'
      ? errOrMessage
      : (errOrMessage as any)?.message || String(errOrMessage || '');
  return /offline|internet connection|failed to fetch|networkerror|network request failed|load failed|unknownhost|unable to resolve host|no address associated with hostname|enotfound|enetunreach|econnrefused|econnreset|etimedout|sockettimeout|timeout|timed out|unable to reach|update server unavailable/i.test(
    raw
  );
}

export function buildWelcomeVersionKey(
  installedVersionCode: number | string,
  versionName: string
): string {
  const code = Number(installedVersionCode) || 0;
  const ver = String(versionName || '').trim() || '0.0.0';
  return `${code}:${ver}`;
}

export function shouldShowWelcomePopup(
  dismissedKey: string | null | undefined,
  currentKey: string
): boolean {
  const cleanDismissed = String(dismissedKey || '').trim();
  const cleanCurrent = String(currentKey || '').trim();
  if (!cleanCurrent) return false;
  return cleanDismissed !== cleanCurrent;
}

export function getUpdateReleaseKey(
  manifest: Pick<UpdateManifest, 'latestVersionCode' | 'configVersion' | 'configBundle'> | null | undefined
): string {
  if (!manifest) return '';
  const code = Number(manifest.latestVersionCode) || 0;
  const cfgVer = String(manifest.configVersion || '').trim();
  const bundleSha = String(manifest.configBundle?.bundleSha256 || '')
    .trim()
    .toLowerCase();
  return `${code}:${cfgVer}:${bundleSha}`;
}

export function shouldShowUpdateBanner(params: {
  hasUpdateAvailable: boolean;
  mandatory: boolean;
  dismissedUpdateKey: string | null | undefined;
  manifest: Pick<UpdateManifest, 'latestVersionCode' | 'configVersion' | 'configBundle'> | null | undefined;
}): boolean {
  if (!params.hasUpdateAvailable || !params.manifest) return false;
  if (params.mandatory) return true;
  const currentKey = getUpdateReleaseKey(params.manifest);
  if (!currentKey) return true;
  return String(params.dismissedUpdateKey || '').trim() !== currentKey;
}
