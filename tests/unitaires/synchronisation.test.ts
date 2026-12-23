import { beforeEach, describe, expect, it } from 'vitest';
import { mutationsOperation, mutationsSuppression } from '../../src/domaine/actions';
import { mutationsPaiement, occurrence, situation, suivreToutes } from '../../src/domaine/previsions';
import { lireClasseur, lirePartage } from '../../src/google/classeur';
import { ErreurSchema } from '../../src/google/schema';
import { MIGRATIONS, ouvrirBase } from '../../src/stockage/base';
import { ErreurDejaEnregistre, lireTout, remplacerLigneInvalide, resoudreConflit } from '../../src/stockage/depot';
import { Appareil, compte, installer, m, op, prevision, recurrence } from '../outils/fabrique';
import { erreurHttp, FauxGoogle, reseauCoupe } from '../outils/faux-google';

let google: FauxGoogle;
let tel: Appareil;
beforeEach(async () => {
  google = new FauxGoogle();
  tel = await installer(google);
});
const O = 'Opérations';
const operations = async (a = tel) => (await a.donnees()).operations;

describe('persistance hors connexion', () => {
  it('conserve données et file après fermeture, puis synchronise', async () => {
    await tel.saisir(m('operations', op('a', { note: 'hors ligne' })));
    tel = await tel.redemarrer();
    const e = await tel.etat();
    expect(e.donnees.operations[0]!.note).toBe('hors ligne');
    expect([...e.file.keys()]).toEqual(['operations:a']);
    await tel.sync();
    expect((await tel.etat()).file.size).toBe(0);
    expect(google.lignes(O)).toHaveLength(1);
    expect(google.lignes(O)[0]).toMatchObject({ Date: 46091, Type: 'Dépense', 'Montant (Ar)': 1000, Catégorie: 'Alimentation', Compte: 'Espèces' });
  });
  it('une migration de base conserve données et changements en attente', async () => {
    await tel.saisir(m('operations', op('a')));
    tel.db.close();
    const v2 = await ouvrirBase(tel.nom, [...MIGRATIONS, (db) => void db.createObjectStore('nouveau' as never)]);
    expect(v2.version).toBe(MIGRATIONS.length + 1);
    expect((await lireTout(v2)).file.size).toBe(1);
  });
  it('garde la file quand la session expire', async () => {
    await tel.saisir(m('operations', op('a')));
    google.jetonValide = 'autre';
    await expect(tel.sync()).rejects.toMatchObject({ code: 'session' });
    expect((await tel.etat()).file.size).toBe(1);
  });
});

