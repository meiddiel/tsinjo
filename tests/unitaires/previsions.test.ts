import { describe, expect, it } from 'vitest';
import { bilanMois, soldes } from '../../src/domaine/calculs';
import { mutationsSuppression } from '../../src/domaine/actions';
import {
  arreterRecurrence, budgetsAvecPrevisions, echeance, idOccurrence, modifierSuivantes, moisOccurrences, mutationsPaiement, previsionsJusqua,
  prochainIdPaiement, reprendreRecurrence, resteDuMois, situation, soldePrevisionnel, suivre, suivreToutes,
} from '../../src/domaine/previsions';
import { previsionsVersCsv } from '../../src/domaine/csv';
import type { Donnees } from '../../src/domaine/types';
import type { Mutation } from '../../src/stockage/depot';
import { decoderArticles, encoderArticles, nettoyerArticles } from '../../src/google/codec';
import { compte, donnees, op, prevision, recurrence } from '../outils/fabrique';

const JOUR = '2026-03-15';
const base = donnees({ comptes: [compte('banque', 500_000)] });
/** Applique des mutations comme le ferait la base locale. */
function appliquer(d: Donnees, ms: Mutation[]): Donnees {
  const r = structuredClone(d) as unknown as Record<string, { id: string; supprime?: boolean }[]>;
  for (const x of ms) r[x.table] = [...r[x.table]!.filter((y) => y.id !== x.id), { ...x.contenu, id: x.id }];
  r.operations = r.operations!.filter((o) => !o.supprime);
  return r as unknown as Donnees;
}
const payer = (d: Donnees, id: string, montant: number, solder: boolean, date = JOUR) => {
  const p = previsionsJusqua(d, '2027-12-31').find((x) => x.id === id)!;
  const pid = prochainIdPaiement(id, (i) => d.operations.some((o) => o.id === i));
  return appliquer(d, mutationsPaiement(p, { id: pid, montant, date, compteId: 'banque', note: '', solder }));
};

describe('prévisions et provisions', () => {
  const courses = { ...base, previsions: [prevision('courses', { provision: 150_000, compteId: 'banque' })] };

  it('déroule l\'exemple du cahier des charges', () => {
    expect(situation(courses, JOUR)).toMatchObject({ soldeReel: 500_000, reserve: 150_000, disponible: 350_000 });
    const apres = payer(courses, 'courses', 142_000, true);
    expect(situation(apres, JOUR)).toMatchObject({ soldeReel: 358_000, reserve: 0, disponible: 358_000 });
    expect(suivre(apres.previsions[0]!, apres.operations)).toMatchObject({ etat: 'soldee', paye: 142_000, reste: 0, ecart: -8_000 });
    expect(apres.previsions[0]!.montant).toBe(150_000);
  });
  it('n\'a aucun effet sur les soldes, revenus et dépenses réels', () => {
    const d = { ...courses, previsions: [...courses.previsions, prevision('prime', { type: 'revenu', montant: 900_000, categorieId: 'cat-salaire' })] };
    expect(soldes(d, '2026-12-31').total).toBe(500_000);
    expect(bilanMois(d.operations, '2026-03')).toMatchObject({ revenus: 0, depenses: 0 });
    expect(situation(d, JOUR).disponible).toBe(350_000);
  });
  it('confirme sans double comptage', () => {
    const d = payer(courses, 'courses', 160_000, true);
    expect(d.operations).toHaveLength(1);
    expect(bilanMois(d.operations, '2026-03').depenses).toBe(160_000);
    expect(resteDuMois(d, '2026-03').depenses).toBe(0);
    expect(soldePrevisionnel(d, '2026-03-31').solde).toBe(340_000);
    expect(suivre(d.previsions[0]!, d.operations).ecart).toBe(10_000);
  });
  it('gère les paiements partiels et garde la provision du reste', () => {
    let d = payer(courses, 'courses', 50_000, false);
    expect(suivre(d.previsions[0]!, d.operations)).toMatchObject({ etat: 'ouverte', paye: 50_000, reste: 100_000, provisionActive: 100_000 });
    expect(situation(d, JOUR)).toMatchObject({ soldeReel: 450_000, disponible: 350_000 });
    d = payer(d, 'courses', 100_000, false);
    expect(d.operations.map((o) => o.id)).toEqual(['pay-courses-1', 'pay-courses-2']);
    expect(suivre(d.previsions[0]!, d.operations)).toMatchObject({ etat: 'soldee', reste: 0, provisionActive: 0 });
  });
  it('recalcule tout quand un paiement est modifié ou supprimé', () => {
    const d = payer(courses, 'courses', 142_000, true);
    const modifie = { ...d, operations: [{ ...d.operations[0]!, montant: 149_000 }] };
    expect(suivre(modifie.previsions[0]!, modifie.operations)).toMatchObject({ etat: 'soldee', ecart: -1_000 });
    const supprime = appliquer(d, mutationsSuppression(d.operations[0]!, d));
    expect(suivre(supprime.previsions[0]!, supprime.operations)).toMatchObject({ etat: 'ouverte', reste: 150_000, provisionActive: 150_000 });
    // Même résultat si le paiement disparaît par une modification directe dans Sheets.
    expect(suivre(d.previsions[0]!, [])).toMatchObject({ etat: 'ouverte', provisionActive: 150_000 });
  });
  it('libère la provision à l\'annulation et ignore les brouillons', () => {
    for (const statut of ['annulee', 'ignoree', 'brouillon'] as const) {
      const d = { ...base, previsions: [prevision('x', { provision: 1000, statut })] };
      expect(situation(d, JOUR).reserve).toBe(0);
      expect(soldePrevisionnel(d, '2026-12-31').solde).toBe(500_000);
    }
  });
  it('ne soustrait pas deux fois une provision du solde prévisionnel', () => {
    const d = { ...courses, previsions: [...courses.previsions, prevision('paie', { type: 'revenu', montant: 200_000, date: '2026-04-01' })] };
    expect(soldePrevisionnel(d, '2026-03-31').solde).toBe(350_000);
    expect(soldePrevisionnel(d, '2026-04-01').solde).toBe(550_000);
  });
  it('avertit quand un compte ne couvre pas ses provisions', () => {
    const d = { ...base, previsions: [prevision('x', { montant: 600_000, provision: 600_000, compteId: 'banque' })] };
    expect(situation(d, JOUR)).toMatchObject({ disponible: -100_000, comptesInsuffisants: ['banque'] });
  });
  it('distingue réel, prévu et reste dans les budgets, sans compter la provision', () => {
    const d = { ...courses, operations: [op('a', { compteId: 'banque', montant: 20_000 })], budgets: [{ id: 'b', categorieId: 'cat-alimentation', mois: '2026-01', montant: 200_000, creeLe: '', modifieLe: '' }] };
    expect(budgetsAvecPrevisions(d, '2026-03')[0]).toMatchObject({ reel: 20_000, encorePrevu: 150_000, reste: 180_000, resteApresPrevisions: 30_000 });
  });
  it('n\'additionne jamais les articles aux dépenses', () => {
    const articles = [{ nom: 'Riz : 25 kg', montant: 90_000 }, { nom: 'Savon', montant: null }];
    expect(decoderArticles(encoderArticles(articles))).toEqual(articles);
    expect(nettoyerArticles([{ nom: ' Huile\n1 L ', montant: 5 }, { nom: ' ', montant: 3 }])).toEqual([{ nom: 'Huile 1 L', montant: 5 }]);
    const d = payer({ ...base, previsions: [prevision('c', { articles })] }, 'c', 100_000, true);
    expect(bilanMois(d.operations, '2026-03').depenses).toBe(100_000);
    expect(previsionsVersCsv(suivreToutes(d, JOUR), d)).toContain('150000;100000;0;0;-50000;Soldée');
  });
});

