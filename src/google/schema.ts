import { normaliser } from '../domaine/calculs';
import type { Table } from '../domaine/types';

export const VERSION_SCHEMA = 1;
/** Écrit dans les tableurs déjà créés : ne pas renommer. */
export const MARQUEUR_APPLICATION = 'suivi-depenses-pwa';

export type Valeur = string | number | boolean | null;
export type Cellules = Record<string, Valeur>;
type Format = 'texte' | 'date' | 'montant';

export interface Colonne {
  cle: string;
  titre: string;
  format: Format;
  /** Colonne gérée par l'application : à ne pas modifier dans Sheets. */
  technique?: true;
}

const TECH = [
  { cle: 'creeLe', titre: 'Créé le', format: 'texte', technique: true },
  { cle: 'modifieLe', titre: 'Modifié le', format: 'texte', technique: true },
] as const satisfies Colonne[];
const ID = { cle: 'id', titre: 'Identifiant', format: 'texte', technique: true } as const satisfies Colonne;

export const COLONNES: Record<Table, readonly Colonne[]> = {
  comptes: [
    { cle: 'nom', titre: 'Nom', format: 'texte' },
    { cle: 'type', titre: 'Type', format: 'texte' },
    { cle: 'soldeInitial', titre: 'Solde initial (Ar)', format: 'montant' },
    { cle: 'dateSoldeInitial', titre: 'Date du solde initial', format: 'date' },
    { cle: 'archive', titre: 'Archivé', format: 'texte' },
    ID, ...TECH,
  ],
  categories: [
    { cle: 'nom', titre: 'Nom', format: 'texte' },
    { cle: 'type', titre: 'Type', format: 'texte' },
    { cle: 'archive', titre: 'Archivé', format: 'texte' },
    ID, ...TECH,
  ],
  recurrences: [
    { cle: 'libelle', titre: 'Libellé', format: 'texte' },
    { cle: 'type', titre: 'Type', format: 'texte' },
    { cle: 'montant', titre: 'Montant habituel (Ar)', format: 'montant' },
    { cle: 'categorie', titre: 'Catégorie', format: 'texte' },
    { cle: 'compte', titre: 'Compte par défaut', format: 'texte' },
    { cle: 'frequence', titre: 'Fréquence', format: 'texte' },
    { cle: 'jour', titre: 'Jour d\'échéance', format: 'montant' },
    { cle: 'debut', titre: 'Date de début', format: 'date' },
    { cle: 'fin', titre: 'Date de fin', format: 'date' },
    { cle: 'statut', titre: 'État', format: 'texte' },
    ID,
    { cle: 'categorieId', titre: 'Réf. catégorie', format: 'texte', technique: true },
    { cle: 'compteId', titre: 'Réf. compte', format: 'texte', technique: true },
    ...TECH,
  ],
  previsions: [
    { cle: 'date', titre: 'Échéance', format: 'date' },
    { cle: 'libelle', titre: 'Libellé', format: 'texte' },
    { cle: 'type', titre: 'Type', format: 'texte' },
    { cle: 'montant', titre: 'Montant estimé (Ar)', format: 'montant' },
    { cle: 'categorie', titre: 'Catégorie', format: 'texte' },
    { cle: 'compte', titre: 'Compte envisagé', format: 'texte' },
    { cle: 'provision', titre: 'Provision (Ar)', format: 'montant' },
    { cle: 'statut', titre: 'État', format: 'texte' },
    { cle: 'note', titre: 'Note', format: 'texte' },
    { cle: 'articles', titre: 'Articles', format: 'texte' },
    ID,
    { cle: 'categorieId', titre: 'Réf. catégorie', format: 'texte', technique: true },
    { cle: 'compteId', titre: 'Réf. compte', format: 'texte', technique: true },
    { cle: 'recurrenceId', titre: 'Réf. récurrence', format: 'texte', technique: true },
    { cle: 'occurrence', titre: 'Mois d\'occurrence', format: 'texte', technique: true },
    ...TECH,
  ],
  budgets: [
    { cle: 'categorie', titre: 'Catégorie', format: 'texte' },
    { cle: 'mois', titre: 'À partir du mois', format: 'texte' },
    { cle: 'montant', titre: 'Budget mensuel (Ar)', format: 'montant' },
    ID,
    { cle: 'categorieId', titre: 'Réf. catégorie', format: 'texte', technique: true },
    ...TECH,
  ],
  operations: [
    { cle: 'date', titre: 'Date', format: 'date' },
    { cle: 'type', titre: 'Type', format: 'texte' },
    { cle: 'montant', titre: 'Montant (Ar)', format: 'montant' },
    { cle: 'categorie', titre: 'Catégorie', format: 'texte' },
    { cle: 'compte', titre: 'Compte', format: 'texte' },
    { cle: 'compteDestination', titre: 'Compte destination', format: 'texte' },
    { cle: 'note', titre: 'Note', format: 'texte' },
    { cle: 'supprime', titre: 'Supprimé', format: 'texte' },
    ID,
    { cle: 'categorieId', titre: 'Réf. catégorie', format: 'texte', technique: true },
    { cle: 'compteId', titre: 'Réf. compte', format: 'texte', technique: true },
    { cle: 'compteDestinationId', titre: 'Réf. destination', format: 'texte', technique: true },
    { cle: 'lieA', titre: 'Lié au transfert', format: 'texte', technique: true },
    { cle: 'previsionId', titre: 'Réf. prévision', format: 'texte', technique: true },
    ...TECH,
  ],
};