describe('idempotence et reprises', () => {
  it('une synchronisation répétée n\'écrit rien de plus', async () => {
    await tel.saisir(m('operations', op('a')));
    await tel.sync();
    const n = google.requetes.filter((r) => r.methode === 'POST').length;
    await tel.sync();
    await tel.sync();
    expect(google.requetes.filter((r) => r.methode === 'POST')).toHaveLength(n);
    expect(google.lignes(O)).toHaveLength(1);
  });
  it('ne duplique pas quand la réponse se perd après l\'écriture', async () => {
    await tel.saisir(m('operations', op('a')));
    google.pannes.push({ quand: 'apres', methode: 'POST', reponse: reseauCoupe });
    await tel.sync();
    expect(google.lignes(O)).toHaveLength(1);
    expect((await tel.etat()).file.size).toBe(0);
  });
  it('réponse perdue PUIS nouvelle modification locale : ni doublon ni faux conflit', async () => {
    await tel.saisir(m('operations', op('a')));
    for (let i = 0; i < 1; i++) google.pannes.push({ quand: 'apres', methode: 'POST', reponse: erreurHttp(400) });
    await expect(tel.sync()).rejects.toThrow();
    await tel.saisir(m('operations', op('a', { montant: 2000 })));
    await tel.sync();
    expect((await tel.etat()).conflits).toEqual([]);
    expect(google.lignes(O).map((l) => l['Montant (Ar)'])).toEqual([2000]);
  });
  it('réessaie avec temporisation sur quota (Retry-After) et panne serveur', async () => {
    await tel.saisir(m('operations', op('a')));
    google.pannes.push(
      { quand: 'avant', methode: 'GET', reponse: erreurHttp(429, {}, { 'Retry-After': '7' }) },
      { quand: 'avant', methode: 'GET', reponse: erreurHttp(503) },
      { quand: 'avant', methode: 'POST', reponse: erreurHttp(429) },
    );
    await tel.sync();
    expect(tel.attentes[0]).toBe(7000);
    expect(tel.attentes).toHaveLength(3);
    expect(google.lignes(O)).toHaveLength(1);
  });
  it('abandonne proprement si le réseau reste coupé, sans rien perdre', async () => {
    await tel.saisir(m('operations', op('a')));
    google.pannes.push(...Array.from({ length: 9 }, () => ({ quand: 'avant' as const, reponse: reseauCoupe })));
    await expect(tel.sync()).rejects.toMatchObject({ code: 'hors_ligne' });
    const e = await tel.etat();
    expect([e.file.size, e.donnees.operations.length, e.conflits.length]).toEqual([1, 1, 0]);
  });
  it('garde en file une saisie faite pendant l\'envoi', async () => {
    await tel.saisir(m('operations', op('a')));
    const avant = google.fetch;
    google.fetch = async (u, i) => {
      if (i?.method === 'POST') {
        google.fetch = avant;
        await tel.saisir(m('operations', op('a', { montant: 9 })));
      }
      return avant(u, i);
    };
    await tel.sync();
    expect(google.lignes(O).map((l) => l['Montant (Ar)'])).toEqual([9]);
    expect((await tel.etat()).conflits).toEqual([]);
  });
});

