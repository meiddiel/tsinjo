import type { BrowserContext, Page } from '@playwright/test';
import { FauxGoogle } from './faux-google';

export interface Connexion { mode: 'ok' | 'refus' | 'ferme' | 'sans-portee' }

/** Branche le navigateur sur le simulateur ; la bibliothèque de connexion Google est elle aussi simulée. */
export async function brancher(contexte: BrowserContext, google = new FauxGoogle()) {
  const connexion: Connexion = { mode: 'ok' };
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  await contexte.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({
    contentType: 'text/javascript',
    body: `window.google={accounts:{oauth2:{revoke:(j,f)=>f(),initTokenClient:(c)=>({requestAccessToken:()=>fetch('https://accounts.google.com/simulation').then(r=>r.json()).then(r=>r.type?c.error_callback(r):c.callback(r))})}}}`,
  }));
  await contexte.route('https://accounts.google.com/simulation', (r) => r.fulfill({
    headers: cors,
    json: { ok: { access_token: google.jetonValide, expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive.file' }, refus: { error: 'access_denied' }, ferme: { type: 'popup_closed' }, 'sans-portee': { access_token: 'x', scope: '' } }[connexion.mode],
  }));
  await contexte.route(/https:\/\/(sheets|www)\.googleapis\.com\//, async (r) => {
    const q = r.request();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    try {
      const rep = await google.fetch(q.url(), { method: q.method(), headers: q.headers(), ...(q.postData() ? { body: q.postData()! } : {}) });
      return await r.fulfill({ status: rep.status, headers: { ...cors, 'Content-Type': 'application/json' }, body: await rep.text() });
    } catch {
      return r.abort();
    }
  });
  return { google, connexion };
}

export async function installerApplication(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await page.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await page.getByRole('button', { name: 'Créer un nouveau tableur privé' }).click();
  await page.getByLabel('Solde actuel — Espèces').fill('50000');
  await page.getByLabel('MVola').check();
  await page.getByLabel('Solde actuel — MVola').fill('500000');
  await page.getByRole('button', { name: 'Commencer la saisie' }).click();
  await page.getByText('À jour', { exact: true }).waitFor();
}
export const pret = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; });

export async function ajouterDepense(page: Page, montant: string, categorie = 'Alimentation', compte = 'Espèces', note = '') {
  await page.getByRole('link', { name: '+ Dépense', exact: true }).click();
  await page.getByLabel('Montant').fill(montant);
  await page.getByRole('radio', { name: categorie, exact: true }).check();
  await page.getByRole('group', { name: 'Payé avec' }).getByRole('radio', { name: compte }).check();
  if (note) await page.getByLabel('Note (facultatif)').fill(note);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('heading', { name: 'Argent actuel' }).waitFor();
}
