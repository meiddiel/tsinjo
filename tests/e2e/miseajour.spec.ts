import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ajouterDepense, pret } from '../outils/navigateur';

let dossier: string;
let serveur: ChildProcess;
test.beforeEach(async () => {
  dossier = mkdtempSync(join(tmpdir(), 'suivi-'));
  cpSync('dist', dossier, { recursive: true });
  serveur = spawn('node', ['scripts/serveur-pages.mjs'], { env: { ...process.env, PORT: '4174', DEPOT: 'Tsinjo', DOSSIER: dossier } });
  await new Promise((ok) => serveur.stdout!.once('data', ok));
});
test.afterEach(() => {
  serveur.kill();
  rmSync(dossier, { recursive: true });
});

test('nouvelle version : proposée, activée sur demande, données conservées', async ({ page }) => {
  const url = 'http://localhost:4174/Tsinjo/';
  await page.goto(url);
  await page.getByRole('button', { name: /données fictives/ }).click();
  await ajouterDepense(page, '4321', 'Alimentation', 'Espèces', 'avant mise à jour');
  await pret(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  const index = join(dossier, 'index.html');
  writeFileSync(index, readFileSync(index, 'utf8').replace('<html lang="fr">', '<html lang="fr" data-version="2">'));
  const sw = join(dossier, 'sw.js');
  writeFileSync(sw, readFileSync(sw, 'utf8').replace(/(PREFIXE \+ ")[0-9a-f]+/, '$1version2'));

  await page.reload();
  const bouton = page.getByRole('button', { name: 'Mettre à jour' });
  await expect(bouton).toBeVisible();
  expect(await page.locator('html').getAttribute('data-version')).toBeNull();
  await bouton.click();
  await expect(page.locator('html')).toHaveAttribute('data-version', '2');
  await expect(page.getByText('avant mise à jour')).toBeVisible();
  expect(await page.evaluate(() => caches.keys())).toHaveLength(1);
});