describe('modifications directes dans Sheets', () => {
  beforeEach(async () => {
    await tel.saisir(m('operations', op('a')), m('operations', op('b', { montant: 5 })));
    await tel.sync();
  });
  it('détecte un changement sans horodatage et résiste au tri des lignes', async () => {
    google.modifier(O, 'a', 'Montant (Ar)', 7777);
    google.modifier(O, 'b', 'Catégorie', 'Transport');
    google.inverser(O);
    await tel.saisir(m('operations', op('b', { montant: 5 })));
    await tel.sync();
    const ops = await operations();
    expect(ops.find((o) => o.id === 'a')!.montant).toBe(7777);
    expect(ops.find((o) => o.id === 'b')!.categorieId).toBe('cat-transport');
    expect(google.lignes(O).find((l) => l.Identifiant === 'b')!['Réf. catégorie']).toBe('cat-transport');
  });
  it('importe une ligne ajoutée à la main en lui donnant un identifiant', async () => {
    google.ajouter(O, { Date: '05/03/2026', Type: 'dépense', 'Montant (Ar)': '12 000', Catégorie: 'sante', Compte: 'mvola' });
    await tel.sync();
    await tel.sync();
    const ops = await operations();
    expect(ops).toHaveLength(3);
    expect(ops.find((o) => o.montant === 12_000)).toMatchObject({ date: '2026-03-05', categorieId: 'cat-sante', compteId: 'mvola' });
  });
  it('signale les lignes invalides sans bloquer ni supprimer', async () => {
    google.modifier(O, 'a', 'Montant (Ar)', 12.5);
    google.modifier(O, 'b', 'Montant (Ar)', 6);
    await tel.sync();
    let e = await tel.etat();
    expect(e.donnees.operations.map((o) => o.montant).sort()).toEqual([1000, 6]);
    expect(e.anomalies).toMatchObject([{ id: 'a', ligne: 2, niveau: 'erreur' }]);
    await remplacerLigneInvalide(tel.db, e.anomalies[0]!);
    await tel.sync();
    e = await tel.etat();
    expect(e.anomalies).toEqual([]);
    expect(google.lignes(O)[0]!['Montant (Ar)']).toBe(1000);
  });
  it('ne supprime jamais en silence une ligne disparue : restaurer ou confirmer', async () => {
    google.retirer(O, 'a');
    google.retirer(O, 'b');
    await tel.sync();
    expect(await operations()).toHaveLength(2);
    expect((await tel.etat()).conflits.map((c) => c.raison)).toEqual(['absente', 'absente']);
    await resoudreConflit(tel.db, 'operations:a', 'application');
    await resoudreConflit(tel.db, 'operations:b', 'sheets');
    await tel.sync();
    expect((await operations()).map((o) => o.id)).toEqual(['a']);
    expect(google.lignes(O).map((l) => l.Identifiant)).toEqual(['a']);
  });
  it('accepte « Supprimé = OUI » et la restauration', async () => {
    google.modifier(O, 'a', 'Supprimé', 'OUI');
    await tel.sync();
    expect(await operations()).toHaveLength(1);
    google.modifier(O, 'a', 'Supprimé', '');
    await tel.sync();
    expect(await operations()).toHaveLength(2);
  });
  it('ignore les copies de lignes au lieu de compter deux fois', async () => {
    google.ajouter(O, google.lignes(O)[0]!);
    google.ajouter(O, { ...google.lignes(O)[1]!, 'Montant (Ar)': 99 });
    await tel.sync();
    const e = await tel.etat();
    expect(e.donnees.operations.map((o) => o.montant).sort()).toEqual([1000, 5]);
    expect(e.anomalies).toHaveLength(2);
  });
  it('s\'arrête sans rien changer si un onglet ou une colonne manque', async () => {
    google.feuille(O).grille[0]![2] = 'Somme';
    await expect(tel.sync()).rejects.toBeInstanceOf(ErreurSchema);
    google.feuille(O).title = 'Autre';
    await expect(tel.sync()).rejects.toBeInstanceOf(ErreurSchema);
    expect(await operations()).toHaveLength(2);
  });
  it('préserve les colonnes ajoutées et déplacées par l\'utilisateur', async () => {
    const f = google.feuille(O);
    f.grille = f.grille.map((l, i) => [...l.slice(0, 2), i ? `perso${i}` : 'Ma colonne', ...l.slice(2)]);
    await tel.saisir(m('operations', op('a', { montant: 42 })));
    await tel.sync();
    expect(google.lignes(O)[0]).toMatchObject({ 'Ma colonne': 'perso1', 'Montant (Ar)': 42 });
  });
  it('une note ressemblant à une formule est envoyée comme texte', async () => {
    await tel.saisir(m('operations', op('f', { note: '=1+1' })));
    await tel.sync();
    expect(google.requetes.some((r) => r.corps.includes('formulaValue'))).toBe(false);
    expect((await operations()).find((o) => o.id === 'f')!.note).toBe('=1+1');
  });
});

describe('conflits', () => {
  beforeEach(async () => {
    await tel.saisir(m('operations', op('a')));
    await tel.sync();
    await tel.saisir(m('operations', op('a', { montant: 111 })));
    google.modifier(O, 'a', 'Montant (Ar)', 222);
    await tel.sync();
  });
  it('conserve les deux versions et n\'écrase rien', async () => {
    const e = await tel.etat();
    expect(e.conflits).toMatchObject([{ raison: 'double_modification', local: { montant: 111 }, distant: { montant: 222 } }]);
    expect(google.lignes(O)[0]!['Montant (Ar)']).toBe(222);
  });
  it.each([['application', 111], ['sheets', 222]] as const)('garder la version « %s »', async (choix, attendu) => {
    await resoudreConflit(tel.db, 'operations:a', choix);
    await tel.sync();
    const e = await tel.etat();
    expect([e.donnees.operations[0]!.montant, google.lignes(O)[0]!['Montant (Ar)'], e.conflits.length, e.file.size]).toEqual([attendu, attendu, 0, 0]);
  });
  it('signale un nouveau conflit si Sheets change encore après le choix', async () => {
    await resoudreConflit(tel.db, 'operations:a', 'application');
    google.modifier(O, 'a', 'Montant (Ar)', 333);
    await tel.sync();
    expect((await tel.etat()).conflits).toMatchObject([{ distant: { montant: 333 } }]);
  });
  it('suppression locale contre modification distante : conflit', async () => {
    await resoudreConflit(tel.db, 'operations:a', 'sheets');
    await tel.sync();
    await tel.saisir(m('operations', op('a', { montant: 222, supprime: true })));
    google.modifier(O, 'a', 'Note', 'à garder');
    await tel.sync();
    expect((await tel.etat()).conflits).toHaveLength(1);
  });
});