export const ONGLETS: Record<Table, string> = {
  comptes: 'Comptes',
  categories: 'Catégories',
  recurrences: 'Récurrences',
  previsions: 'Prévisions',
  budgets: 'Budgets',
  operations: 'Opérations',
};
export const ONGLET_PARAMETRES = 'Paramètres';

export interface Ligne {
  /** Numéro de ligne affiché dans Sheets (1 = en-têtes). */
  numero: number;
  cellules: Cellules;
}
export interface Feuille {
  sheetId: number;
  /** Position (0 = A) de chaque colonne connue ; l'utilisateur peut les déplacer. */
  positions: Record<string, number>;
  lignes: Ligne[];
}
export interface Instantane {
  titre: string;
  feuilles: Record<Table, Feuille>;
}

/** Le tableur ne peut pas être lu sans risque : on arrête tout, rien n'est modifié ni supprimé. */
export class ErreurSchema extends Error {
  constructor(readonly raisons: string[]) {
    super(raisons.join(' '));
    this.name = 'ErreurSchema';
  }
}

export function lireParametres(valeurs: Valeur[][], raisons: string[]): void {
  const p = new Map(valeurs.map((l) => [normaliser(String(l[0] ?? '')), l[1] ?? null]));
  if (p.get('application') !== MARQUEUR_APPLICATION) {
    raisons.push(`L'onglet « ${ONGLET_PARAMETRES} » n'indique pas que ce tableur appartient à cette application.`);
    return;
  }
  const version = Number(p.get('version_schema'));
  if (!Number.isInteger(version) || version < 1) raisons.push('La version de schéma est illisible.');
  else if (version > VERSION_SCHEMA) {
    raisons.push(`Ce tableur utilise le schéma ${version}, plus récent que celui de l'application (${VERSION_SCHEMA}). Mettez l'application à jour.`);
  }
}

export function lireFeuille(table: Table, sheetId: number, valeurs: Valeur[][], raisons: string[]): Feuille {
  const entetes = (valeurs[0] ?? []).map((v) => normaliser(String(v ?? '')));
  const positions: Record<string, number> = {};
  for (const col of COLONNES[table]) {
    const titre = normaliser(col.titre);
    const i = entetes.indexOf(titre);
    if (i < 0) raisons.push(`Onglet « ${ONGLETS[table]} » : colonne « ${col.titre} » introuvable.`);
    else if (entetes.lastIndexOf(titre) !== i) raisons.push(`Onglet « ${ONGLETS[table]} » : colonne « ${col.titre} » en double.`);
    else positions[col.cle] = i;
  }
  const lignes: Ligne[] = [];
  valeurs.forEach((ligne, i) => {
    if (i === 0) return;
    const cellules: Cellules = {};
    let vide = true;
    for (const [cle, pos] of Object.entries(positions)) {
      const v = ligne[pos] ?? null;
      cellules[cle] = v === '' ? null : v;
      if (cellules[cle] !== null) vide = false;
    }
    if (!vide) lignes.push({ numero: i + 1, cellules });
  });
  return { sheetId, positions, lignes };
}
