// 렌더러 번들링 + 정적 파일 복사 → out/
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'out');
const nm = join(root, 'node_modules');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const empty = join(root, 'renderer', 'shims', 'empty.js');
await build({
  entryPoints: [join(root, 'renderer', 'app.js')],
  bundle: true,
  splitting: true,
  format: 'esm',
  outdir: out,
  chunkNames: 'chunks/[name]-[hash]',
  platform: 'browser',
  target: ['chrome130'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  alias: { fs: empty, crypto: empty, stream: empty, path: empty },
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  loader: { '.png': 'dataurl', '.svg': 'dataurl', '.gif': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
  logLevel: 'warning',
});

copyFileSync(join(root, 'renderer', 'index.html'), join(out, 'index.html'));
if (existsSync(join(root, 'build', 'icon.png'))) copyFileSync(join(root, 'build', 'icon.png'), join(out, 'icon.png'));

const pdfjs = join(nm, 'pdfjs-dist');
const pdfOut = join(out, 'pdfjs');
mkdirSync(pdfOut, { recursive: true });
copyFileSync(join(pdfjs, 'build', 'pdf.worker.min.mjs'), join(pdfOut, 'pdf.worker.min.mjs'));
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  if (existsSync(join(pdfjs, d))) cpSync(join(pdfjs, d), join(pdfOut, d), { recursive: true });
}
console.log('renderer built →', out);