describe('transferts et plusieurs appareils', () => {
  const saisie = { id: 't', type: 'transfert' as const, montant: 100_000, date: '2026-03-10', categorieId: '', compteId: 'mvola', compteDestinationId: 'especes', note: '', frais: 1000, compteFraisId: 'mvola' };
  let pc: Appareil;
  beforeEach(async () => {
    await tel.saisir(...mutationsOperation(saisie, await tel.donnees()));
    await tel.sync();
    pc = await Appareil.creer(google, tel.classeur);
    await pc.sync();
  });
  it('le second appareil reçoit tout, sans resaisie ni doublon', async () => {
    const d = await pc.donnees();
    expect([d.operations.length, d.comptes.length, d.categories.length]).toEqual([2, 2, 15]);
  });
  it('envoie transfert et frais dans le même appel atomique', () => {
    const appels = google.requetes.filter((r) => r.corps.includes('"t-frais"'));
    expect(appels).toHaveLength(1);
    expect(appels[0]!.corps).toContain('Transfert');
  });
  it('la suppression se propage à toutes les composantes', async () => {
    const d = await tel.donnees();
    await tel.saisir(...mutationsSuppression(d.operations.find((o) => o.id === 't')!, d));
    await tel.sync();
    await pc.sync();
    expect(await operations(pc)).toEqual([]);
    expect(google.lignes(O).map((l) => l['Supprimé'])).toEqual(['OUI', 'OUI']);
  });
  it('un conflit retient le transfert ET ses frais, résolus ensemble', async () => {
    await tel.saisir(...mutationsOperation({ ...saisie, montant: 70_000, frais: 700 }, await tel.donnees()));
    await pc.saisir(...mutationsOperation({ ...saisie, montant: 80_000 }, await pc.donnees()));
    await tel.sync();
    await pc.sync();
    const e = await pc.etat();
    expect(e.conflits.map((c) => c.groupe)).toEqual(['operations:t', 'operations:t']);
    await resoudreConflit(pc.db, 'operations:t', 'sheets');
    await pc.sync();
    expect((await operations(pc)).map((o) => o.montant).sort()).toEqual([700, 70_000]);
  });
  it('renommer une catégorie ou un compte suit les références existantes', async () => {
    await tel.saisir(m('operations', op('r')));
    await tel.sync();
    await pc.sync();
    const c = (await tel.donnees()).categories.find((x) => x.id === 'cat-alimentation')!;
    await tel.saisir(m('categories', { ...c, nom: 'Nourriture' } as never));
    google.modifier('Comptes', 'mvola', 'Nom', 'MVola perso');
    await tel.sync();
    await pc.sync();
    for (const a of [tel, pc]) {
      const e = await a.etat();
      expect(e.anomalies).toEqual([]);
      expect(e.donnees.operations.find((o) => o.id === 'r')!.categorieId).toBe('cat-alimentation');
      expect(e.donnees.comptes.find((x) => x.id === 'mvola')!.nom).toBe('MVola perso');
    }
    expect(google.lignes(O).find((l) => l.Identifiant === 'r')!.Catégorie).toBe('Nourriture');
    expect(google.lignes(O).find((l) => l.Identifiant === 't')!.Compte).toBe('MVola perso');
  });
  it('réutiliser un ancien nom ne déplace pas l\'historique', async () => {
    await tel.saisir(m('operations', op('r')));
    await tel.sync();
    const c = (await tel.donnees()).categories.find((x) => x.id === 'cat-alimentation')!;
    await tel.saisir(m('categories', { ...c, nom: 'Nourriture' } as never), m('categories', { ...c, id: 'cat-neuve', nom: 'Alimentation' } as never));
    await tel.sync();
    expect((await operations()).find((o) => o.id === 'r')!.categorieId).toBe('cat-alimentation');
    // Une fois les libellés réécrits, l'ancien nom désigne bien la nouvelle catégorie.
    google.modifier(O, 'r', 'Catégorie', 'Alimentation');
    await tel.sync();
    expect((await operations()).find((o) => o.id === 'r')!.categorieId).toBe('cat-neuve');
  });
  it('un tri de Sheets entre lecture et écriture est détecté à la relecture', async () => {
    await tel.saisir(m('operations', op('t-frais', { montant: 1234, compteId: 'mvola', categorieId: 'cat-frais-financiers', note: 'Frais de transfert', lieA: 't' })));
    google.apresLecture = () => google.inverser(O);
    await tel.sync();
    const e = await tel.etat();
    // La ligne écrasée par la course est signalée et restaurable ; aucune donnée locale n'est perdue.
    expect(e.donnees.operations).toHaveLength(2);
    expect(e.conflits.length + e.anomalies.length).toBeGreaterThan(0);
  });
});

