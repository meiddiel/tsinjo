// Imite GitHub Pages en local : sous-dossier /<depot>/, redirection sans « / » final, vrai 404 (pas de repli SPA).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const prefixe = `/${process.env.DEPOT ?? 'suivi-depenses'}`;
const racine = process.env.DOSSIER ?? 'dist';
const port = Number(process.env.PORT ?? 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

createServer(async (req, res) => {
  const chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (chemin === prefixe) return res.writeHead(301, { Location: `${prefixe}/` }).end();
  try {
    if (!chemin.startsWith(`${prefixe}/`)) throw new Error('hors site');
    let f = join(racine, normalize(chemin.slice(prefixe.length)));
    if ((await stat(f)).isDirectory()) f = join(f, 'index.html');
    const corps = await readFile(f);
    res.writeHead(200, { 'Content-Type': types[extname(f)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=600' }).end(corps);
  } catch {
    res.writeHead(404, { 'Content-Type': types['.html'] }).end(await readFile(join(racine, '404.html')).catch(() => '404'));
  }
}).listen(port, () => console.log(`http://localhost:${port}${prefixe}/`));
