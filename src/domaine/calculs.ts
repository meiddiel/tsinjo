import { moisDe } from './dates';
import type { AvecId, Budget, Compte, DateIso, Donnees, MoisIso, Operation } from './types';

/**
 * Effet d'une opération sur un compte. Les frais de transfert sont des dépenses distinctes :
 * ils passent par la branche « depense ».
 */
export function effetSurCompte(op: Operation, compteId: string): number {
  if (op.supprime) return 0;
  switch (op.type) {
    case 'depense':
      return op.compteId === compteId ? -op.montant : 0;
    case 'revenu':
      return op.compteId === compteId ? op.montant : 0;
    case 'transfert':
      return (op.compteDestinationId === compteId ? op.montant : 0) - (op.compteId === compteId ? op.montant : 0);
  }
}

/**
 * RÈGLE DU SOLDE INITIAL. Le solde initial est l'argent présent sur le compte AU DÉBUT de sa date
 * (ou au moment du relevé ce jour-là, tant qu'on ne saisit pas ce qui l'a précédé).
 *  - opération antérieure à cette date : déjà comprise dans le solde initial, donc ignorée ici
 *    (elle compte tout de même dans les revenus/dépenses de son mois) ;
 *  - opération du jour même ou postérieure : prise en compte, jusqu'à `jusquA` inclus.
 */
export function soldeCompte(compte: AvecId<Compte>, operations: readonly Operation[], jusquA: DateIso): number {
  let solde = compte.soldeInitial;
  for (const op of operations) {
    if (op.date < compte.dateSoldeInitial || op.date > jusquA) continue;
    solde += effetSurCompte(op, compte.id);
  }
  return solde;
}

export interface SoldeDeCompte {
  compte: AvecId<Compte>;
  solde: number;
}

export function soldes(d: Donnees, jusquA: DateIso): { parCompte: SoldeDeCompte[]; total: number } {
  const parCompte = d.comptes.map((compte) => ({ compte, solde: soldeCompte(compte, d.operations, jusquA) }));
  return { parCompte, total: parCompte.reduce((s, x) => s + x.solde, 0) };
}

export interface BilanMois {
  revenus: number;
  depenses: number;
  difference: number;
  /** Trié par montant décroissant. */
  parCategorie: { categorieId: string; montant: number }[];
}

/** Transferts et soldes initiaux n'entrent jamais dans ces totaux. */
export function bilanMois(operations: readonly Operation[], mois: MoisIso): BilanMois {
  let revenus = 0;
  let depenses = 0;
  const cat = new Map<string, number>();
  for (const op of operations) {
    if (op.supprime || moisDe(op.date) !== mois) continue;
    if (op.type === 'revenu') revenus += op.montant;
    else if (op.type === 'depense') {
      depenses += op.montant;
      const c = op.categorieId ?? '';
      cat.set(c, (cat.get(c) ?? 0) + op.montant);
    }
  }
  return {
    revenus,
    depenses,
    difference: revenus - depenses,
    parCategorie: [...cat].map(([categorieId, montant]) => ({ categorieId, montant })).sort((a, b) => b.montant - a.montant),
  };
}

/** Budget en vigueur : le plus récent dont le mois de début est inférieur ou égal au mois demandé. */
export function budgetEnVigueur(budgets: readonly Budget[], categorieId: string, mois: MoisIso): number {
  let choisi: Budget | null = null;
  for (const b of budgets) {
    if (b.categorieId === categorieId && b.mois <= mois && (!choisi || b.mois > choisi.mois)) choisi = b;
  }
  return choisi?.montant ?? 0;
}

export interface SuiviBudget {
  categorieId: string;
  prevu: number;
  reel: number;
  /** Négatif en cas de dépassement. */
  reste: number;
  /** Pourcentage entier, arrondi vers le bas : 100 n'apparaît que lorsque le budget est atteint. */
  pourcentage: number;
}

export function suiviBudgets(d: Donnees, mois: MoisIso): SuiviBudget[] {
  const reel = new Map(bilanMois(d.operations, mois).parCategorie.map((x) => [x.categorieId, x.montant]));
  return d.categories
    .filter((c) => c.type === 'depense')
    .map((c) => ({ categorieId: c.id, prevu: budgetEnVigueur(d.budgets, c.id, mois), reel: reel.get(c.id) ?? 0 }))
    .filter((x) => x.prevu > 0)
    .map((x) => ({ ...x, reste: x.prevu - x.reel, pourcentage: Math.floor((x.reel * 100) / x.prevu) }));
}

export interface Filtres {
  texte: string;
  du: DateIso | '';
  au: DateIso | '';
  categorieId: string;
  compteId: string;
  type: Operation['type'] | '';
}
export const FILTRES_VIDES: Filtres = { texte: '', du: '', au: '', categorieId: '', compteId: '', type: '' };

/** Recherche insensible aux accents et à la casse. */
export function normaliser(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

export function filtrer(d: Donnees, f: Filtres): AvecId<Operation>[] {
  const texte = normaliser(f.texte);
  const noms = new Map([...d.categories, ...d.comptes].map((x) => [x.id, x.nom]));
  return d.operations.filter((op) => {
    if (f.type && op.type !== f.type) return false;
    if (f.du && op.date < f.du) return false;
    if (f.au && op.date > f.au) return false;
    if (f.categorieId && op.categorieId !== f.categorieId) return false;
    if (f.compteId && op.compteId !== f.compteId && op.compteDestinationId !== f.compteId) return false;
    if (!texte) return true;
    const cible = [
      op.note, noms.get(op.categorieId ?? '') ?? '', noms.get(op.compteId) ?? '',
      noms.get(op.compteDestinationId ?? '') ?? '', op.type === 'transfert' ? 'transfert' : '', op.lieA ? 'frais de transfert' : '',
    ].join(' ');
    return normaliser(cible).includes(texte);
  });
}

/** Plus récentes d'abord ; à date égale, dernière créée d'abord. */
export function trierOperations(ops: AvecId<Operation>[]): AvecId<Operation>[] {
  return [...ops].sort((a, b) => b.date.localeCompare(a.date) || b.creeLe.localeCompare(a.creeLe) || a.id.localeCompare(b.id));
}
