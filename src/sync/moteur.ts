import { ErreurGoogle, temporisation, type Appel } from '../google/api';
import { ecrireClasseur, lireClasseur } from '../google/classeur';
import type { Instantane } from '../google/schema';
import { nouvelId, type Base } from '../stockage/base';
import { planifier, type Ecriture, type Plan } from './plan';

const PASSES_MAX = 12;
const ECRITURES_MAX = 800;
const ECHECS_MAX = 4;

/** Limite la taille d'un appel sans jamais couper un groupe (transfert + frais). */
export function decouper(ecritures: Ecriture[], max = ECRITURES_MAX): Ecriture[] {
  if (ecritures.length <= max) return ecritures;
  const groupes = new Map<string, Ecriture[]>();
  for (const e of ecritures) groupes.set(e.groupe, [...(groupes.get(e.groupe) ?? []), e]);
  const lot: Ecriture[] = [];
  for (const g of groupes.values()) {
    if (lot.length && lot.length + g.length > max) break;
    lot.push(...g);
  }
  return lot;
}

/** Calcule et applique la fusion dans UNE transaction : une saisie simultanée passe avant ou après, jamais au milieu. */
async function appliquer(db: Base, instantane: Instantane): Promise<Plan> {
  const tx = db.transaction(['enregistrements', 'file', 'conflits', 'anomalies', 'meta'], 'readwrite', { durability: 'strict' });
  const enr = tx.objectStore('enregistrements');
  const file = tx.objectStore('file');
  const [tous, attente] = await Promise.all([enr.getAll(), file.getAll()]);
  const maintenant = new Date().toISOString();
  const plan = planifier(
    instantane,
    { enregistrements: new Map(tous.map((e) => [e.cle, e])), file: new Map(attente.map((f) => [f.cle, f])) },
    () => nouvelId(),
    maintenant,
  );
  const operations: Promise<unknown>[] = [
    ...plan.aEcrire.map((e) => enr.put(e)),
    ...plan.aEffacer.map((c) => enr.delete(c)),
    ...plan.confirmees.map((c) => file.delete(c)),
    tx.objectStore('conflits').clear(),
    ...plan.conflits.map((c) => tx.objectStore('conflits').put(c)),
    tx.objectStore('anomalies').clear(),
    ...plan.anomalies.map((a) => tx.objectStore('anomalies').put(a)),
  ];
  if (!plan.ecritures.length) operations.push(tx.objectStore('meta').put(maintenant, 'derniereSync'));
  await Promise.all([...operations, tx.done]);
  return plan;
}

/**
 * Cycle : lire → fusionner → écrire (atomique) → RELIRE. Un changement ne quitte la file que lorsqu'une
 * relecture le montre dans Sheets. On termine quand une passe n'a plus rien à écrire.
 */
export async function synchroniser(db: Base, appel: Appel, classeurId: string, attendre: (ms: number) => Promise<void>, surProgres?: () => void): Promise<void> {
  let echecs = 0;
  for (let passe = 0; passe < PASSES_MAX; passe++) {
    const instantane = await lireClasseur(appel, classeurId);
    const plan = await appliquer(db, instantane);
    surProgres?.();
    if (!plan.ecritures.length) return;
    try {
      await ecrireClasseur(appel, classeurId, decouper(plan.ecritures), instantane.feuilles);
    } catch (e) {
      if (!(e instanceof ErreurGoogle) || !e.passagere || ++echecs >= ECHECS_MAX) throw e;
      // Échec ambigu : la relecture de la passe suivante dira si l'écriture a eu lieu.
      await attendre(Math.max(e.attendreMs, temporisation(echecs)));
    }
  }
  throw new ErreurGoogle('serveur', 'La synchronisation n\'est pas terminée : elle reprendra au prochain essai.');
}
