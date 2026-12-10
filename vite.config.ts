import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import postcss from 'postcss';
import postcssCascadeLayers from '@csstools/postcss-cascade-layers';
import {transform as lightningTransform} from 'lightningcss';
import {defineConfig, Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function unwrapWhereSelectors(css: string): string {
  let out = css;
  while (true) {
    const idx = out.indexOf(':where(');
    if (idx === -1) break;
    let depth = 1;
    let i = idx + 7;
    while (i < out.length && depth > 0) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') depth--;
      i++;
    }
    if (depth !== 0) break;
    const inner = out.slice(idx + 7, i - 1);
    out = out.slice(0, idx) + inner + out.slice(i);
  }
  return out;
}

function parseColorToRgb(rawColor: string, varMap: Record<string, [number, number, number]>): [number, number, number] | null {
  const c = rawColor.trim();
  if (c.startsWith('var(')) {
    const varMatch = c.match(/^var\(\s*(--[a-z0-9-]+)\s*(?:,[^)]+)?\)$/i);
    if (varMatch && varMap[varMatch[1]]) {
      return varMap[varMatch[1]];
    }
    return null;
  }
  const hexMatch = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgbMatch = c.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    return [Math.round(Number(rgbMatch[1])), Math.round(Number(rgbMatch[2])), Math.round(Number(rgbMatch[3]))];
  }
  const lower = c.toLowerCase();
  if (lower === 'white') return [255, 255, 255];
  if (lower === 'black') return [0, 0, 0];
  return null;
}

function processBalancedSupportsBlocks(
  css: string,
  headerRegex: RegExp,
  mode: 'strip' | 'unwrap'
): string {
  let out = css;
  let searchFrom = 0;
  while (true) {
    headerRegex.lastIndex = searchFrom;
    const match = headerRegex.exec(out);
    if (!match) break;
    const startIdx = match.index;
    const openBraceIdx = startIdx + match[0].length - 1;
    let depth = 1;
    let i = openBraceIdx + 1;
    while (i < out.length && depth > 0) {
      if (out[i] === '{') depth++;
      else if (out[i] === '}') depth--;
      i++;
    }
    if (depth !== 0) break;
    const inner = out.slice(openBraceIdx + 1, i - 1);
    const replacement = mode === 'strip' ? '' : inner;
    out = out.slice(0, startIdx) + replacement + out.slice(i);
    searchFrom = startIdx;
  }
  return out;
}