describe('prévisions et récurrences synchronisées', () => {
  const abo = recurrence('abo', { compteId: 'mvola', debut: '2026-03-01' });
  const occ = occurrence(abo, '2026-03');
  const paiement = { id: `pay-${occ.id}-1`, montant: 50_000, date: '2026-03-05', compteId: 'mvola', note: '', solder: true };
  let pc: Appareil;
  beforeEach(async () => {
    await tel.saisir(m('recurrences', abo), m('previsions', prevision('courses', { provision: 150_000, compteId: 'especes', articles: [{ nom: 'Riz', montant: 90_000 }, { nom: 'Savon', montant: null }] })));
    await tel.sync();
    pc = await Appareil.creer(google, tel.classeur);
    await pc.sync();
  });
  it('fait l\'aller-retour complet par Sheets', async () => {
    const [a, b] = [await tel.donnees(), await pc.donnees()];
    expect(b.previsions).toEqual(a.previsions);
    expect(b.recurrences).toEqual(a.recurrences);
    expect(google.lignes('Prévisions')[0]).toMatchObject({ État: 'Planifiée', Articles: 'Riz : 90000\nSavon', 'Provision (Ar)': 150_000 });
    expect(situation(b, '2026-03-15').reserve).toBe(150_000);
  });
  it('même échéance confirmée à l\'identique sur deux appareils : une seule dépense', async () => {
    await tel.saisir(...mutationsPaiement(occ, paiement));
    await pc.saisir(...mutationsPaiement(occ, paiement));
    await tel.sync();
    await pc.sync();
    await tel.sync();
    expect(google.lignes(O)).toHaveLength(1);
    expect(google.lignes('Prévisions')).toHaveLength(2);
    expect((await pc.etat()).conflits).toEqual([]);
  });
  it('confirmée avec des montants différents : conflit, jamais deux dépenses', async () => {
    await tel.saisir(...mutationsPaiement(occ, paiement));
    await pc.saisir(...mutationsPaiement(occ, { ...paiement, montant: 55_000 }));
    await tel.sync();
    await pc.sync();
    expect((await pc.etat()).conflits).toHaveLength(1);
    expect(google.lignes(O)).toHaveLength(1);
    expect(await operations(pc)).toHaveLength(1);
  });
  it('refuse une double validation locale depuis un écran périmé', async () => {
    await tel.saisir(...mutationsPaiement(occ, paiement));
    await tel.saisir(...mutationsPaiement(occ, paiement));
    await expect(tel.saisir(...mutationsPaiement(occ, { ...paiement, montant: 1 }))).rejects.toBeInstanceOf(ErreurDejaEnregistre);
    expect((await operations()).map((o) => o.montant)).toEqual([50_000]);
  });
  it('un paiement modifié dans Sheets recalcule la prévision', async () => {
    await tel.saisir(...mutationsPaiement(occ, { ...paiement, solder: false }));
    await tel.sync();
    google.modifier(O, paiement.id, 'Montant (Ar)', 20_000);
    await tel.sync();
    const s = suivreToutes(await tel.donnees(), '2026-03-31').find((x) => x.prevision.id === occ.id)!;
    expect([s.etat, s.reste]).toEqual(['ouverte', 30_000]);
  });
  it('retirer la ligne d\'une occurrence puis confirmer la garde annulée au lieu de la recréer', async () => {
    await tel.saisir(...mutationsPaiement(occ, paiement).filter((x) => x.table === 'previsions'));
    await tel.sync();
    google.retirer('Prévisions', occ.id);
    await tel.sync();
    await resoudreConflit(tel.db, `previsions:${occ.id}`, 'sheets');
    await tel.sync();
    expect(google.lignes('Prévisions').find((l) => l.Identifiant === occ.id)!['État']).toBe('Annulée');
  });
});

