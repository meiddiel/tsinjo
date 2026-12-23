import { mutation, type Mutation } from '../stockage/depot';
import { nouvelId } from '../stockage/base';
import { NOTE_MAX, nettoyerTexte } from '../google/codec';
import { estMontantPositif } from './argent';
import { estDateValide } from './dates';
import { CATEGORIE_FRAIS } from './defauts';
import { reouverture } from './previsions';
import type { AvecId, Donnees, Operation } from './types';

export interface SaisieOperation {
  id: string;
  type: Operation['type'];
  montant: number | null;
  date: string;
  categorieId: string;
  compteId: string;
  compteDestinationId: string;
  note: string;
  /** Transferts : 0 = sans frais, null = saisie illisible. */
  frais: number | null;
  compteFraisId: string;
}
export type Erreurs = Partial<Record<keyof SaisieOperation, string>>;

export const fraisDe = (d: Donnees, transfertId: string) => d.operations.filter((o) => o.lieA === transfertId);

export function validerOperation(s: SaisieOperation, d: Donnees): Erreurs {
  const e: Erreurs = {};
  const compte = (id: string) => d.comptes.some((c) => c.id === id);
  if (!estMontantPositif(s.montant)) e.montant = 'Saisissez un montant entier supérieur à 0.';
  if (!estDateValide(s.date)) e.date = 'Choisissez une date valide.';
  if (!compte(s.compteId)) e.compteId = 'Choisissez un compte.';
  if (s.type === 'transfert') {
    if (!compte(s.compteDestinationId)) e.compteDestinationId = 'Choisissez le compte à créditer.';
    else if (s.compteDestinationId === s.compteId) e.compteDestinationId = 'Choisissez deux comptes différents.';
    if (s.frais === null || (s.frais !== 0 && !estMontantPositif(s.frais))) e.frais = 'Les frais doivent être un nombre entier.';
    else if (s.frais > 0 && !compte(s.compteFraisId)) e.compteFraisId = 'Choisissez le compte qui paie les frais.';
  } else if (!d.categories.some((c) => c.id === s.categorieId && c.type === s.type)) e.categorieId = 'Choisissez une catégorie.';
  return e;
}

/** Produit toutes les composantes d'une opération ; elles sont enregistrées ensemble. */
export function mutationsOperation(s: SaisieOperation, d: Donnees): Mutation[] {
  const transfert = s.type === 'transfert';
  const commun = { date: s.date, creeLe: '', modifieLe: '', supprime: false };
  const existant = d.operations.find((o) => o.id === s.id);
  const m: Mutation[] = [
    mutation('operations', s.id, {
      ...commun, type: s.type, montant: s.montant!, categorieId: transfert ? null : s.categorieId, compteId: s.compteId,
      compteDestinationId: transfert ? s.compteDestinationId : null, note: nettoyerTexte(s.note, NOTE_MAX),
      lieA: s.type === 'depense' ? (existant?.lieA ?? null) : null,
      previsionId: transfert ? null : (existant?.previsionId ?? null),
    }),
  ];
  if (!transfert) return m;
  const anciens = fraisDe(d, s.id);
  const [premier, ...autres] = anciens;
  if (s.frais) {
    m.push(mutation('operations', premier?.id ?? `${s.id}-frais`, {
      ...commun, type: 'depense', montant: s.frais, categorieId: premier?.categorieId ?? categorieFrais(d), compteId: s.compteFraisId,
      compteDestinationId: null, note: premier?.note ?? 'Frais de transfert', lieA: s.id, previsionId: null,
    }));
  } else if (premier) m.push(suppression(premier));
  return [...m, ...autres.map(suppression)];
}

function categorieFrais(d: Donnees): string {
  const c = d.categories.find((x) => x.id === CATEGORIE_FRAIS) ?? d.categories.find((x) => x.type === 'depense' && !x.archive);
  if (!c) throw new Error('Aucune catégorie de dépense disponible pour les frais.');
  return c.id;
}

const suppression = ({ id, ...o }: AvecId<Operation>): Mutation => mutation('operations', id, { ...o, supprime: true });

export function mutationsSuppression(op: AvecId<Operation>, d: Donnees): Mutation[] {
  return [...[op, ...(op.type === 'transfert' ? fraisDe(d, op.id) : [])].map(suppression), ...reouverture(op, d)];
}

export function mutationBudget(d: Donnees, categorieId: string, mois: string, montant: number): Mutation {
  const existant = d.budgets.find((b) => b.categorieId === categorieId && b.mois === mois);
  // Identifiant déterministe : téléphone et ordinateur visent la même ligne. Il peut toutefois être
  // déjà pris si le mois ou la catégorie de cette ligne a été changé dans Sheets.
  const prevu = `bud-${categorieId}-${mois}`;
  const id = existant?.id ?? (d.budgets.some((b) => b.id === prevu) ? nouvelId('bud-') : prevu);
  return mutation('budgets', id, { categorieId, mois, montant, creeLe: '', modifieLe: '' });
}
