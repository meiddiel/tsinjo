import type { Budget, Categorie, Compte, Operation, ParTable, Prevision, Recurrence, Table } from '../domaine/types';

/**
 * Représentation comparable du contenu métier. Les horodatages techniques en sont exclus :
 * une modification faite dans Sheets est détectée même si « Modifié le » n'a pas bougé.
 */
export function empreinte<T extends Table>(table: T, contenu: ParTable[T]): string {
  switch (table) {
    case 'comptes': {
      const c = contenu as Compte;
      return JSON.stringify([c.nom, c.type, c.soldeInitial, c.dateSoldeInitial, c.archive]);
    }
    case 'categories': {
      const c = contenu as Categorie;
      return JSON.stringify([c.nom, c.type, c.archive]);
    }
    case 'budgets': {
      const b = contenu as Budget;
      return JSON.stringify([b.categorieId, b.mois, b.montant]);
    }
    case 'recurrences': {
      const r = contenu as Recurrence;
      return JSON.stringify([r.type, r.libelle, r.montant, r.categorieId, r.compteId, r.frequence, r.jour, r.debut, r.fin, r.statut]);
    }
    case 'previsions': {
      const p = contenu as Prevision;
      return JSON.stringify([p.type, p.libelle, p.montant, p.date, p.categorieId, p.compteId, p.note, p.provision, p.statut, p.articles.map((a) => [a.nom, a.montant]), p.recurrenceId, p.occurrence]);
    }
    default: {
      const o = contenu as Operation;
      // Deux suppressions sont équivalentes, quel que soit le contenu supprimé.
      if (o.supprime) return '"supprime"';
      return JSON.stringify([o.type, o.date, o.montant, o.categorieId, o.compteId, o.compteDestinationId, o.note, o.lieA, o.previsionId]);
    }
  }
}

export const identiques = <T extends Table>(table: T, a: ParTable[T] | null | undefined, b: ParTable[T] | null | undefined): boolean =>
  !!a && !!b && empreinte(table, a) === empreinte(table, b);
