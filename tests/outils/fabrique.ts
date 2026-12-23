import 'fake-indexeddb/auto';
import { categoriesInitiales } from '../../src/domaine/defauts';
import type { AvecId, Compte, Donnees, Operation, Prevision, Recurrence } from '../../src/domaine/types';
import { creerAppel } from '../../src/google/api';
import { creerClasseur, type Creation } from '../../src/google/creation';
import { ouvrirBase, type Base } from '../../src/stockage/base';
import { enregistrer, lireTout, mutation, type Mutation } from '../../src/stockage/depot';
import { synchroniser } from '../../src/sync/moteur';
import type { FauxGoogle } from './faux-google';

const t = { creeLe: '', modifieLe: '' };
export const compte = (id: string, soldeInitial = 0, p: Partial<Compte> = {}): AvecId<Compte> =>
  ({ id, nom: id, type: 'especes', soldeInitial, dateSoldeInitial: '2026-01-01', archive: false, ...t, ...p });
export const op = (id: string, p: Partial<Operation> = {}): AvecId<Operation> => ({
  id, type: 'depense', date: '2026-03-10', montant: 1000, categorieId: p.type === 'transfert' ? null : p.type === 'revenu' ? 'cat-salaire' : 'cat-alimentation',
  compteId: 'especes', compteDestinationId: null, note: '', lieA: null, previsionId: null, supprime: false, ...t, ...p,
});
export const prevision = (id: string, p: Partial<Prevision> = {}): AvecId<Prevision> => ({
  id, type: 'depense', libelle: id, montant: 150_000, date: '2026-03-20', categorieId: 'cat-alimentation', compteId: null, note: '', provision: 0,
  statut: 'planifiee', articles: [], recurrenceId: null, occurrence: null, ...t, ...p,
});
export const recurrence = (id: string, p: Partial<Recurrence> = {}): AvecId<Recurrence> => ({
  id, type: 'depense', libelle: id, montant: 50_000, categorieId: 'cat-logement', compteId: null, frequence: 'mensuelle', jour: 5, debut: '2026-01-01', fin: null, statut: 'actif', ...t, ...p,
});
export const donnees = (p: Partial<Donnees> = {}): Donnees => ({
  comptes: [], categories: categoriesInitiales('').map((c) => ({ id: c.id, ...c.contenu })), budgets: [], recurrences: [], previsions: [], operations: [], ...p,
});
export const m = <T extends Mutation['table']>(table: T, { id, ...contenu }: { id: string }) => mutation(table, id, contenu as never);

let n = 0;
export class Appareil {
  attentes: number[] = [];
  constructor(readonly db: Base, readonly nom: string, readonly google: FauxGoogle, readonly classeur: string) {}
  static async creer(google: FauxGoogle, classeur: string): Promise<Appareil> {
    const nom = `test-${++n}`;
    return new Appareil(await ouvrirBase(nom), nom, google, classeur);
  }
  async redemarrer(): Promise<Appareil> {
    this.db.close();
    return new Appareil(await ouvrirBase(this.nom), this.nom, this.google, this.classeur);
  }
  appel = creerAppel({ jeton: () => 'jeton-test', surSessionExpiree: () => undefined, attendre: async (ms) => void this.attentes.push(ms), fetch: (...a) => this.google.fetch(...a) });
  sync = () => synchroniser(this.db, this.appel, this.classeur, async (ms) => void this.attentes.push(ms));
  saisir = (...x: Mutation[]) => enregistrer(this.db, x);
  etat = () => lireTout(this.db);
  donnees = async () => (await this.etat()).donnees;
}

/** Tableur créé par le vrai code de création, avec catégories et deux comptes. */
export async function installer(google: FauxGoogle): Promise<Appareil> {
  const appel = creerAppel({ jeton: () => 'jeton-test', surSessionExpiree: () => undefined, attendre: async () => undefined, fetch: (...a) => google.fetch(...a) });
  let creation: Creation | null = null;
  const id = await creerClasseur(appel, { lire: () => creation, ecrire: (c) => void (creation = c) }, 'Test', async () => undefined);
  const a = await Appareil.creer(google, id);
  await a.saisir(
    ...categoriesInitiales('').map((c) => mutation('categories', c.id, c.contenu)),
    m('comptes', compte('especes', 50_000, { nom: 'Espèces' })),
    m('comptes', compte('mvola', 500_000, { nom: 'MVola', type: 'mvola' })),
  );
  await a.sync();
  return a;
}
