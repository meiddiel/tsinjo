import { beforeEach, describe, expect, it, vi } from 'vitest';
import { creerAppel, ErreurGoogle } from '../../src/google/api';
import { lireClasseur } from '../../src/google/classeur';
import { creerClasseur, type Creation } from '../../src/google/creation';
import { ErreurSchema } from '../../src/google/schema';
import { erreurDrive, erreurGoogle, erreurHttp, FauxGoogle, reseauCoupe } from '../outils/faux-google';

/** Google est SIMULÉ : ces tests ne valident pas la connexion réelle. */
const CREATION = /drive\/v3\/files\?/;
const ONGLETS = /spreadsheets\/[^/?]+:batchUpdate$/;
let google: FauxGoogle;
let creation: Creation | null;
let jeton: string | null;
const expiree = vi.fn();
const attentes: number[] = [];
const attendre = async (ms: number) => void attentes.push(ms);
const appel = creerAppel({ jeton: () => jeton, surSessionExpiree: expiree, attendre, fetch: (...a) => google.fetch(...a) });
const creer = () => creerClasseur(appel, { lire: () => creation, ecrire: (c) => void (creation = c) }, 'Tsinjo', attendre);
const echec = async (): Promise<ErreurGoogle> => {
  const e = await creer().then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(ErreurGoogle);
  return e as ErreurGoogle;
};
beforeEach(() => {
  google = new FauxGoogle();
  creation = null;
  jeton = 'jeton-test';
  attentes.length = 0;
  expiree.mockClear();
});

describe('création réussie', () => {
  it('crée un fichier privé avec les sept onglets, lisible par l\'application', async () => {
    const id = await creer();
    expect(google.classeurs.get(id)!.feuilles.map((f) => f.title)).toEqual(['Opérations', 'Prévisions', 'Récurrences', 'Comptes', 'Catégories', 'Budgets', 'Paramètres']);
    const lu = await lireClasseur(appel, id);
    expect(lu.titre).toBe('Tsinjo');
    expect(Object.values(lu.feuilles).every((f) => f.lignes.length === 0)).toBe(true);
    expect(google.requetes.some((r) => /permissions/.test(r.url))).toBe(false);
  });
  it('aboutit même si la mise en forme est refusée', async () => {
    const id = await creer();
    google.classeurs.clear();
    creation = null;
    google.fetch = ((f) => (async (u, i) => (String(i?.body).includes('addProtectedRange') ? erreurHttp(400)() : f(u, i))) as typeof fetch)(google.fetch);
    expect(await creer()).not.toBe(id);
    expect(google.classeurs.size).toBe(1);
  });
});

