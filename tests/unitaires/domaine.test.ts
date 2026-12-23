import { describe, expect, it } from 'vitest';
import { formaterAr, lireMontant } from '../../src/domaine/argent';
import { mutationsOperation, mutationsSuppression, validerOperation, type SaisieOperation } from '../../src/domaine/actions';
import { bilanMois, filtrer, FILTRES_VIDES, soldeCompte, soldes, suiviBudgets } from '../../src/domaine/calculs';
import { versCsv } from '../../src/domaine/csv';
import { aujourdhui, decalerMois, depuisSerie, dernierJour, estDateValide, moisDe, versSerie } from '../../src/domaine/dates';
import type { AvecId, Operation } from '../../src/domaine/types';
import { compte, donnees, op } from '../outils/fabrique';

const especes = compte('especes', 50_000);
const mvola = compte('mvola', 500_000);
const base = donnees({ comptes: [especes, mvola] });
const saisie = (p: Partial<SaisieOperation>): SaisieOperation => ({
  id: 't1', type: 'transfert', montant: 100_000, date: '2026-03-10', categorieId: '', compteId: 'mvola', compteDestinationId: 'especes', note: '', frais: 1000, compteFraisId: 'mvola', ...p,
});
const appliquer = (d: typeof base, ms: ReturnType<typeof mutationsOperation>) => {
  const o = new Map(d.operations.map((x) => [x.id, x]));
  for (const x of ms) if (x.table === 'operations') o.set(x.id, { ...(x.contenu as Operation), id: x.id });
  return { ...d, operations: [...o.values()].filter((x) => !x.supprime) as AvecId<Operation>[] };
};

describe('montants', () => {
  it('accepte des entiers et refuse toute écriture ambiguë', () => {
    expect(lireMontant('12 500')).toBe(12_500);
    expect(lireMontant('12\u202f500 Ar')).toBe(12_500);
    for (const x of ['12,5', '1.500', '1e5', '', 'abc', '--3', '99999999999999']) expect(lireMontant(x)).toBeNull();
  });
  it('affiche des milliers groupés', () => expect(formaterAr(-1_234_567)).toBe('−1\u202f234\u202f567\u00a0Ar'));
});

describe('dates à Antananarivo (les tests tournent avec TZ=America/Los_Angeles)', () => {
  it('change de jour et de mois à minuit local (21 h UTC)', () => {
    expect(aujourdhui(new Date('2026-01-31T20:59:59Z'))).toBe('2026-01-31');
    expect(aujourdhui(new Date('2026-01-31T21:00:00Z'))).toBe('2026-02-01');
    expect(aujourdhui(new Date('2026-12-31T21:00:00Z'))).toBe('2027-01-01');
  });
  it('gère mois, années bissextiles et numéros de série Sheets', () => {
    expect(decalerMois('2026-01', -1)).toBe('2025-12');
    expect(dernierJour('2028-02')).toBe('2028-02-29');
    expect(estDateValide('2026-02-29')).toBe(false);
    expect(versSerie('2026-01-01')).toBe(46_023);
    expect(depuisSerie(versSerie('2026-03-10') + 0.7)).toBe('2026-03-10');
  });
});

describe('soldes', () => {
  it('ignore les opérations antérieures au solde initial, compte celles du jour même', () => {
    const c = compte('especes', 50_000, { dateSoldeInitial: '2026-03-10' });
    const ops = [op('a', { date: '2026-03-09', montant: 7 }), op('b', { date: '2026-03-10', montant: 1_000 }), op('c', { date: '2026-03-11', type: 'revenu', montant: 500 })];
    expect(soldeCompte(c, ops, '2026-03-31')).toBe(49_500);
    expect(bilanMois(ops, '2026-03').depenses).toBe(1_007);
  });
  it('exclut les opérations futures du solde actuel', () => expect(soldeCompte(especes, [op('a', { date: '2026-04-01' })], '2026-03-31')).toBe(50_000));
  it('ne compte pas le solde initial comme un revenu', () => expect(bilanMois([], '2026-01').revenus).toBe(0));
  it('range les opérations dans le bon mois', () => {
    const ops = [op('a', { date: '2026-02-28', montant: 1 }), op('b', { date: '2026-03-01', montant: 2 }), op('c', { date: '2026-03-31', montant: 4 }), op('d', { date: '2026-04-01', montant: 8 })];
    expect(bilanMois(ops, moisDe('2026-03-15')).depenses).toBe(6);
  });
});

