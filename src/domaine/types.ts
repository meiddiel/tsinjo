/** Date financière civile « AAAA-MM-JJ », sans heure ni fuseau. */
export type DateIso = string;
/** Mois civil « AAAA-MM ». */
export type MoisIso = string;

export const TYPES_COMPTE = ['especes', 'mvola', 'orange', 'airtel', 'banque', 'autre'] as const;
export type TypeCompte = (typeof TYPES_COMPTE)[number];

export type TypeCategorie = 'depense' | 'revenu';
export type TypeOperation = 'depense' | 'revenu' | 'transfert';

/** Horodatages techniques : informatifs, jamais utilisés pour détecter un changement. */
export interface Technique {
  creeLe: string;
  modifieLe: string;
}

export interface Compte extends Technique {
  nom: string;
  type: TypeCompte;
  /** Entier en ariary ; peut être négatif (découvert). */
  soldeInitial: number;
  dateSoldeInitial: DateIso;
  archive: boolean;
}

export interface Categorie extends Technique {
  nom: string;
  type: TypeCategorie;
  archive: boolean;
}

export interface Operation extends Technique {
  type: TypeOperation;
  date: DateIso;
  /** Entier strictement positif en ariary. */
  montant: number;
  /** null uniquement pour un transfert. */
  categorieId: string | null;
  /** Compte débité (dépense, transfert) ou crédité (revenu). */
  compteId: string;
  /** Renseigné uniquement pour un transfert. */
  compteDestinationId: string | null;
  note: string;
  /** Pour des frais : identifiant du transfert d'origine. */
  lieA: string | null;
  /** Prévision que cette opération réelle paie ou encaisse. */
  previsionId: string | null;
  /** Marqueur de suppression (la ligne reste dans Sheets). */
  supprime: boolean;
}

/** Budget applicable à partir de `mois`, jusqu'au budget suivant de la même catégorie. 0 = plus de budget. */
export interface Budget extends Technique {
  categorieId: string;
  mois: MoisIso;
  montant: number;
}

export const STATUTS_PREVISION = ['brouillon', 'planifiee', 'soldee', 'annulee', 'ignoree'] as const;
export type StatutPrevision = (typeof STATUTS_PREVISION)[number];

export interface Article {
  nom: string;
  /** Estimation indicative ; jamais comptée comme une dépense. */
  montant: number | null;
}

/** Intention de dépense ou de revenu. N'a JAMAIS d'effet sur les soldes réels. */
export interface Prevision extends Technique {
  type: TypeCategorie;
  libelle: string;
  /** Estimation : conservée telle quelle après paiement, pour mesurer l'écart. */
  montant: number;
  date: DateIso;
  categorieId: string;
  /** Compte envisagé ; c'est aussi celui auquel la provision est affectée. */
  compteId: string | null;
  note: string;
  /** Montant réservé à l'origine ; 0 = sans provision. */
  provision: number;
  statut: StatutPrevision;
  articles: Article[];
  /** Modèle d'origine et mois théorique, pour une occurrence récurrente. */
  recurrenceId: string | null;
  occurrence: MoisIso | null;
}

export const FREQUENCES = { mensuelle: 1, bimestrielle: 2, trimestrielle: 3, semestrielle: 6, annuelle: 12 } as const;
export type Frequence = keyof typeof FREQUENCES;
export type StatutRecurrence = 'actif' | 'suspendu' | 'archive';

export interface Recurrence extends Technique {
  type: TypeCategorie;
  libelle: string;
  montant: number;
  categorieId: string;
  compteId: string | null;
  frequence: Frequence;
  /** 1 à 31 ; ramené au dernier jour du mois si nécessaire. */
  jour: number;
  debut: DateIso;
  fin: DateIso | null;
  statut: StatutRecurrence;
}

export interface ParTable {
  recurrences: Recurrence;
  previsions: Prevision;
  comptes: Compte;
  categories: Categorie;
  budgets: Budget;
  operations: Operation;
}
export type Table = keyof ParTable;
/** Ordre important : les références (comptes, catégories) sont traitées avant ce qui les utilise. */
export const TABLES: readonly Table[] = ['comptes', 'categories', 'recurrences', 'previsions', 'budgets', 'operations'];

export type AvecId<T> = T & { id: string };

export interface Donnees {
  comptes: AvecId<Compte>[];
  categories: AvecId<Categorie>[];
  budgets: AvecId<Budget>[];
  recurrences: AvecId<Recurrence>[];
  /** Prévisions enregistrées ; voir `previsionsJusqua` pour inclure les occurrences récurrentes à venir. */
  previsions: AvecId<Prevision>[];
  /** Sans les opérations supprimées. */
  operations: AvecId<Operation>[];
}

export const LIBELLES_TYPE_COMPTE: Record<TypeCompte, string> = {
  especes: 'Espèces',
  mvola: 'MVola',
  orange: 'Orange Money',
  airtel: 'Airtel Money',
  banque: 'Banque',
  autre: 'Autre',
};
export const LIBELLES_TYPE_OPERATION: Record<TypeOperation, string> = {
  depense: 'Dépense',
  revenu: 'Revenu',
  transfert: 'Transfert',
};
export const LIBELLES_STATUT_PREVISION: Record<StatutPrevision, string> = {
  brouillon: 'Brouillon', planifiee: 'Planifiée', soldee: 'Soldée', annulee: 'Annulée', ignoree: 'Ignorée',
};
export const LIBELLES_FREQUENCE: Record<Frequence, string> = {
  mensuelle: 'Tous les mois', bimestrielle: 'Tous les 2 mois', trimestrielle: 'Tous les 3 mois', semestrielle: 'Tous les 6 mois', annuelle: 'Tous les ans',
};
export const LIBELLES_STATUT_RECURRENCE: Record<StatutRecurrence, string> = { actif: 'Actif', suspendu: 'Suspendu', archive: 'Archivé' };
