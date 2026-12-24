import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

let outDir = 'dist';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION ?? pkg.version) },
  plugins: [
    { name: 'remember-out-dir', configResolved: (c) => { outDir = resolve(c.root, c.build.outDir); } },
    preact(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        // For a few seconds after a release the host can serve old and new files together.
        // With a fingerprint on each file, a mixed release fails to install and is retried
        // later, instead of being saved as if it were complete.
        manifestTransforms: [(entries) => ({
          manifest: entries.map((e) => ({
            ...e, integrity: `sha384-${createHash('sha384').update(readFileSync(resolve(outDir, e.url))).digest('base64')}`,
          })),
        })],
        navigateFallbackDenylist: [/^\/api\//, /^\/\.well-known\//],
      },
      manifest: {
        id: '/',
        name: 'Rowdy Jacks',
        short_name: 'Rowdy Jacks',
        description: 'Five in a row with cards and chips, live with your family.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f6c02d',
        theme_color: '#f6c02d',
        categories: ['games'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
