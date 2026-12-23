import { encoderArticles } from '../google/codec';
import type { Suivi } from './previsions';
import { LIBELLES_FREQUENCE, LIBELLES_STATUT_RECURRENCE, LIBELLES_TYPE_OPERATION, type AvecId, type Donnees, type Operation } from './types';

/**
 * Un texte commençant par = + - @ (ou tabulation / retour) peut être exécuté comme une formule par un
 * tableur : on le préfixe d'une apostrophe. Ne concerne que les textes, pas les colonnes numériques.
 */
export function texteSur(s: string): string {
  return /^[\s\u00a0]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/.test(s) ? `'${s}` : s;
}

function cellule(s: string): string {
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const ENTETES = ['Date', 'Type', 'Montant (Ar)', 'Catégorie', 'Compte', 'Compte destination', 'Note', 'Lié au transfert', 'Prévision liée', 'Identifiant', 'Créé le', 'Modifié le'];

export function versCsv(operations: readonly AvecId<Operation>[], d: Donnees): string {
  const comptes = new Map(d.comptes.map((c) => [c.id, c.nom]));
  const categories = new Map(d.categories.map((c) => [c.id, c.nom]));
  const lignes = operations.map((op) =>
    [
      op.date,
      LIBELLES_TYPE_OPERATION[op.type],
      String(op.montant),
      ...[
        op.categorieId ? (categories.get(op.categorieId) ?? op.categorieId) : '',
        comptes.get(op.compteId) ?? op.compteId,
        op.compteDestinationId ? (comptes.get(op.compteDestinationId) ?? op.compteDestinationId) : '',
        op.note,
        op.lieA ?? '',
        op.previsionId ?? '',
        op.id,
        op.creeLe,
        op.modifieLe,
      ].map(texteSur),
    ].map(cellule).join(';'),
  );
  return assembler(ENTETES, lignes);
}

/** Point-virgule, CRLF et BOM UTF-8 : Excel en français ouvre le fichier avec colonnes et accents corrects. */
const assembler = (entetes: string[], lignes: string[]) => `\uFEFF${[entetes.join(';'), ...lignes].join('\r\n')}\r\n`;

const LIBELLES_ETAT: Record<Suivi['etat'], string> = { brouillon: 'Brouillon', ouverte: 'À venir', soldee: 'Soldée', annulee: 'Annulée', ignoree: 'Ignorée' };

export function previsionsVersCsv(suivis: readonly Suivi[], d: Donnees): string {
  const nom = new Map([...d.comptes, ...d.categories].map((x) => [x.id, x.nom]));
  return assembler(
    ['Échéance', 'Libellé', 'Type', 'Montant estimé (Ar)', 'Montant réel (Ar)', 'Reste prévu (Ar)', 'Provision active (Ar)', 'Écart (Ar)', 'État', 'Catégorie', 'Compte envisagé', 'Note', 'Articles', 'Identifiant'],
    suivis.map(({ prevision: p, ...s }) => [
      p.date, texteSur(p.libelle), LIBELLES_TYPE_OPERATION[p.type], String(p.montant), String(s.paye), String(s.reste), String(s.provisionActive), s.ecart === null ? '' : String(s.ecart),
      LIBELLES_ETAT[s.etat], ...[nom.get(p.categorieId) ?? '', nom.get(p.compteId ?? '') ?? '', p.note, encoderArticles(p.articles), p.id].map(texteSur),
    ].map(cellule).join(';')),
  );
}

export function recurrencesVersCsv(d: Donnees): string {
  const nom = new Map([...d.comptes, ...d.categories].map((x) => [x.id, x.nom]));
  return assembler(
    ['Libellé', 'Type', 'Montant habituel (Ar)', 'Fréquence', 'Jour', 'Début', 'Fin', 'État', 'Catégorie', 'Compte par défaut', 'Identifiant'],
    d.recurrences.map((r) => [
      texteSur(r.libelle), LIBELLES_TYPE_OPERATION[r.type], String(r.montant), LIBELLES_FREQUENCE[r.frequence], String(r.jour), r.debut, r.fin ?? '', LIBELLES_STATUT_RECURRENCE[r.statut],
      ...[nom.get(r.categorieId) ?? '', nom.get(r.compteId ?? '') ?? '', r.id].map(texteSur),
    ].map(cellule).join(';')),
  );
}
