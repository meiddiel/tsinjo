import { mutation, type Mutation } from '../stockage/depot';
import { nettoyerTexte, NOTE_MAX } from '../google/codec';
import { budgetEnVigueur, soldes, suiviBudgets } from './calculs';
import { decalerMois, dernierJour, moisDe } from './dates';
import { FREQUENCES, type AvecId, type DateIso, type Donnees, type MoisIso, type Operation, type Prevision, type Recurrence } from './types';

// --- Récurrences -----------------------------------------------------------------------------------

/** Date d'échéance dans un mois ; le 29, 30 ou 31 devient le dernier jour si le mois est plus court. */
export function echeance(mois: MoisIso, jour: number): DateIso {
  const fin = dernierJour(mois);
  return jour >= Number(fin.slice(8)) ? fin : `${mois}-${String(jour).padStart(2, '0')}`;
}

/** Même modèle + même mois = même identifiant sur tous les appareils : pas de doublon possible. */
export const idOccurrence = (recurrenceId: string, mois: MoisIso) => `occ-${recurrenceId}-${mois}`;

const premierMois = (r: Recurrence): MoisIso => {
  const m = moisDe(r.debut);
  return echeance(m, r.jour) >= r.debut ? m : decalerMois(m, 1);
};

export function moisOccurrences(r: Recurrence, jusquA: DateIso): MoisIso[] {
  const mois: MoisIso[] = [];
  const limite = r.fin && r.fin < jusquA ? r.fin : jusquA;
  for (let m = premierMois(r); echeance(m, r.jour) <= limite && mois.length < 2400; m = decalerMois(m, FREQUENCES[r.frequence])) mois.push(m);
  return mois;
}

export function occurrence(r: AvecId<Recurrence>, mois: MoisIso): AvecId<Prevision> {
  return {
    id: idOccurrence(r.id, mois), type: r.type, libelle: r.libelle, montant: r.montant, date: echeance(mois, r.jour), categorieId: r.categorieId,
    compteId: r.compteId, note: '', provision: 0, statut: 'planifiee', articles: [], recurrenceId: r.id, occurrence: mois, creeLe: '', modifieLe: '',
  };
}

/**
 * Prévisions enregistrées + occurrences récurrentes calculées jusqu'à une date. Une occurrence n'est
 * écrite (localement et dans Sheets) que lorsqu'on agit dessus ; elle remplace alors la calculée.
 */
export function previsionsJusqua(d: Donnees, jusquA: DateIso): AvecId<Prevision>[] {
  const connues = new Set(d.previsions.map((p) => p.id));
  const calculees = d.recurrences.filter((r) => r.statut === 'actif')
    .flatMap((r) => moisOccurrences(r, jusquA).filter((m) => !connues.has(idOccurrence(r.id, m))).map((m) => occurrence(r, m)));
  return [...d.previsions, ...calculees];
}

// --- Suivi d'une prévision -------------------------------------------------------------------------

export interface Suivi {
  prevision: AvecId<Prevision>;
  paiements: AvecId<Operation>[];
  paye: number;
  /** Montant encore attendu ; 0 si la prévision n'est pas ouverte. */
  reste: number;
  /** Argent encore réservé. */
  provisionActive: number;
  /** Réel − estimé, une fois la prévision soldée. */
  ecart: number | null;
  etat: 'brouillon' | 'ouverte' | 'soldee' | 'annulee' | 'ignoree';
}

/**
 * Tout est DÉDUIT des opérations réelles liées : modifier ou supprimer un paiement suffit à
 * recalculer le reste, l'état et la provision.
 *  - soldée : solde demandé explicitement (avec au moins un paiement), ou estimation atteinte ;
 *  - provision : consommée d'abord par les paiements, et jamais supérieure au reste.
 */
export function suivre(p: AvecId<Prevision>, operations: readonly AvecId<Operation>[]): Suivi {
  return deduire(p, operations.filter((o) => o.previsionId === p.id && o.type === p.type && !o.supprime));
}

function deduire(p: AvecId<Prevision>, paiements: AvecId<Operation>[]): Suivi {
  const paye = paiements.reduce((s, o) => s + o.montant, 0);
  const etat: Suivi['etat'] = p.statut === 'brouillon' || p.statut === 'annulee' || p.statut === 'ignoree'
    ? p.statut
    : paiements.length > 0 && (p.statut === 'soldee' || paye >= p.montant) ? 'soldee' : 'ouverte';
  const reste = etat === 'ouverte' ? p.montant - paye : 0;
  return {
    prevision: p, paiements, paye, reste, etat,
    provisionActive: p.type === 'depense' ? Math.min(Math.max(0, p.provision - paye), reste) : 0,
    ecart: etat === 'soldee' ? paye - p.montant : null,
  };
}