describe('causes distinguées à la création', () => {
  it.each([
    ['API désactivée', erreurGoogle(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED', { service: 'drive.googleapis.com' }), 'api_desactivee', /Google Drive API n'est pas activée/],
    ['ancienne forme', erreurDrive(403, 'accessNotConfigured'), 'api_desactivee', /pas activée/],
    ['autorisation insuffisante', erreurGoogle(403, 'PERMISSION_DENIED', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'), 'portee', /cochant l'accès/],
    ['autorisation insuffisante (Drive)', erreurDrive(403, 'insufficientPermissions'), 'portee', /cochant l'accès/],
    ['stockage plein', erreurDrive(403, 'storageQuotaExceeded'), 'stockage', /stockage .* plein/],
    ['jeton invalide', erreurGoogle(401, 'UNAUTHENTICATED'), 'session', /expiré ou a été révoquée/],
    ['introuvable', erreurDrive(404, 'notFound'), 'introuvable', /introuvable/],
    ['demande refusée', erreurGoogle(400, 'INVALID_ARGUMENT'), 'requete', /refusé la demande/],
  ])('%s', async (_nom, reponse, code, message) => {
    google.pannes.push({ quand: 'avant', url: CREATION, reponse });
    const e = await echec();
    expect(e.code).toBe(code);
    expect(e.message).toMatch(/^Le tableur n'a pas pu être créé\. /);
    expect(e.message).toMatch(message);
    expect(e.diagnostic).toMatchObject({ operation: 'création du fichier' });
    expect(google.classeurs.size).toBe(0);
  });
  it('403 sans raison : vérifie si le stockage est plein au lieu de le supposer', async () => {
    const refus = { quand: 'avant' as const, url: CREATION, reponse: erreurGoogle(403, 'PERMISSION_DENIED') };
    google.pannes.push({ ...refus });
    expect(await echec()).toMatchObject({ code: 'refus', diagnostic: { http: 403, statut: 'PERMISSION_DENIED', constat: 'espace de stockage disponible' } });
    google.stockage = { limit: '100', usage: '100' };
    google.pannes.push({ ...refus });
    expect(await echec()).toMatchObject({ code: 'stockage', diagnostic: { http: 403, constat: 'espace de stockage plein' } });
  });
  it('ne reprend ni jeton ni texte libre de Google dans les détails', async () => {
    google.pannes.push({ quand: 'avant', url: CREATION, reponse: erreurHttp(400, { error: { status: 'valeur "150 000 Ar" refusée', message: 'jeton-test', errors: [{ reason: 'loyer 150 000' }] } }) });
    const e = await echec();
    expect(e.diagnostic).toEqual({ operation: 'création du fichier', http: 400 });
    expect(JSON.stringify(e) + e.message).not.toMatch(/jeton-test|150/);
  });
});

describe('reprise sans doublon', () => {
  it.each([['429', erreurHttp(429)], ['503', erreurHttp(503)], ['réseau coupé', reseauCoupe]])('%s avant la création : nouvel essai automatique', async (_n, reponse) => {
    google.pannes.push({ quand: 'avant', methode: 'POST', url: CREATION, reponse });
    await creer();
    expect(google.classeurs.size).toBe(1);
    expect(attentes.length).toBeGreaterThan(0);
  });
  it.each([['réseau', reseauCoupe], ['500', erreurHttp(500)]])('fichier créé mais réponse perdue (%s) : le retrouve', async (_n, reponse) => {
    google.pannes.push({ quand: 'apres', methode: 'POST', url: CREATION, reponse });
    expect(await creer()).toBe('classeur-1');
    expect(google.classeurs.size).toBe(1);
  });
  it('application fermée juste après une réponse perdue : le retrouve au lancement suivant', async () => {
    google.pannes.push({ quand: 'apres', methode: 'POST', url: CREATION, reponse: erreurHttp(400) });
    await echec();
    expect(creation).toMatchObject({ cle: expect.any(String) as string });
    expect(creation!.id).toBeUndefined();
    expect(await creer()).toBe('classeur-1');
    expect(google.classeurs.size).toBe(1);
  });
  it('échec de la préparation : le même fichier est terminé ensuite', async () => {
    google.pannes.push({ quand: 'avant', url: ONGLETS, reponse: erreurGoogle(400, 'INVALID_ARGUMENT') });
    const e = await echec();
    expect(e.message).toMatch(/est créé dans votre Drive, mais sa préparation a échoué/);
    expect(e.diagnostic).toMatchObject({ operation: 'création des onglets', http: 400, statut: 'INVALID_ARGUMENT' });
    expect(google.classeurs.get('classeur-1')!.feuilles).toHaveLength(1);
    expect(await creer()).toBe('classeur-1');
    expect(google.classeurs.size).toBe(1);
    await expect(lireClasseur(appel, 'classeur-1')).resolves.toBeTruthy();
  });
  it('onglets créés mais réponse perdue : ne les recrée pas', async () => {
    google.pannes.push({ quand: 'apres', url: ONGLETS, reponse: reseauCoupe });
    await creer();
    expect(google.classeurs.get('classeur-1')!.feuilles).toHaveLength(7);
  });
  it('attend si l\'accès au fichier tout juste créé n\'est pas encore propagé', async () => {
    google.pannes.push({ quand: 'avant', url: /v4\/spreadsheets/, reponse: erreurGoogle(403, 'PERMISSION_DENIED') });
    expect(await creer()).toBe('classeur-1');
  });
  it('jeton expiré en cours de route : reprend après reconnexion', async () => {
    google.pannes.push({ quand: 'avant', url: ONGLETS, reponse: erreurGoogle(401, 'UNAUTHENTICATED') });
    expect((await echec()).code).toBe('session');
    expect(expiree).toHaveBeenCalledOnce();
    jeton = null;
    expect((await echec()).code).toBe('session');
    jeton = 'jeton-test';
    expect(await creer()).toBe('classeur-1');
    expect(google.classeurs.size).toBe(1);
  });
  it('fichier supprimé entre-temps par l\'utilisateur : en crée un autre', async () => {
    google.pannes.push({ quand: 'avant', url: ONGLETS, reponse: erreurHttp(400) });
    await echec();
    google.classeurs.get('classeur-1')!.corbeille = true;
    expect(await creer()).toBe('classeur-2');
  });
});

describe('confidentialité et contenu', () => {
  it('refuse de préparer un tableur partagé', async () => {
    google.pannes.push({ quand: 'avant', url: ONGLETS, reponse: erreurHttp(400) });
    await echec();
    google.classeurs.get('classeur-1')!.partage = 'user';
    expect((await echec()).message).toMatch(/est partagé/);
    expect(google.classeurs.get('classeur-1')!.feuilles).toHaveLength(1);
  });
  it('conserve une feuille où l\'utilisateur a déjà écrit', async () => {
    google.pannes.push({ quand: 'avant', url: ONGLETS, reponse: erreurHttp(400) });
    await echec();
    google.feuille('Feuille 1').grille = [['mes notes']];
    await creer();
    expect(google.feuille('Feuille 1').grille).toEqual([['mes notes']]);
  });
  it('n\'efface rien si des onglets de même nom existent déjà', async () => {
    google.pannes.push({ quand: 'avant', url: ONGLETS, reponse: erreurHttp(400) });
    await echec();
    google.classeurs.get('classeur-1')!.feuilles.push({ sheetId: 99, title: 'Comptes', grille: [['x']] });
    await expect(creer()).rejects.toBeInstanceOf(ErreurSchema);
    expect(google.feuille('Comptes').grille).toEqual([['x']]);
  });
});
