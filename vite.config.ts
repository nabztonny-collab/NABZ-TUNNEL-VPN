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

// Flatten CSS @layer, :where(), oklch/oklab, and modern selectors for Android 8.0 (Chrome 61 WebView) compatibility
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
        asset.source = Buffer.from(transformed.code).toString('utf8');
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
        manifest: {
          id: '/',
          name: 'NABZ TUNNEL VPN Cross-Platform',
          short_name: 'NABZ VPN',
          description: 'NABZ TUNNEL VPN Android VpnService & Encrypted DNS (DoH/DoT) client by Nabz Technologies.',
          theme_color: '#d9008f',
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