function normalizeLegacyDeviceCss(css: string): string {
  let out = css;

  // 1. Collect all resolved hex/rgb --color-* palette variables before removing @supports blocks
  const varMap: Record<string, [number, number, number]> = {
    '--color-white': [255, 255, 255],
    '--color-black': [0, 0, 0],
  };
  const varDefRegex = /(--color-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6}|rgba?\([^)]+\))/g;
  let vm: RegExpExecArray | null;
  while ((vm = varDefRegex.exec(out)) !== null) {
    const rgb = parseColorToRgb(vm[2], varMap);
    if (rgb) varMap[vm[1]] = rgb;
  }

  // 2. Remove @supports (color:lab(...)) overrides because Chrome 61 sRGB rules precede them
  out = processBalancedSupportsBlocks(out, /@supports\s*\(\s*color:\s*lab\([^)]*\)\s*\)\s*\{/g, 'strip');

  // 3. Unwrap @supports (color:color-mix(...)) and replace color-mix(...) with exact rgba(...)
  out = processBalancedSupportsBlocks(out, /@supports\s*\(\s*color:\s*color-mix\([^)]*\)\s*\)\s*\{/g, 'unwrap');

  // Resolve nested or top-level color-mix(in <space>, <color> [<pct>%], transparent)
  out = out.replace(
    /color-mix\(\s*in\s+(?:oklab|oklch|srgb|lab)\s*,\s*((?:var\([^)]+\)|#[0-9a-fA-F]{3,6}|rgba?\([^)]+\)|[a-zA-Z]+))\s*([\d.]+%)?\s*,\s*transparent\s*\)/gi,
    (_full, colorExpr: string, pctStr?: string) => {
      if (colorExpr.trim().toLowerCase() === 'currentcolor') {
        return 'currentColor';
      }
      const rgb = parseColorToRgb(colorExpr, varMap);
      if (!rgb) return colorExpr.trim();
      const pct = pctStr ? parseFloat(pctStr) : 100;
      const alpha = Math.max(0, Math.min(1, pct / 100));
      if (alpha >= 1) return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      const alphaFmt = Number(alpha.toFixed(4)).toString().replace(/^0\./, '.');
      return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alphaFmt})`;
    }
  );

  // 4. Strip CSS Color 4 gradient interpolation spaces (e.g. "--tw-gradient-position:to right in oklab")
  out = out.replace(/\s+in\s+(?:oklab|oklch|srgb|hsl|lab|lch)(?=[;\s,})])/gi, '');

  // 5. Fallback defaults for browsers without CSS @property support (Android 8/9/10 WebViews)
  out +=
    '*,:before,:after{--tw-border-style:solid;--tw-gradient-position:initial;--tw-gradient-from:transparent;--tw-gradient-via:transparent;--tw-gradient-to:transparent;--tw-gradient-stops:initial;--tw-gradient-via-stops:initial;--tw-gradient-from-position:0%;--tw-gradient-via-position:50%;--tw-gradient-to-position:100%;--tw-shadow:0 0 transparent;--tw-inset-shadow:0 0 transparent;--tw-ring-shadow:0 0 transparent;--tw-inset-ring-shadow:0 0 transparent;--tw-outline-style:solid}';

  return out;
}

// Flatten CSS @layer, :where(), oklch/oklab/color-mix, and modern selectors for Android 8.0+ WebView compatibility
const cssLegacyCompatPlugin: Plugin = {
  name: 'nabz-css-chrome61-compat',
  enforce: 'post',
  apply: 'build',
  async generateBundle(_options, bundle) {
    for (const [fileName, asset] of Object.entries(bundle)) {
      if (fileName.endsWith('.css') && asset.type === 'asset') {
        const rawCss = typeof asset.source === 'string'
          ? asset.source
          : Buffer.from(asset.source).toString('utf8');
        const layerResult = await postcss([postcssCascadeLayers()]).process(rawCss, {from: undefined});
        let compatCss = unwrapWhereSelectors(layerResult.css);
        compatCss = compatCss.replace(
          /\.group-hover\\:scale-105:is\(\.group:hover \*\)/g,
          '.group:hover .group-hover\\:scale-105'
        );
        const transformed = lightningTransform({
          filename: fileName,
          code: Buffer.from(compatCss, 'utf8'),
          minify: true,
          targets: {chrome: 61 << 16},
        });
        asset.source = normalizeLegacyDeviceCss(Buffer.from(transformed.code).toString('utf8'));
      }
    }
  },
};

// Guard against plugins attempting to call server.ws.send when HMR is disabled in AI Studio
const wsGuardPlugin: Plugin = {
  name: 'vite-ws-guard',
  configureServer(server) {
    if (!server.ws) {
      server.ws = {
        send: () => {},
        on: () => {},
        off: () => {},
        close: () => {},
        clients: new Set(),
      } as any;
    }
  },
};

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      wsGuardPlugin,
      react(),
      tailwindcss(),
      cssLegacyCompatPlugin,
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallbackDenylist: [/^\/api\//, /^\/updates\//],
        },
        manifest: {
          id: '/',
          name: 'NABZ TUNNEL VPN Cross-Platform',
          short_name: 'NABZ VPN',
          description: 'NABZ TUNNEL VPN Android VpnService & Encrypted DNS (DoH/DoT) client by Nabz Technologies.',
          theme_color: '#ab1d96',
          background_color: '#0d0d12',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    build: {
      target: ['es2015', 'chrome61'],
      cssTarget: 'chrome61',
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
    },
  };
});
