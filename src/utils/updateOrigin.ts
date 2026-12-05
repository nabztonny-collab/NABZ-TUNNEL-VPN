const FALLBACK_UPDATE_ORIGIN =
  'https://ais-pre-unxaxkfjnh3ufcbpihxsnu-717842330749.europe-west2.run.app';

function isPrivateOrReservedIpv4Literal(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const octets = m.slice(1).map((x) => Number(x));
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function validateUpdateOriginInput(
  raw: string
): { ok: true; origin: string } | { ok: false; error: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { ok: true, origin: '' };
  }
  const withScheme = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: 'Enter a valid HTTPS server URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Update Server URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials are not allowed in Update Server URL.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.includes(':') ||
    isPrivateOrReservedIpv4Literal(host)
  ) {
    return { ok: false, error: 'Local or private addresses cannot be used as an update server.' };
  }
  const port = parsed.port ? Number(parsed.port) : 443;
  if (!Number.isInteger(port) || (port !== 443 && (port < 1024 || port > 65535))) {
    return { ok: false, error: 'Invalid HTTPS port.' };
  }
  return { ok: true, origin: parsed.origin };
}

function readConfiguredUpdateOrigin(): string {
  try {
    const raw = String((import.meta as any).env?.VITE_UPDATE_ORIGIN || '').trim();
    const check = validateUpdateOriginInput(raw);
    if (check.ok && check.origin) return check.origin;
  } catch {}
  return '';
}

export const DEFAULT_UPDATE_ORIGIN = readConfiguredUpdateOrigin() || FALLBACK_UPDATE_ORIGIN;

export function isNativeAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    typeof (window as any).AndroidVpn !== 'undefined' ||
    window.location.protocol === 'file:' ||
    window.location.hostname === 'appassets.nabz.local'
  );
}

export function getEffectiveUpdateOrigin(): string {
  if (typeof window === 'undefined') return DEFAULT_UPDATE_ORIGIN;
  if (isNativeAndroidRuntime()) {
    try {
      const bridge = (window as any).AndroidVpn;
      if (typeof bridge?.getUpdateServerUrl === 'function') {
        const nativeVal = String(bridge.getUpdateServerUrl() || '').trim();
        const check = validateUpdateOriginInput(nativeVal);
        if (check.ok && check.origin) return check.origin;
      }
    } catch {}
    return DEFAULT_UPDATE_ORIGIN;
  }
  return readConfiguredUpdateOrigin() || window.location.origin;
}
