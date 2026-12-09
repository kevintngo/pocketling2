import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { DEFAULT_SETTINGS } from './src/catalog';
import { CHARMS } from './src/contract';

const PUBLIC = new URL('./public/', import.meta.url);
const ZIPPED = /\.(js|css|json|glb|svg|html)$/;

function loadManifest(): Plugin {
  const sizes = (name: string, bytes: Uint8Array | string) => {
    const buf = typeof bytes === 'string' ? Buffer.from(bytes) : Buffer.from(bytes);
    return [name, buf.length, ZIPPED.test(name) ? gzipSync(buf, { level: 6 }).length : buf.length] as const;
  };
  const publicFile = (path: string) => sizes(path, readFileSync(new URL(path, PUBLIC)));
  return {
    name: 'pocketling-load-manifest',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!/(^|\/)index\.html$/.test(ctx.path)) return html;
        const files: (readonly [string, number, number, number])[] = [];
        for (const [name, out] of Object.entries(ctx.bundle ?? {})) {
          if (out.type === 'chunk' && out.isEntry) files.push([...sizes(name, out.code), 0]);
          else if (out.type === 'asset' && name.endsWith('.css')) files.push([...sizes(name, out.source), 0]);
        }
        for (const path of ['assets/pocketling.glb', 'assets/scenes/scenes.json']) files.push([...publicFile(path), 1]);
        const doc = JSON.parse(readFileSync(new URL('assets/scenes/scenes.json', PUBLIC), 'utf8')) as { scenes: { id: string; files: { day: string; night: string } }[] };
        const scenes = Object.fromEntries(doc.scenes.map((s) => [s.id, [s.files.day, s.files.night].map((f) => publicFile(`assets/scenes/${f}`))]));
        const manifest = JSON.stringify({ files, scenes, scene: DEFAULT_SETTINGS.scene, charms: publicFile('assets/charms.json') });
        if (!html.includes('__LOAD__')) throw new Error('index.html lost its __LOAD__ manifest slot');
        const listed = /const CHARMS = (\[[^\]]*\]);/.exec(html)?.[1].replace(/'/g, '"');
        if (!listed || JSON.stringify(JSON.parse(listed)) !== JSON.stringify(CHARMS)) throw new Error('the charm list in index.html no longer matches CHARMS in src/contract.ts');
        if (JSON.stringify(DEFAULT_SETTINGS.charms) !== JSON.stringify(['strawberry', null, null])) throw new Error('the default charms changed; update the loader hang box in index.html');
        return html
          .replace('__LOAD__', () => manifest)
          .replace(/<link rel="stylesheet"( crossorigin)? href="([^"]+)">/g, '<link rel="preload" as="style"$1 href="$2" onload="this.onload=null;this.rel=\'stylesheet\'">');
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [loadManifest()],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  server: { host: '127.0.0.1' },
});
