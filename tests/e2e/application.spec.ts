import { expect, test, type Page } from '@playwright/test';
import { ajouterDepense, brancher, installerApplication, pret } from '../outils/navigateur';
import { erreurGoogle } from '../outils/faux-google';

const texte = async (page: Page, sel: string) => (await page.locator(sel).innerText()).replace(/[\u202f\u00a0]/g, ' ');
const total = (page: Page) => texte(page, 'section[aria-labelledby=t-argent] .chiffre-cle strong');
let erreurs: string[] = [];
test.beforeEach(({ page }) => {
  erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET|ERR_FAILED|status of 40[13]/.test(m.text())) erreurs.push(m.text()); });
});
test.afterEach(() => { expect(erreurs).toEqual([]); });

test('première utilisation, dépense, synchronisation, second appareil', async ({ page, context, browser }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  await ajouterDepense(page, '12500', 'Transport', 'Espèces', 'Taxi');
  expect(await total(page)).toBe('537 500 Ar');
  await expect.poll(() => google.lignes('Opérations').length).toBe(1);
  await expect(page.getByText('À jour', { exact: true })).toBeVisible();

  const autre = await browser.newContext({ baseURL: 'http://localhost:4173/tsinjo/' });
  await brancher(autre, google);
  const pc = await autre.newPage();
  await pc.goto('./');
  await pc.getByRole('button', { name: 'Commencer' }).click();
  await pc.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await pc.getByRole('button', { name: /Tsinjo/ }).click();
  await expect(pc.getByText('Taxi')).toBeVisible();
  expect(await total(pc)).toBe('537 500 Ar');
  expect(google.lignes('Catégories')).toHaveLength(15);
  await autre.close();
});