describe('transferts', () => {
  it('applique l\'exemple du cahier des charges : 100 000 Ar + 1 000 Ar de frais', () => {
    const d = appliquer(base, mutationsOperation(saisie({}), base));
    expect(soldeCompte(mvola, d.operations, '2026-03-31')).toBe(500_000 - 101_000);
    expect(soldeCompte(especes, d.operations, '2026-03-31')).toBe(150_000);
    expect(bilanMois(d.operations, '2026-03')).toMatchObject({ depenses: 1000, revenus: 0 });
    expect(soldes(d, '2026-03-31').total).toBe(549_000);
  });
  it('garde ses composantes cohérentes à la modification et à la suppression', () => {
    let d = appliquer(base, mutationsOperation(saisie({}), base));
    d = appliquer(d, mutationsOperation(saisie({ montant: 20_000, frais: 300, compteFraisId: 'especes' }), d));
    expect(d.operations).toHaveLength(2);
    expect(soldes(d, '2026-03-31').parCompte.map((x) => x.solde)).toEqual([69_700, 480_000]);
    const sansFrais = appliquer(d, mutationsOperation(saisie({ frais: 0 }), d));
    expect(sansFrais.operations).toHaveLength(1);
    expect(appliquer(d, mutationsSuppression(d.operations.find((o) => o.type === 'transfert')!, d)).operations).toHaveLength(0);
  });
  it('refuse deux comptes identiques et un montant nul', () => {
    expect(validerOperation(saisie({ compteDestinationId: 'mvola', montant: 0 }), base)).toHaveProperty('compteDestinationId');
    expect(validerOperation(saisie({ montant: 0 }), base)).toHaveProperty('montant');
  });
});

describe('budgets', () => {
  const b = (mois: string, montant: number) => ({ id: mois, categorieId: 'cat-alimentation', mois, montant, creeLe: '', modifieLe: '' });
  it('applique le dernier budget défini, signale le dépassement et ne touche pas aux soldes', () => {
    const d = { ...base, budgets: [b('2026-01', 10_000), b('2026-03', 900)], operations: [op('a')] };
    expect(suiviBudgets(d, '2026-02')[0]).toMatchObject({ prevu: 10_000, reel: 0, reste: 10_000 });
    expect(suiviBudgets(d, '2026-03')[0]).toMatchObject({ prevu: 900, reel: 1000, reste: -100, pourcentage: 111 });
    expect(suiviBudgets({ ...d, budgets: [...d.budgets, b('2026-04', 0)] }, '2026-05')).toEqual([]);
    expect(soldes(d, '2026-03-31').total).toBe(549_000);
  });
});

describe('recherche et export', () => {
  const d = donnees({ comptes: [compte('c1', 0, { nom: '=cmd()' })], operations: [op('x', { compteId: 'c1', note: '=HYPERLINK("http://x";"é")' }), op('y', { compteId: 'c1', note: 'Riz' })] });
  it('cherche sans tenir compte des accents', () => {
    expect(filtrer(d, { ...FILTRES_VIDES, texte: 'ALIMENTATION' })).toHaveLength(2);
    expect(filtrer(d, { ...FILTRES_VIDES, texte: 'riz', du: '2026-03-10', au: '2026-03-10' })).toHaveLength(1);
  });
  it('neutralise les formules, protège les guillemets et garde les accents', () => {
    const csv = versCsv(d.operations, d);
    expect(csv.startsWith('\uFEFFDate;Type;Montant (Ar);Catégorie')).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""http://x"";""é"")"');
    expect(csv).toContain(";'=cmd();");
    expect(csv).toContain('2026-03-10;Dépense;1000;');
  });
});