describe('récurrences', () => {
  it('ramène les échéances 29, 30 et 31 au dernier jour du mois', () => {
    expect(echeance('2026-02', 31)).toBe('2026-02-28');
    expect(echeance('2028-02', 30)).toBe('2028-02-29');
    expect(echeance('2026-04', 31)).toBe('2026-04-30');
    expect(echeance('2026-03', 31)).toBe('2026-03-31');
    const r = recurrence('loyer', { jour: 31, debut: '2026-01-15' });
    expect(moisOccurrences(r, '2026-04-30').map((m) => echeance(m, 31))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
  it('respecte début, fin et fréquence', () => {
    expect(moisOccurrences(recurrence('a', { debut: '2026-01-06', fin: '2026-04-04' }), '2027-01-01')).toEqual(['2026-02', '2026-03']);
    expect(moisOccurrences(recurrence('a', { frequence: 'trimestrielle' }), '2026-12-31')).toEqual(['2026-01', '2026-04', '2026-07', '2026-10']);
  });
  const abo = recurrence('abo', { debut: '2026-02-01', compteId: 'banque' });
  const d = { ...base, recurrences: [abo] };
  it('calcule des occurrences sans effet réel ni doublon une fois confirmées', () => {
    expect(soldes(d, '2026-12-31').total).toBe(500_000);
    const p = payer(d, idOccurrence('abo', '2026-02'), 50_000, true);
    const ids = previsionsJusqua(p, '2026-04-30').map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(3);
    expect(soldes(p, '2026-12-31').total).toBe(450_000);
  });
  it('modifie toutes les suivantes en préservant le passé, les paiements et les cas particuliers', () => {
    let x = payer(d, 'occ-abo-2026-04', 50_000, true, '2026-03-15');
    x = appliquer(x, [{ table: 'previsions', id: 'occ-abo-2026-05', contenu: { ...previsionsJusqua(x, '2026-05-31').find((p) => p.id === 'occ-abo-2026-05')!, montant: 12_345 } } as Mutation]);
    x = appliquer(x, modifierSuivantes(x, abo, { ...abo, montant: 60_000, jour: 20 }, '2026-04'));
    const m = Object.fromEntries(previsionsJusqua(x, '2026-06-30').map((p) => [p.occurrence, [p.montant, p.date]]));
    expect(m).toEqual({
      '2026-02': [50_000, '2026-02-05'], '2026-03': [50_000, '2026-03-05'], '2026-04': [50_000, '2026-04-05'],
      '2026-05': [12_345, '2026-05-05'], '2026-06': [60_000, '2026-06-20'],
    });
  });
  it('suspend les prochaines, garde les échéances dépassées et reprend sans rattrapage', () => {
    let x = appliquer(d, arreterRecurrence(d, abo, 'suspendu', JOUR));
    expect(previsionsJusqua(x, '2026-12-31').map((p) => p.occurrence)).toEqual(['2026-02', '2026-03']);
    x = appliquer(x, reprendreRecurrence(x.recurrences[0]!, '2026-07-10'));
    expect(previsionsJusqua(x, '2026-09-30').map((p) => p.occurrence)).toEqual(['2026-02', '2026-03', '2026-08', '2026-09']);
  });
});
