import { categoriesInitiales } from '../domaine/defauts';
import { aujourdhui, decalerJours, moisDe } from '../domaine/dates';
import type { Operation } from '../domaine/types';
import { mutation, type Mutation } from '../stockage/depot';

/** Données entièrement fictives, placées dans une base séparée et jamais synchronisées. */
export function donneesDemo(): Mutation[] {
  const jour = aujourdhui();
  const t = { creeLe: '', modifieLe: '' };
  const il = (n: number) => decalerJours(jour, -n);
  const depart = il(40);
  const op = (i: number, o: Partial<Operation> & Pick<Operation, 'type' | 'date' | 'montant' | 'compteId'>): Mutation =>
    mutation('operations', `demo-op-${i}`, { categorieId: null, compteDestinationId: null, note: '', lieA: null, previsionId: null, supprime: false, ...t, ...o });
  return [
    ...categoriesInitiales('').map((c) => mutation('categories', c.id, c.contenu)),
    mutation('comptes', 'demo-especes', { nom: 'Espèces', type: 'especes', soldeInitial: 80_000, dateSoldeInitial: depart, archive: false, ...t }),
    mutation('comptes', 'demo-mvola', { nom: 'MVola', type: 'mvola', soldeInitial: 250_000, dateSoldeInitial: depart, archive: false, ...t }),
    mutation('comptes', 'demo-banque', { nom: 'Banque', type: 'banque', soldeInitial: 900_000, dateSoldeInitial: depart, archive: false, ...t }),
    op(1, { type: 'revenu', date: il(32), montant: 1_200_000, compteId: 'demo-banque', categorieId: 'cat-salaire', note: 'Salaire fictif' }),
    op(2, { type: 'depense', date: il(30), montant: 350_000, compteId: 'demo-banque', categorieId: 'cat-logement', note: 'Loyer fictif' }),
    op(3, { type: 'depense', date: il(12), montant: 45_000, compteId: 'demo-mvola', categorieId: 'cat-telephone-internet' }),
    op(4, { type: 'transfert', date: il(2), montant: 100_000, compteId: 'demo-mvola', compteDestinationId: 'demo-especes' }),
    op(5, { type: 'depense', date: il(2), montant: 1_000, compteId: 'demo-mvola', categorieId: 'cat-frais-financiers', note: 'Frais de transfert', lieA: 'demo-op-4' }),
    op(6, { type: 'depense', date: il(1), montant: 32_500, compteId: 'demo-especes', categorieId: 'cat-alimentation', note: 'Marché' }),
    op(7, { type: 'depense', date: jour, montant: 2_000, compteId: 'demo-especes', categorieId: 'cat-transport', note: 'Taxi-be' }),
    op(8, { type: 'revenu', date: jour, montant: 150_000, compteId: 'demo-mvola', categorieId: 'cat-activite' }),
    mutation('budgets', 'demo-b1', { categorieId: 'cat-alimentation', mois: moisDe(depart), montant: 300_000, ...t }),
    mutation('budgets', 'demo-b2', { categorieId: 'cat-transport', mois: moisDe(depart), montant: 1_500, ...t }),
  ];
}
