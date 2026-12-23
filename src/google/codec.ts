import { normaliser } from '../domaine/calculs';
import { depuisSerie, estDateValide, estMoisValide, versSerie } from '../domaine/dates';
import { estMontantPositif, estMontantSigne, lireMontant } from '../domaine/argent';
import {
  LIBELLES_FREQUENCE, LIBELLES_STATUT_PREVISION, LIBELLES_STATUT_RECURRENCE, LIBELLES_TYPE_COMPTE, LIBELLES_TYPE_OPERATION, TYPES_COMPTE,
  type Article, type Budget, type Categorie, type Compte, type Operation, type ParTable, type Prevision, type Recurrence, type Table, type TypeCategorie,
} from '../domaine/types';
import type { Cellules, Valeur } from './schema';

export const NOTE_MAX = 500;
export const NOM_MAX = 60;

/** Compte ou catégorie auquel une ligne peut faire référence. */
export interface Reference {
  id: string;
  nom: string;
  /** Autre nom actuellement visible dans Sheets (renommage en conflit). */
  nomDistant?: string;
  anciensNoms: readonly string[];
  /** Un conflit est en cours : ne pas réécrire les libellés. */
  gele: boolean;
  /** Seulement pour les catégories. */
  type?: TypeCategorie;
}
export interface References {
  comptes: Reference[];
  categories: Reference[];
}

export const LIBELLE_MAX = 80;
export const ARTICLES_MAX = 100;

/** Un article par ligne : « Riz : 50000 », le montant étant facultatif. */
export function encoderArticles(articles: readonly Article[]): string {
  return articles.map((a) => (a.montant === null ? a.nom : `${a.nom} : ${a.montant}`)).join('\n');
}
export function decoderArticles(t: string): Article[] {
  return t.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, ARTICLES_MAX).map((l) => {
    const i = l.lastIndexOf(':');
    const montant = i > 0 ? lireMontant(l.slice(i + 1)) : null;
    return montant !== null && montant >= 0 ? { nom: l.slice(0, i).trim(), montant } : { nom: l, montant: null };
  });
}
/** Garantit qu'un article relu depuis Sheets est identique à celui qui a été écrit. */
export const nettoyerArticles = (articles: readonly Article[]): Article[] => decoderArticles(nettoyerTexte(encoderArticles(
  articles.map((a) => ({ ...a, nom: a.nom.replace(/\s+/g, ' ').trim() })).filter((a) => a.nom)), 5000));

export interface Decodage<T extends Table> {
  contenu: ParTable[T] | null;
  erreurs: string[];
  avertissements: string[];
  /** Cellules techniques ou libellés à remettre en cohérence. */
  reparations: Cellules;
}