export function suivreToutes(d: Donnees, jusquA: DateIso): Suivi[] {
  const parPrevision = new Map<string, AvecId<Operation>[]>();
  for (const o of d.operations) if (o.previsionId) parPrevision.set(o.previsionId, [...(parPrevision.get(o.previsionId) ?? []), o]);
  return previsionsJusqua(d, jusquA)
    .map((p) => deduire(p, (parPrevision.get(p.id) ?? []).filter((o) => o.type === p.type)))
    .sort((a, b) => a.prevision.date.localeCompare(b.prevision.date) || a.prevision.libelle.localeCompare(b.prevision.libelle, 'fr'));
}

// --- Synthèses -------------------------------------------------------------------------------------

export interface Situation {
  soldeReel: number;
  reserve: number;
  /** Solde réel − provisions actives. Les revenus attendus n'y figurent jamais. */
  disponible: number;
  parCompte: Map<string, number>;
  /** Provisions sans compte précis. */
  reserveSansCompte: number;
  comptesInsuffisants: string[];
}

export function situation(d: Donnees, jour: DateIso): Situation {
  const { total, parCompte } = soldes(d, jour);
  const reserves = new Map<string, number>();
  let reserve = 0;
  let sansCompte = 0;
  // Les occurrences seulement calculées n'ont pas de provision : inutile de les parcourir.
  for (const s of suivreToutes({ ...d, recurrences: [] }, jour)) {
    if (!s.provisionActive) continue;
    reserve += s.provisionActive;
    const c = s.prevision.compteId;
    if (c) reserves.set(c, (reserves.get(c) ?? 0) + s.provisionActive);
    else sansCompte += s.provisionActive;
  }
  return {
    soldeReel: total, reserve, disponible: total - reserve, parCompte: reserves, reserveSansCompte: sansCompte,
    comptesInsuffisants: parCompte.filter((x) => (reserves.get(x.compte.id) ?? 0) > x.solde).map((x) => x.compte.id),
  };
}

/**
 * Solde réel + revenus attendus − dépenses restantes, échéances dépassées comprises.
 * Les provisions ne sont PAS soustraites : elles couvrent des dépenses déjà déduites ici.
 */
export function soldePrevisionnel(d: Donnees, date: DateIso): { solde: number; revenus: number; depenses: number; base: number } {
  let revenus = 0;
  let depenses = 0;
  for (const s of suivreToutes(d, date)) {
    if (s.prevision.date > date) continue;
    if (s.prevision.type === 'revenu') revenus += s.reste;
    else depenses += s.reste;
  }
  // Inclut les opérations réelles que l'utilisateur aurait datées dans le futur.
  const base = soldes(d, date).total;
  return { solde: base + revenus - depenses, revenus, depenses, base };
}

export function resteDuMois(d: Donnees, mois: MoisIso): { revenus: number; depenses: number; parCategorie: Map<string, number> } {
  let revenus = 0;
  let depenses = 0;
  const parCategorie = new Map<string, number>();
  for (const { prevision: p, reste } of suivreToutes(d, dernierJour(mois))) {
    if (!reste || moisDe(p.date) !== mois) continue;
    if (p.type === 'revenu') revenus += reste;
    else {
      depenses += reste;
      parCategorie.set(p.categorieId, (parCategorie.get(p.categorieId) ?? 0) + reste);
    }
  }
  return { revenus, depenses, parCategorie };
}

export function budgetsAvecPrevisions(d: Donnees, mois: MoisIso) {
  const { parCategorie } = resteDuMois(d, mois);
  return suiviBudgets(d, mois).map((b) => {
    const encorePrevu = parCategorie.get(b.categorieId) ?? 0;
    return { ...b, encorePrevu, resteApresPrevisions: b.reste - encorePrevu };
  });
}
export { budgetEnVigueur };

// --- Actions ---------------------------------------------------------------------------------------

const sansId = <T extends { id: string }>({ id: _id, ...reste }: T): Omit<T, 'id'> => reste;
export const mutationPrevision = (p: AvecId<Prevision>): Mutation => mutation('previsions', p.id, sansId(p));
export const mutationRecurrence = (r: AvecId<Recurrence>): Mutation => mutation('recurrences', r.id, sansId(r));

/**
 * Le n-ième paiement d'une prévision a un identifiant fixe. Confirmer la même échéance sur deux
 * appareils vise donc la même ligne : un conflit est signalé, jamais deux dépenses comptées.
 */