test('hors connexion : ouverture, saisie, redémarrage puis envoi', async ({ page, context }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  await pret(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Hors connexion')).toBeVisible();
  await ajouterDepense(page, '1000');
  await expect(page.getByText(/1 changement en attente/)).toBeVisible();
  await page.close();
  page = await context.newPage();
  await page.goto('./#/historique');
  await expect(page.getByText('En attente', { exact: true })).toBeVisible();
  expect(google.lignes('Opérations')).toHaveLength(0);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await expect.poll(() => google.lignes('Opérations').length).toBe(1);
  await expect(page.getByText('En attente', { exact: true })).toHaveCount(0);
});

test('transfert avec frais, modification puis suppression', async ({ page, context }) => {
  await brancher(context);
  await installerApplication(page);
  await page.getByRole('link', { name: 'Transfert' }).click();
  await page.getByLabel('Montant').fill('100000');
  await page.getByRole('group', { name: 'Depuis' }).getByRole('radio', { name: 'MVola' }).check();
  await page.getByRole('group', { name: 'Vers' }).getByRole('radio', { name: 'Espèces' }).check();
  await page.getByLabel('Frais (facultatif)').fill('1000');
  await page.getByRole('button', { name: 'Enregistrer' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Argent actuel' })).toBeVisible();
  expect(await total(page)).toBe('549 000 Ar');
  const comptes = await texte(page, 'section[aria-labelledby=t-argent] .comptes');
  expect(comptes).toContain('150 000 Ar');
  expect(comptes).toContain('399 000 Ar');
  expect(await texte(page, '.tuiles')).toMatch(/Revenus\s+\+0 Ar\s+Dépenses\s+−1 000 Ar/);
  await page.getByRole('link', { name: /MVola → Espèces/ }).click();
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect.poll(() => total(page)).toBe('550 000 Ar');
});

test('provision de courses : exemple 500 000 / 150 000 / 142 000', async ({ page, context }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  await page.getByRole('link', { name: 'À venir' }).click();
  await page.getByRole('link', { name: '+ Courses' }).click();
  await page.getByLabel('Montant estimé', { exact: true }).fill('150000');
  await page.getByRole('group', { name: /Compte envisagé/ }).getByRole('radio', { name: 'MVola' }).check();
  await page.getByRole('button', { name: /Réserver tout/ }).click();
  await page.getByRole('button', { name: '+ Article' }).click();
  await page.getByRole('textbox', { name: 'Article 1', exact: true }).fill('Riz');
  await page.getByRole('button', { name: 'Valider la prévision' }).click();
  const situation = () => texte(page, 'section[aria-labelledby=t-sit]');
  await expect.poll(situation).toMatch(/Solde réel\s+550 000 Ar[\s\S]+150 000 Ar[\s\S]+Disponible non réservé\s+400 000 Ar/);
  await page.getByRole('link', { name: 'Autre montant…' }).click();
  await page.getByLabel('Montant réel').fill('142000');
  await expect(page.getByText(/La provision sera clôturée/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirmer le paiement' }).click();
  await expect.poll(situation).toMatch(/Solde réel\s+408 000 Ar[\s\S]+Argent réservé \(provisions\)\s+0 Ar[\s\S]+Disponible non réservé\s+408 000 Ar/);
  await expect.poll(() => google.lignes('Prévisions')[0]?.['État']).toBe('Soldée');
  expect(google.lignes('Opérations')).toHaveLength(1);
});

test('charge fixe : échéance à confirmer en une action, puis annulable', async ({ page, context }) => {
  await brancher(context);
  await installerApplication(page);
  await page.goto('./#/recurrence/depense');
  await page.getByLabel('Libellé').fill('Internet');
  await page.getByLabel('Montant habituel').fill('60000');
  await page.getByRole('radio', { name: 'Téléphone et Internet' }).check();
  await page.getByRole('group', { name: 'Compte par défaut' }).getByRole('radio', { name: 'MVola' }).check();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { name: 'Argent actuel' })).toBeVisible();
  expect(await total(page)).toBe('550 000 Ar');
  await page.getByRole('link', { name: 'À venir' }).click();
  await page.getByRole('button', { name: /✓ Payé/ }).first().click();
  await expect(page.getByText(/Internet : .* payés avec MVola/)).toBeVisible();
  await expect.poll(() => texte(page, 'section[aria-labelledby=t-sit]')).toMatch(/490 000 Ar/);
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(() => texte(page, 'section[aria-labelledby=t-sit]')).toMatch(/550 000 Ar/);
});

test('conflit avec Google Sheets : les deux versions sont proposées', async ({ page, context }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  await ajouterDepense(page, '1000');
  await expect.poll(() => google.lignes('Opérations').length).toBe(1);
  await expect(page.getByText('À jour', { exact: true })).toBeVisible();
  google.modifier('Opérations', String(google.lignes('Opérations')[0]!.Identifiant), 'Montant (Ar)', 3000);
  await page.getByRole('link', { name: /Alimentation/ }).click();
  await page.getByRole('link', { name: 'Modifier' }).click();
  await page.getByLabel('Montant').fill('2000');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('button', { name: 'Retour' }).click();
  await page.getByRole('link', { name: /point.* à vérifier/ }).click();
  await expect(page.getByText('Montant (différent)')).toHaveCount(2);
  await page.getByRole('button', { name: 'Garder Google Sheets' }).click();
  await expect(page.getByText('✓ Rien à vérifier')).toBeVisible();
  await page.goto('./#/');
  await expect.poll(() => total(page)).toBe('547 000 Ar');
});

test('connexion refusée, fermée, sans portée, expirée, mauvais compte', async ({ page, context }) => {
  const { google, connexion } = await brancher(context);
  await page.goto('./');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const bouton = page.getByRole('button', { name: 'Se connecter avec Google' });
  for (const [mode, message] of [['refus', /Autorisation refusée/], ['ferme', /fermée avant la fin/], ['sans-portee', /n'a pas été coché/]] as const) {
    connexion.mode = mode;
    await bouton.click();
    await expect(page.getByRole('alert')).toHaveText(message);
  }
  connexion.mode = 'ok';
  await installerApplication(page);
  google.jetonValide = 'nouveau-jeton';
  await ajouterDepense(page, '1000');
  await expect(page.getByText('Google déconnecté')).toBeVisible();
  await expect(page.getByText(/1 changement en attente/)).toBeVisible();
  google.compte = { permissionId: 'intrus', emailAddress: 'intrus@example.com' };
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await expect(page.getByRole('alert')).toContainText('intrus@example.com');
  expect(google.lignes('Opérations')).toHaveLength(0);
  google.compte = { permissionId: 'compte-test', emailAddress: 'test@example.com' };
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await expect.poll(() => google.lignes('Opérations').length).toBe(1);
});

test('changer de compte n\'affiche jamais les données de l\'autre', async ({ page, context }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  await ajouterDepense(page, '777', 'Santé', 'Espèces', 'secret');
  await expect(page.getByText('À jour', { exact: true })).toBeVisible();
  await page.goto('./#/reglages');
  await page.getByRole('button', { name: /Se déconnecter ou/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Se déconnecter' }).click();
  google.compte = { permissionId: 'autre', emailAddress: 'autre@example.com' };
  await installerApplication(page);
  expect(await total(page)).toBe('550 000 Ar');
  await expect(page.getByText('secret')).toHaveCount(0);
});

test('stockage : aucun jeton persistant, aucune réponse Google en cache', async ({ page, context }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  await pret(page);
  const traces = await page.evaluate(async () => {
    const urls = (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))).flat();
    const bases = await indexedDB.databases();
    const contenu = await Promise.all(bases.map((b) => new Promise<string>((ok) => {
      const o = indexedDB.open(b.name!);
      o.onsuccess = async () => {
        const tx = o.result.transaction([...o.result.objectStoreNames]);
        const tout = await Promise.all([...o.result.objectStoreNames].map((s) => new Promise((f) => { const q = tx.objectStore(s).getAll(); q.onsuccess = () => f(q.result); })));
        o.result.close();
        ok(JSON.stringify(tout));
      };
    })));
    return { urls, stockage: JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + contenu.join() };
  });
  expect(traces.stockage).toContain('Espèces');
  expect(traces.stockage).not.toContain(google.jetonValide);
  expect(traces.urls.length).toBeGreaterThan(5);
  expect(traces.urls.every((u) => u.startsWith('http://localhost:4173/tsinjo/'))).toBe(true);
});

test('démonstration isolée, sans aucun appel réseau à Google', async ({ page, context }) => {
  const { google } = await brancher(context);
  await page.goto('./');
  await page.getByRole('button', { name: /données fictives/ }).click();
  await expect(page.getByText('Mode démonstration')).toBeVisible();
  await ajouterDepense(page, '500', 'Alimentation', 'Espèces');
  await page.getByRole('button', { name: 'Quitter' }).click();
  await expect(page.getByRole('button', { name: 'Commencer' })).toBeVisible();
  expect(google.requetes).toEqual([]);
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((b) => b.name))).toEqual([]);
});

test('GitHub Pages : sous-dossier, rechargement, liens profonds, 404, manifeste', async ({ page, request }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /données fictives/ }).click();
  for (const r of ['historique', 'budgets', 'a-venir', 'reglages', 'recurrences', 'nouvelle/depense']) {
    await page.goto(`./#/${r}`);
    await page.reload();
    await expect(page.locator('main h1').first()).toBeVisible();
    // Pas de débordement horizontal sur mobile.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  expect((await request.get('/tsinjo/inexistant')).status()).toBe(404);
  const m = await (await request.get('manifest.webmanifest')).json();
  expect(m).toMatchObject({ start_url: './', scope: './', display: 'standalone' });
  expect(m.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
  for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Chromium refuse seulement l'installation en navigation privée, propre aux contextes de test.
  expect(installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito')).toEqual([]);
});

test('saisie interrompue reprise, montant ambigu refusé', async ({ page, context }) => {
  await brancher(context);
  await installerApplication(page);
  await page.goto('./#/nouvelle/depense');
  await page.getByLabel('Montant').fill('12,5');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText(/montant entier supérieur/)).toBeVisible();
  await page.getByLabel('Montant').fill('4500');
  await page.getByLabel('Note (facultatif)').fill('brouillon');
  await page.waitForTimeout(100);
  await page.reload();
  await expect(page.getByLabel('Note (facultatif)')).toHaveValue('brouillon');
  await expect(page.getByText('saisie non terminée a été reprise')).toBeVisible();
});

test('manifeste : identité et portée limitées à /tsinjo/', async ({ page, request }) => {
  await page.goto('./');
  await expect(page).toHaveTitle('Tsinjo');
  await expect(page.getByText('Mes finances, aujourd’hui et demain.')).toBeVisible();
  const m = await (await request.get('/tsinjo/manifest.webmanifest')).json() as { id?: string; name: string };
  expect(m.name).toBe('Tsinjo');
  // Un « id » relatif désignerait la racine de l'origine, partagée par tous les sites du compte GitHub.
  expect(m.id).toBeUndefined();
  const cdp = await page.context().newCDPSession(page);
  const { manifest } = await cdp.send('Page.getAppManifest');
  for (const u of [manifest.id, manifest.startUrl, manifest.scope]) expect(new URL(u ?? '').pathname).toBe('/tsinjo/');
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe('/tsinjo/');
});

test('création refusée puis interrompue : cause affichée, reprise du même fichier après rechargement', async ({ page, context }, info) => {
  const { google } = await brancher(context);
  const connecter = async () => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Commencer' }).click();
    await page.getByRole('button', { name: 'Se connecter avec Google' }).click();
  };
  await connecter();
  google.pannes.push({ quand: 'avant', methode: 'POST', reponse: erreurGoogle(403, 'PERMISSION_DENIED') });
  google.stockage = { limit: '100', usage: '100' };
  await page.getByRole('button', { name: 'Créer un nouveau tableur privé' }).click();
  await expect(page.getByRole('alert')).toContainText('stockage de votre compte Google est plein');
  await page.getByText('Détails techniques').click();
  const details = page.locator('details.technique');
  for (const x of ['création du fichier', '403', 'PERMISSION_DENIED', 'espace de stockage plein']) await expect(details).toContainText(x);
  await expect(details).not.toContainText(/jeton-test|test@example/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath('erreur.png') });

  google.stockage.usage = '10';
  google.pannes.push({ quand: 'avant', methode: 'POST', url: /batchUpdate/, reponse: erreurGoogle(401, 'UNAUTHENTICATED') });
  await page.getByRole('button', { name: 'Reprendre la création du tableur' }).click();
  await expect(page.getByText(/La session Google a expiré/)).toBeVisible();
  expect(google.classeurs.size).toBe(1);

  await page.reload();
  await connecter();
  await page.getByRole('button', { name: 'Reprendre la création du tableur' }).click();
  await expect(page.getByRole('heading', { name: 'Vos comptes' })).toBeVisible();
  expect(google.classeurs.size).toBe(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tsinjo:creation')))).toEqual([]);
});

test('synchronisation refusée : données locales conservées, détails accessibles, puis envoi', async ({ page, context }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  google.pannes.push({ quand: 'avant', url: /spreadsheets/, reponse: erreurGoogle(403, 'PERMISSION_DENIED') });
  await ajouterDepense(page, '1000');
  await expect(page.getByRole('alert')).toContainText('vos données locales sont intactes');
  await expect(page.getByText(/1 changement en attente/)).toBeVisible();
  await page.getByText('Détails techniques').click();
  await expect(page.locator('details.technique')).toContainText('lecture de la structure du tableur');
  await page.getByRole('button', { name: 'Synchroniser' }).click();
  await expect.poll(() => google.lignes('Opérations').length).toBe(1);
});

test('saisie rassurante pendant un envoi lent, alerte si le tableur devient partagé', async ({ page, context }) => {
  const { google } = await brancher(context);
  await installerApplication(page);
  const f = google.fetch;
  google.fetch = async (...a) => { await new Promise((ok) => setTimeout(ok, 400)); return f(...a); };
  await ajouterDepense(page, '1000');
  await expect(page.getByText('Enregistré sur l\'appareil')).toBeVisible();
  await expect(page.getByText(/Envoi vers Google Sheets…/)).toBeVisible();
  await expect(page.getByText('À jour', { exact: true })).toBeVisible();
  await expect(page.getByText(/visible par toute personne/)).toHaveCount(0);

  [...google.classeurs.values()][0]!.partage = 'anyone';
  await page.reload();
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await expect(page.getByText(/visible par toute personne qui a son lien/)).toBeVisible();
  [...google.classeurs.values()][0]!.partage = undefined;
  await page.getByRole('button', { name: 'Synchroniser' }).click();
  await expect(page.getByText(/visible par toute personne/)).toHaveCount(0);
});
