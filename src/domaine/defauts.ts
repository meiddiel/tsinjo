import type { Categorie, Technique, TypeCategorie, TypeCompte } from './types';

export const CATEGORIE_FRAIS = 'cat-frais-financiers';

/** Identifiants fixes : deux appareils ne peuvent pas créer deux fois la même catégorie initiale. */
const CATEGORIES: readonly [string, string, TypeCategorie][] = [
  ['cat-alimentation', 'Alimentation', 'depense'],
  ['cat-transport', 'Transport', 'depense'],
  ['cat-logement', 'Logement', 'depense'],
  ['cat-eau-electricite', 'Eau et électricité', 'depense'],
  ['cat-telephone-internet', 'Téléphone et Internet', 'depense'],
  ['cat-sante', 'Santé', 'depense'],
  ['cat-famille', 'Famille', 'depense'],
  ['cat-loisirs', 'Loisirs', 'depense'],
  ['cat-achats', 'Achats', 'depense'],
  [CATEGORIE_FRAIS, 'Frais financiers', 'depense'],
  ['cat-autres-depenses', 'Autres dépenses', 'depense'],
  ['cat-salaire', 'Salaire', 'revenu'],
  ['cat-activite', 'Activité complémentaire', 'revenu'],
  ['cat-cadeau', 'Cadeau', 'revenu'],
  ['cat-autres-revenus', 'Autres revenus', 'revenu'],
];

export function categoriesInitiales(maintenant: string): { id: string; contenu: Categorie }[] {
  const t: Technique = { creeLe: maintenant, modifieLe: maintenant };
  return CATEGORIES.map(([id, nom, type]) => ({ id, contenu: { nom, type, archive: false, ...t } }));
}

export const COMPTES_PROPOSES: readonly { type: TypeCompte; nom: string }[] = [
  { type: 'especes', nom: 'Espèces' },
  { type: 'mvola', nom: 'MVola' },
  { type: 'orange', nom: 'Orange Money' },
  { type: 'airtel', nom: 'Airtel Money' },
  { type: 'banque', nom: 'Banque' },
];
