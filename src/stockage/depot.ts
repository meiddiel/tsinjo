import { normaliser } from '../domaine/calculs';
import type { AvecId, Donnees, Operation, ParTable, Prevision, Recurrence, Table } from '../domaine/types';
import { cleDe, nouvelId, type Anomalie, type Base, type Conflit, type Enregistrement, type EntreeFile } from './base';
import { empreinte } from '../sync/empreinte';

export interface Mutation<T extends Table = Table> {
  table: T;
  id: string;
  contenu: ParTable[T];
  /** L'enregistrement ne doit pas déjà exister avec un autre contenu (paiement d'une prévision). */
  creation?: true;
}
export class ErreurDejaEnregistre extends Error {}
export const mutation = <T extends Table>(table: T, id: string, contenu: ParTable[T]): Mutation => ({ table, id, contenu }) as Mutation;

export interface EtatLocal {
  donnees: Donnees;
  enregistrements: Map<string, Enregistrement>;
  file: Map<string, EntreeFile>;
  conflits: Conflit[];
  anomalies: Anomalie[];
  derniereSync: string | null;
}

export async function lireTout(db: Base): Promise<EtatLocal> {
  const tx = db.transaction(['enregistrements', 'file', 'conflits', 'anomalies', 'meta']);
  const [enr, file, conflits, anomalies, derniere] = await Promise.all([
    tx.objectStore('enregistrements').getAll(),
    tx.objectStore('file').getAll(),
    tx.objectStore('conflits').getAll(),
    tx.objectStore('anomalies').getAll(),
    tx.objectStore('meta').get('derniereSync'),
  ]);
  const extraire = <T extends Table>(t: T) =>
    enr.filter((e) => e.table === t).map((e) => ({ ...(e.contenu as ParTable[T]), id: e.id })) as AvecId<ParTable[T]>[];
  return {
    donnees: {
      comptes: extraire('comptes'),
      categories: extraire('categories'),
      budgets: extraire('budgets'),
      recurrences: extraire('recurrences'),
      previsions: extraire('previsions'),
      operations: extraire('operations').filter((o) => !o.supprime),
    },
    enregistrements: new Map(enr.map((e) => [e.cle, e])),
    file: new Map(file.map((f) => [f.cle, f])),
    conflits,
    anomalies,
    derniereSync: typeof derniere === 'string' ? derniere : null,
  };
}

/**
 * Enregistre des changements ET leur mise en file dans UNE transaction IndexedDB : soit tout est
 * conservé (transfert et frais compris), soit rien. Rejouer la même mutation est sans effet.
 */
export async function enregistrer(db: Base, mutations: readonly Mutation[]): Promise<void> {
  const maintenant = new Date().toISOString();
  const tx = db.transaction(['enregistrements', 'file'], 'readwrite', { durability: 'strict' });
  const enr = tx.objectStore('enregistrements');
  const file = tx.objectStore('file');
  for (const m of mutations) {
    const cle = cleDe(m.table, m.id);
    const avant = await enr.get(cle);
    if (avant && empreinte(m.table, avant.contenu) === empreinte(m.table, m.contenu)) continue;
    if (avant && m.creation) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new ErreurDejaEnregistre('Cette échéance a déjà été confirmée.');
    }
    const contenu = { ...m.contenu, creeLe: avant?.contenu.creeLe ?? maintenant, modifieLe: maintenant };
    const anciensNoms = [...(avant?.anciensNoms ?? [])];
    if (avant && 'nom' in avant.contenu && 'nom' in contenu && normaliser(avant.contenu.nom) !== normaliser(contenu.nom)) {
      anciensNoms.push(avant.contenu.nom);
    }
    await enr.put({ cle, table: m.table, id: m.id, contenu, base: avant?.base ?? null, envoye: avant?.envoye ?? null, anciensNoms });
    const entree = await file.get(cle);
    await file.put({ ...entree, cle, jeton: nouvelId(), depuis: entree?.depuis ?? maintenant });
  }
  await tx.done;
}

export type Choix = 'application' | 'sheets';

/** Applique le choix de l'utilisateur à tout un groupe (transfert + frais). Rien n'est envoyé ici. */
export async function resoudreConflit(db: Base, groupe: string, choix: Choix): Promise<void> {
  const maintenant = new Date().toISOString();
  const tx = db.transaction(['enregistrements', 'file', 'conflits'], 'readwrite', { durability: 'strict' });
  const enr = tx.objectStore('enregistrements');
  const file = tx.objectStore('file');
  const conflits = tx.objectStore('conflits');
  for (const c of (await conflits.getAll()).filter((x) => x.groupe === groupe)) {
    const avant = await enr.get(c.cle);
    const local = avant?.contenu ?? null;
    if (choix === 'sheets') {
      if (c.distant) {
        const anciensNoms = [...(avant?.anciensNoms ?? [])];
        if (local && 'nom' in local && 'nom' in c.distant && local.nom !== c.distant.nom) anciensNoms.push(local.nom);
        await enr.put({ cle: c.cle, table: c.table, id: c.id, contenu: c.distant, base: c.distant, envoye: null, anciensNoms });
        await file.delete(c.cle);
      } else if (local && (c.table === 'previsions' || c.table === 'recurrences')) {
        // Une occurrence oubliée serait aussitôt recalculée : on garde une trace « Annulée » / « Archivée ».
        const contenu = c.table === 'previsions' ? { ...(local as Prevision), statut: 'annulee' as const } : { ...(local as Recurrence), statut: 'archive' as const };
        await enr.put({ cle: c.cle, table: c.table, id: c.id, contenu, base: null, envoye: null, anciensNoms: [] });
        await file.put({ cle: c.cle, jeton: nouvelId(), depuis: maintenant });
      } else {
        await enr.delete(c.cle);
        await file.delete(c.cle);
      }
    } else {
      // La version de Sheets vue par l'utilisateur devient la base : si elle change encore avant
      // l'envoi, un nouveau conflit sera signalé au lieu d'être écrasé.
      const contenu = local ?? (c.distant && c.table === 'operations' ? { ...(c.distant as Operation), supprime: true } : null);
      if (!contenu) continue;
      await enr.put({ cle: c.cle, table: c.table, id: c.id, contenu, base: c.distant, envoye: null, anciensNoms: avant?.anciensNoms ?? [] });
      if (c.distant && empreinte(c.table, c.distant) === empreinte(c.table, contenu)) await file.delete(c.cle);
      else await file.put({ cle: c.cle, jeton: nouvelId(), depuis: (await file.get(c.cle))?.depuis ?? maintenant });
    }
    await conflits.delete(c.cle);
  }
  await tx.done;
}

/** Autorise le remplacement d'une ligne invalide de Sheets, telle que l'utilisateur l'a vue. */
export async function remplacerLigneInvalide(db: Base, a: Anomalie): Promise<void> {
  if (!a.id || a.brut === undefined) return;
  const cle = cleDe(a.table, a.id);
  const tx = db.transaction(['file', 'anomalies'], 'readwrite');
  const avant = await tx.objectStore('file').get(cle);
  await tx.objectStore('file').put({ cle, jeton: nouvelId(), depuis: avant?.depuis ?? new Date().toISOString(), forcer: a.brut });
  await tx.objectStore('anomalies').delete(a.cle);
  await tx.done;
}

export const lireMeta = async <T>(db: Base, cle: string): Promise<T | undefined> => (await db.get('meta', cle)) as T | undefined;
export const ecrireMeta = (db: Base, cle: string, valeur: unknown) => db.put('meta', valeur, cle);
export const effacerMeta = (db: Base, cle: string) => db.delete('meta', cle);
