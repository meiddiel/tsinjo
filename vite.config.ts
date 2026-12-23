import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import ts from 'typescript';
import { defineConfig, type Plugin } from 'vite';

/**
 * Chemin de base RELATIF : le même build fonctionne sous https://<pseudo>.github.io/<depot>/, à la
 * racine ou en local, sans configuration. Possible car la navigation utilise « #/… » : l'URL du
 * document ne change jamais. BASE_PATH permet d'imposer un chemin absolu si besoin.
 */
const base = process.env.BASE_PATH || './';

const CSP = [
  "default-src 'none'",
  "script-src 'self' https://accounts.google.com https://apis.google.com",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com",
  "img-src 'self' data: https://*.gstatic.com https://*.googleusercontent.com",
  "font-src 'self'",
  "connect-src 'self' https://sheets.googleapis.com https://www.googleapis.com https://accounts.google.com https://oauth2.googleapis.com",
  'frame-src https://accounts.google.com https://docs.google.com',
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const parcourir = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? parcourir(join(d, f.name)) : [join(d, f.name)]));

/** Ajoute la politique de sécurité et compile sw.js avec la liste exacte des fichiers à garder hors ligne. */
function pwa(): Plugin {
  return {
    name: 'pwa-suivi-depenses',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const hash = createHash('sha256');
        const publics = parcourir('public').map((f) => relative('public', f).replaceAll('\\', '/')).filter((f) => f !== '404.html');
        const fichiers = [...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map')), ...publics].sort();
        for (const f of Object.keys(bundle).sort()) {
          const x = bundle[f]!;
          hash.update(f).update(x.type === 'chunk' ? x.code : x.source);
        }
        for (const f of publics) hash.update(f).update(readFileSync(join('public', f)));
        const source = readFileSync('src/pwa/sw.ts', 'utf8');
        hash.update(source);
        const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, removeComments: true } }).outputText
          .replaceAll('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 16)))
          .replaceAll('__FICHIERS__', JSON.stringify(['./', ...fichiers]));
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: js });
      },
    },
  };
}

export default defineConfig({ base, plugins: [react(), pwa()], build: { target: 'es2022', sourcemap: false } });