/** Une apostrophe initiale a un sens spécial dans Sheets : on la remplace par sa forme typographique. */
export function nettoyerTexte(s: string, max: number): string {
  return s.replace(/\r\n?/g, '\n').trim().replace(/^'/, '’').slice(0, max).trim();
}

const texte = (v: Valeur | undefined): string => (v === null || v === undefined ? '' : String(v).trim());

function lireBooleen(v: Valeur | undefined): boolean | null {
  const t = normaliser(texte(v));
  if (['', 'non', 'faux', 'false', '0'].includes(t)) return false;
  if (['oui', 'vrai', 'true', 'x', '1'].includes(t)) return true;
  return null;
}

function lireDate(v: Valeur | undefined): string | null {
  if (typeof v === 'number') return depuisSerie(v);
  const t = texte(v);
  const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = fr ? `${fr[3]}-${fr[2]!.padStart(2, '0')}-${fr[1]!.padStart(2, '0')}` : t;
  return estDateValide(iso) ? iso : null;
}

function lireMontantCellule(v: Valeur | undefined): number | null {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  return typeof v === 'string' ? lireMontant(v) : null;
}

const parLibelle = <K extends string>(libelles: Record<K, string>, v: Valeur | undefined): K | null => {
  const t = normaliser(texte(v));
  return (Object.keys(libelles) as K[]).find((k) => k === t || normaliser(libelles[k]) === t) ?? null;
};
const LIBELLES_TYPE_CATEGORIE: Record<TypeCategorie, string> = { depense: 'Dépense', revenu: 'Revenu' };

interface Resolution { id: string | null; reparer?: Cellules; erreur?: string; avertissement?: string }

/**
 * Le libellé visible fait foi (c'est ce que l'utilisateur modifie) ; l'identifiant sert à suivre les
 * renommages. Les noms remplacés mais pas encore réécrits dans Sheets sont reconnus via `anciensNoms`.
 */
function resoudre(quoi: string, colLibelle: string, colId: string, c: Cellules, refs: Reference[]): Resolution {
  const libelle = texte(c[colLibelle]);
  const id = texte(c[colId]);
  const n = normaliser(libelle);
  const actuel = refs.find((r) => r.id === id);
  const reecrire = (r: Reference): Cellules => ({
    ...(texte(c[colId]) !== r.id ? { [colId]: r.id } : {}),
    ...(libelle !== r.nom && !r.gele ? { [colLibelle]: r.nom } : {}),
  });
  if (!libelle) return actuel ? { id, reparer: reecrire(actuel) } : { id: null, erreur: `${quoi} non renseigné(e).` };
  if (actuel && normaliser(actuel.nom) !== n && actuel.anciensNoms.some((a) => normaliser(a) === n)) {
    return { id, reparer: reecrire(actuel) };
  }
  const memes = refs.filter((r) => normaliser(r.nom) === n || (r.nomDistant !== undefined && normaliser(r.nomDistant) === n));
  if (memes.length === 1) {
    const r = memes[0]!;
    return { id: r.id, reparer: normaliser(r.nom) === n ? reecrire(r) : {} };
  }
  if (memes.length > 1) {
    return memes.some((r) => r.id === id) ? { id } : { id: null, erreur: `${quoi} « ${libelle} » : plusieurs éléments portent ce nom.` };
  }
  if (actuel) return { id, avertissement: `${quoi} « ${libelle} » inconnu(e) : « ${actuel.nom} » est conservé(e).` };
  return { id: null, erreur: `${quoi} « ${libelle} » inconnu(e).` };
}

export function decoder<T extends Table>(table: T, c: Cellules, refs: References): Decodage<T> {
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  let reparations: Cellules = {};
  const tech = { creeLe: texte(c.creeLe), modifieLe: texte(c.modifieLe) };
  const exiger = <V,>(v: V | null, message: string): V | null => {
    if (v === null) erreurs.push(message);
    return v;
  };
  const reference = (r: Resolution): string | null => {
    if (r.erreur) erreurs.push(r.erreur);
    if (r.avertissement) avertissements.push(r.avertissement);
    reparations = { ...reparations, ...r.reparer };
    return r.id;
  };
  const nom = () => exiger(nettoyerTexte(texte(c.nom), NOM_MAX) || null, 'Nom manquant.');
  const bool = (cle: string, titre: string) => exiger(lireBooleen(c[cle]), `« ${titre} » doit contenir OUI ou NON.`);

  /** Référence facultative : vider le libellé dans Sheets retire réellement le compte. */
  const compteFacultatif = (): string | null => {
    if (texte(c.compte)) return reference(resoudre('Compte', 'compte', 'compteId', c, refs.comptes));
    if (texte(c.compteId)) reparations = { ...reparations, compteId: null };
    return null;
  };
  const categorieDe = (type: TypeCategorie | null) => (type
    ? reference(resoudre(`Catégorie de ${type === 'depense' ? 'dépense' : 'revenu'}`, 'categorie', 'categorieId', c, refs.categories.filter((r) => r.type === type))) : null);
  const typeSimple = () => exiger(parLibelle(LIBELLES_TYPE_CATEGORIE, c.type), 'Type attendu : Dépense ou Revenu.');
  const libelle = () => exiger(nettoyerTexte(texte(c.libelle), LIBELLE_MAX) || null, 'Libellé manquant.')!;
  const montantPositif = () => {
    const m = lireMontantCellule(c.montant);
    return exiger(estMontantPositif(m) ? m : null, 'Montant : nombre entier supérieur à 0 attendu.')!;
  };

  let contenu: ParTable[Table];
  switch (table) {
    case 'comptes': {
      const solde = lireMontantCellule(c.soldeInitial);
      contenu = {
        nom: nom()!,
        type: exiger(parLibelle(LIBELLES_TYPE_COMPTE, c.type), `Type de compte inconnu (attendu : ${TYPES_COMPTE.map((t) => LIBELLES_TYPE_COMPTE[t]).join(', ')}).`)!,
        soldeInitial: exiger(estMontantSigne(solde) ? solde : null, 'Solde initial : nombre entier attendu.')!,
        dateSoldeInitial: exiger(lireDate(c.dateSoldeInitial), 'Date du solde initial invalide.')!,
        archive: bool('archive', 'Archivé')!,
        ...tech,
      };
      break;
    }
    case 'categories':
      contenu = {
        nom: nom()!,
        type: exiger(parLibelle(LIBELLES_TYPE_CATEGORIE, c.type), 'Type attendu : Dépense ou Revenu.')!,
        archive: bool('archive', 'Archivé')!,
        ...tech,
      };
      break;
    case 'budgets': {
      const m = typeof c.mois === 'number' ? (depuisSerie(c.mois)?.slice(0, 7) ?? '') : texte(c.mois);
      const montant = lireMontantCellule(c.montant);
      contenu = {
        categorieId: reference(resoudre('Catégorie', 'categorie', 'categorieId', c, refs.categories.filter((r) => r.type === 'depense')))!,
        mois: exiger(estMoisValide(m) ? m : null, 'Mois invalide (attendu : AAAA-MM).')!,
        montant: exiger(estMontantSigne(montant) && montant >= 0 ? montant : null, 'Budget : nombre entier positif attendu.')!,
        ...tech,
      };
      break;
    }
    case 'recurrences': {
      const type = typeSimple();
      const jour = lireMontantCellule(c.jour);
      const fin = c.fin === null || c.fin === undefined ? null : exiger(lireDate(c.fin), 'Date de fin invalide.');
      const debut = exiger(lireDate(c.debut), 'Date de début invalide.');
      if (debut && fin && fin < debut) erreurs.push('La date de fin précède la date de début.');
      contenu = {
        type: type!, libelle: libelle(), montant: montantPositif(), categorieId: categorieDe(type)!, compteId: compteFacultatif(),
        frequence: exiger(parLibelle(LIBELLES_FREQUENCE, c.frequence), `Fréquence attendue : ${Object.values(LIBELLES_FREQUENCE).join(', ')}.`)!,
        jour: exiger(jour !== null && jour >= 1 && jour <= 31 ? jour : null, 'Jour d\'échéance : nombre de 1 à 31 attendu.')!,
        debut: debut!, fin,
        statut: texte(c.statut) ? exiger(parLibelle(LIBELLES_STATUT_RECURRENCE, c.statut), 'État attendu : Actif, Suspendu ou Archivé.')! : 'actif',
        ...tech,
      };
      break;
    }
    case 'previsions': {
      const type = typeSimple();
      const provision = c.provision === null || c.provision === undefined ? 0 : lireMontantCellule(c.provision);
      const montant = montantPositif();
      const occurrence = texte(c.occurrence);
      if (provision !== null && provision > 0 && type === 'revenu') erreurs.push('Un revenu ne peut pas avoir de provision.');
      if (provision !== null && montant && provision > montant) erreurs.push('La provision dépasse le montant estimé.');
      contenu = {
        type: type!, libelle: libelle(), montant, date: exiger(lireDate(c.date), 'Échéance invalide (attendu : AAAA-MM-JJ ou JJ/MM/AAAA).')!,
        categorieId: categorieDe(type)!, compteId: compteFacultatif(), note: nettoyerTexte(texte(c.note), NOTE_MAX),
        provision: exiger(provision !== null && estMontantSigne(provision) && provision >= 0 ? provision : null, 'Provision : nombre entier attendu.')!,
        statut: texte(c.statut) ? exiger(parLibelle(LIBELLES_STATUT_PREVISION, c.statut), `État attendu : ${Object.values(LIBELLES_STATUT_PREVISION).join(', ')}.`)! : 'planifiee',
        articles: decoderArticles(texte(c.articles)),
        recurrenceId: texte(c.recurrenceId) || null, occurrence: estMoisValide(occurrence) ? occurrence : null,
        ...tech,
      };
      break;
    }
    default: {
      const type = exiger(parLibelle(LIBELLES_TYPE_OPERATION, c.type), 'Type attendu : Dépense, Revenu ou Transfert.');
      const compteId = reference(resoudre('Compte', 'compte', 'compteId', c, refs.comptes));
      let destination: string | null = null;
      let categorieId: string | null = null;
      if (type === 'transfert') {
        destination = reference(resoudre('Compte destination', 'compteDestination', 'compteDestinationId', c, refs.comptes));
        if (destination && destination === compteId) erreurs.push('Un transfert doit relier deux comptes différents.');
        if (texte(c.categorieId) || texte(c.categorie)) reparations = { ...reparations, categorie: null, categorieId: null };
      } else if (type) {
        categorieId = categorieDe(type);
        if (texte(c.compteDestinationId) || texte(c.compteDestination)) reparations = { ...reparations, compteDestination: null, compteDestinationId: null };
      }
      contenu = {
        type: type!,
        date: exiger(lireDate(c.date), 'Date invalide (attendu : AAAA-MM-JJ ou JJ/MM/AAAA).')!,
        montant: montantPositif(),
        categorieId, compteId: compteId!, compteDestinationId: destination,
        note: nettoyerTexte(texte(c.note), NOTE_MAX),
        lieA: type === 'depense' ? texte(c.lieA) || null : null,
        previsionId: type === 'transfert' ? null : texte(c.previsionId) || null,
        supprime: bool('supprime', 'Supprimé')!,
        ...tech,
      };
    }
  }
  return { contenu: erreurs.length ? null : (contenu as ParTable[T]), erreurs, avertissements, reparations };
}

/** Une ligne peut être marquée supprimée même si le reste de son contenu est devenu invalide. */
export const estMarqueeSupprimee = (c: Cellules) => lireBooleen(c.supprime) === true;

const ouiNon = (b: boolean) => (b ? 'OUI' : 'NON');

export function encoder<T extends Table>(table: T, id: string, contenu: ParTable[T], refs: References): Cellules {
  const tech = { id, creeLe: contenu.creeLe, modifieLe: contenu.modifieLe };
  const nomDe = (liste: Reference[], ref: string | null) => (ref ? (liste.find((r) => r.id === ref)?.nom ?? null) : null);
  switch (table) {
    case 'comptes': {
      const c = contenu as Compte;
      return { ...tech, nom: c.nom, type: LIBELLES_TYPE_COMPTE[c.type], soldeInitial: c.soldeInitial, dateSoldeInitial: versSerie(c.dateSoldeInitial), archive: ouiNon(c.archive) };
    }
    case 'categories': {
      const c = contenu as Categorie;
      return { ...tech, nom: c.nom, type: LIBELLES_TYPE_CATEGORIE[c.type], archive: ouiNon(c.archive) };
    }
    case 'budgets': {
      const b = contenu as Budget;
      return { ...tech, categorie: nomDe(refs.categories, b.categorieId), categorieId: b.categorieId, mois: b.mois, montant: b.montant };
    }
    case 'recurrences': {
      const r = contenu as Recurrence;
      return {
        ...tech, libelle: r.libelle, type: LIBELLES_TYPE_CATEGORIE[r.type], montant: r.montant, categorie: nomDe(refs.categories, r.categorieId), categorieId: r.categorieId,
        compte: nomDe(refs.comptes, r.compteId), compteId: r.compteId, frequence: LIBELLES_FREQUENCE[r.frequence], jour: r.jour,
        debut: versSerie(r.debut), fin: r.fin ? versSerie(r.fin) : null, statut: LIBELLES_STATUT_RECURRENCE[r.statut],
      };
    }
    case 'previsions': {
      const p = contenu as Prevision;
      return {
        ...tech, date: versSerie(p.date), libelle: p.libelle, type: LIBELLES_TYPE_CATEGORIE[p.type], montant: p.montant,
        categorie: nomDe(refs.categories, p.categorieId), categorieId: p.categorieId, compte: nomDe(refs.comptes, p.compteId), compteId: p.compteId,
        provision: p.provision, statut: LIBELLES_STATUT_PREVISION[p.statut], note: p.note || null, articles: encoderArticles(p.articles) || null,
        recurrenceId: p.recurrenceId, occurrence: p.occurrence,
      };
    }
    default: {
      const o = contenu as Operation;
      return {
        ...tech, date: versSerie(o.date), type: LIBELLES_TYPE_OPERATION[o.type], montant: o.montant,
        categorie: nomDe(refs.categories, o.categorieId), categorieId: o.categorieId,
        compte: nomDe(refs.comptes, o.compteId), compteId: o.compteId,
        compteDestination: nomDe(refs.comptes, o.compteDestinationId), compteDestinationId: o.compteDestinationId,
        note: o.note || null, lieA: o.lieA, previsionId: o.previsionId, supprime: o.supprime ? 'OUI' : null,
      };
    }
  }
}