describe('lecture en parallèle', () => {
  it('demande structure et données ensemble : trois attentes au lieu de cinq', async () => {
    await tel.saisir(m('operations', op('a')));
    let enCours = 0;
    let vagues = 0;
    const f = google.fetch;
    google.fetch = async (...a) => {
      if (enCours++ === 0) vagues++;
      await new Promise((ok) => setTimeout(ok, 5));
      try { return await f(...a); } finally { enCours--; }
    };
    await tel.sync();
    expect(vagues).toBe(3);
    expect(google.lignes(O)).toHaveLength(1);
  });
  it('une seule des deux lectures échoue : rien n\'est modifié', async () => {
    await tel.saisir(m('operations', op('a')));
    for (const url of [/batchGet/, /fields=spreadsheetId/]) {
      google.pannes.push({ quand: 'avant', url, reponse: erreurHttp(403) });
      await expect(tel.sync()).rejects.toMatchObject({ code: 'refus' });
    }
    expect((await tel.etat()).file.size).toBe(1);
    expect(google.lignes(O)).toHaveLength(0);
  });
});

describe('contrôle du partage', () => {
  it.each([[undefined, null], ['anyone', 'lien'], ['user', 'personnes']] as const)('%s → %s, sans rien modifier', async (partage, attendu) => {
    const c = google.classeurs.get(tel.classeur)!;
    if (partage) c.partage = partage;
    google.requetes.length = 0;
    expect(await lirePartage(tel.appel, tel.classeur)).toBe(attendu);
    expect(google.requetes.map((r) => r.methode)).toEqual(['GET']);
  });
});

describe('sécurité des échanges', () => {
  it('ne place jamais le jeton dans une URL ou un corps', async () => {
    await tel.saisir(m('comptes', compte('c')));
    await tel.sync();
    expect(google.requetes.some((r) => (r.url + r.corps).includes('jeton-test'))).toBe(false);
  });
  it('refuse un tableur étranger sans le modifier', async () => {
    google.classeurs.set('x', { id: 'x', titre: 'Perso', feuilles: [{ sheetId: 0, title: 'Feuille 1', grille: [['a']] }] });
    const n = google.requetes.filter((r) => r.methode === 'POST').length;
    await expect(lireClasseur(tel.appel, 'x')).rejects.toBeInstanceOf(ErreurSchema);
    expect(google.requetes.filter((r) => r.methode === 'POST')).toHaveLength(n);
  });
});
