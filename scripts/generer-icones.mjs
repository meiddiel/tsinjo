// Génère les icônes PNG avec Chromium (Playwright). À relancer seulement si le dessin change.
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const dessin = (echelle, fond) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${fond}
<g transform="translate(50 50) scale(${echelle}) translate(-50 -50)">
<rect x="16" y="28" width="68" height="48" rx="9" fill="#fff"/>
<path d="M16 42h68" stroke="#0b5d50" stroke-width="5"/>
<rect x="60" y="51" width="24" height="14" rx="7" fill="#f2b441"/>
<path d="M26 58h20M36 48v20" stroke="#0b5d50" stroke-width="6" stroke-linecap="round" transform="translate(0 1.5)"/></g></svg>`;
const plein = '<rect width="100" height="100" fill="#0b5d50"/>';
const arrondi = '<rect width="100" height="100" rx="22" fill="#0b5d50"/>';

const nav = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await nav.newPage();
for (const [nom, taille, svg] of [
  ['icone-192', 192, dessin(0.95, arrondi)], ['icone-512', 512, dessin(0.95, arrondi)],
  // Zone sûre d'une icône maskable : cercle central de 80 %.
  ['maskable-192', 192, dessin(0.72, plein)], ['maskable-512', 512, dessin(0.72, plein)],
]) {
  await page.setViewportSize({ width: taille, height: taille });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await page.screenshot({ path: fileURLToPath(new URL(`../public/icones/${nom}.png`, import.meta.url)), omitBackground: true });
}
await nav.close();
console.log('Icônes générées.');