export function prochainIdPaiement(previsionId: string, existe: (id: string) => boolean): string {
  let n = 1;
  while (existe(`pay-${previsionId}-${n}`)) n++;
  return `pay-${previsionId}-${n}`;
}

export interface Paiement { id: string; montant: number; date: DateIso; compteId: string; note: string; solder: boolean }

/** Transaction réelle + état de la prévision, enregistrés ensemble. */
export function mutationsPaiement(p: AvecId<Prevision>, x: Paiement): Mutation[] {
  return [
    {
      ...mutation('operations', x.id, {
        type: p.type, date: x.date, montant: x.montant, categorieId: p.categorieId, compteId: x.compteId, compteDestinationId: null,
        note: nettoyerTexte(x.note, NOTE_MAX), lieA: null, previsionId: p.id, supprime: false, creeLe: '', modifieLe: '',
      }),
      creation: true,
    },
    mutationPrevision({ ...p, statut: x.solder ? 'soldee' : 'planifiee' }),
  ];
}

/** Supprimer un paiement rouvre une prévision qui avait été soldée : le reste et la provision reviennent. */
export function reouverture(op: AvecId<Operation>, d: Donnees): Mutation[] {
  const p = op.previsionId ? d.previsions.find((x) => x.id === op.previsionId) : undefined;
  return p?.statut === 'soldee' ? [mutationPrevision({ ...p, statut: 'planifiee' })] : [];
}

const memeQueModele = (p: Prevision, r: AvecId<Recurrence>) => {
  const o = occurrence(r, p.occurrence!);
  return p.libelle === o.libelle && p.montant === o.montant && p.date === o.date && p.categorieId === o.categorieId && p.compteId === o.compteId && p.type === o.type;
};

/** Fige les occurrences calculées antérieures à `mois`, pour qu'un changement du modèle ne les touche pas. */
function figerAvant(d: Donnees, r: AvecId<Recurrence>, mois: MoisIso): Mutation[] {
  if (r.statut !== 'actif') return [];
  const connues = new Set(d.previsions.map((p) => p.id));
  return moisOccurrences(r, dernierJour(decalerMois(mois, -1))).filter((m) => m < mois && !connues.has(idOccurrence(r.id, m))).map((m) => mutationPrevision(occurrence(r, m)));
}

/** Premier mois dont l'échéance n'est pas encore passée. */
export function moisSuivant(r: Recurrence, jour: DateIso): MoisIso {
  let m = premierMois(r);
  while (echeance(m, r.jour) < jour) m = decalerMois(m, FREQUENCES[r.frequence]);
  return m;
}

/**
 * « Cette occurrence et toutes les suivantes » : le nouveau modèle s'applique à partir de `mois`.
 * Les occurrences déjà payées, clôturées ou personnalisées individuellement sont conservées.
 */
export function modifierSuivantes(d: Donnees, ancien: AvecId<Recurrence>, nouveau: AvecId<Recurrence>, mois: MoisIso): Mutation[] {
  const debutMois = `${mois}-01`;
  const modele = { ...nouveau, debut: moisDe(nouveau.debut) > mois ? nouveau.debut : debutMois };
  const aAligner = d.previsions.filter((p) => p.recurrenceId === ancien.id && p.occurrence !== null && p.occurrence >= mois
    && p.statut === 'planifiee' && suivre(p, d.operations).paiements.length === 0 && memeQueModele(p, ancien));
  return [
    ...figerAvant(d, ancien, mois),
    ...aAligner.map((p) => mutationPrevision({ ...occurrence(modele, p.occurrence!), note: p.note, articles: p.articles, provision: modele.type === 'depense' ? Math.min(p.provision, modele.montant) : 0 })),
    mutationRecurrence(modele),
  ];
}

/** Suspend ou archive : les échéances déjà dépassées restent à confirmer, les suivantes disparaissent. */
export function arreterRecurrence(d: Donnees, r: AvecId<Recurrence>, statut: 'suspendu' | 'archive', jour: DateIso): Mutation[] {
  return [...figerAvant(d, r, moisSuivant(r, jour)), mutationRecurrence({ ...r, statut })];
}

/** Reprend sans faire apparaître les échéances de la période de suspension. */
export function reprendreRecurrence(r: AvecId<Recurrence>, jour: DateIso): Mutation[] {
  return [mutationRecurrence({ ...r, statut: 'actif', debut: jour > r.debut ? `${moisSuivant(r, jour)}-01` : r.debut })];
}
