import { deleteDB } from 'idb';
import { categoriesInitiales } from '../domaine/defauts';
import { aujourdhui } from '../domaine/dates';
import { creerAppel, ErreurGoogle, temporisation, type Appel } from '../google/api';
import { copierClasseur, creerClasseur, lireClasseur, lireCompteGoogle, listerClasseurs, type CompteGoogle } from '../google/classeur';
import { ErreurSchema } from '../google/schema';
import { SessionGoogle } from '../google/session';
import { MIGRATIONS, ouvrirBase, type Anomalie, type Base } from '../stockage/base';
import { ecrireMeta, effacerMeta, enregistrer, lireMeta, lireTout, mutation, remplacerLigneInvalide, resoudreConflit, type Choix, type EtatLocal, type Mutation } from '../stockage/depot';
import { synchroniser } from '../sync/moteur';
import { donneesDemo } from './demo';
import { activerProfil, desactiverProfil, idProfil, PROFIL_DEMO, profilActif, retirerProfil, type Profil } from './profils';

export interface EtatApplication {
  phase: 'chargement' | 'accueil' | 'pret' | 'panne';
  profil: Profil | null;
  local: EtatLocal | null;
  enLigne: boolean;
  /** Compte Google vérifié de la session en cours. */
  session: CompteGoogle | null;
  syncEnCours: boolean;
  erreurSync: { titre: string; details: string[]; reconnexion: boolean } | null;
  aujourdhui: string;
}

const attendre = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const INTERVALLE = 5 * 60_000;

export class Application {
  #etat: EtatApplication = {
    phase: 'chargement', profil: null, local: null, enLigne: navigator.onLine, session: null, syncEnCours: false, erreurSync: null, aujourdhui: aujourdhui(),
  };
  #abonnes = new Set<() => void>();
  #db: Base | null = null;
  #minuterie: ReturnType<typeof setTimeout> | undefined;
  #echecs = 0;
  #canal = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('suivi-depenses');
  readonly google = new SessionGoogle(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  readonly appel: Appel = creerAppel({
    jeton: () => this.google.jeton(),
    surSessionExpiree: () => {
      this.google.oublier();
      this.#changer({ session: null });
    },
    attendre,
    fetch: (...a) => fetch(...a),
  });

  lire = () => this.#etat;
  abonner = (f: () => void) => {
    this.#abonnes.add(f);
    return () => void this.#abonnes.delete(f);
  };
  #changer(p: Partial<EtatApplication>) {
    this.#etat = { ...this.#etat, ...p };
    for (const f of this.#abonnes) f();
  }

  async demarrer() {
    addEventListener('online', () => {
      this.#changer({ enLigne: true });
      this.programmer(500);
    });
    addEventListener('offline', () => this.#changer({ enLigne: false }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      this.#changer({ aujourdhui: aujourdhui() });
      this.programmer(500);
    });
    setInterval(() => {
      const jour = aujourdhui();
      if (jour !== this.#etat.aujourdhui) this.#changer({ aujourdhui: jour });
      if (this.#etat.session && !this.google.jeton()) this.#changer({ session: null });
    }, 30_000);
    setInterval(() => document.visibilityState === 'visible' && this.programmer(0), INTERVALLE);
    this.#canal?.addEventListener('message', (e) => {
      if (e.data === this.#etat.profil?.id) void this.rafraichir();
    });
    const p = profilActif();
    if (p) await this.#ouvrir(p);
    else this.#changer({ phase: 'accueil' });
  }

  async #ouvrir(profil: Profil) {
    try {
      this.#db?.close();
      this.#db = await ouvrirBase(profil.id, MIGRATIONS, () => this.#changer({ phase: 'panne' }));
      this.#changer({ profil, local: await lireTout(this.#db), phase: 'pret', erreurSync: null });
    } catch {
      this.#changer({ phase: 'panne' });
    }
  }

  async rafraichir() {
    if (this.#db) this.#changer({ local: await lireTout(this.#db) });
  }
  async #apresChangement() {
    this.#canal?.postMessage(this.#etat.profil?.id);
    await this.rafraichir();
  }
  get #base(): Base {
    if (!this.#db) throw new Error('Base locale fermée.');
    return this.#db;
  }

  /** La promesse n'aboutit qu'une fois les données réellement écrites sur l'appareil. */
  async enregistrer(m: Mutation[]) {
    await enregistrer(this.#base, m);
    await this.#apresChangement();
    this.programmer(1500);
  }
  async resoudre(groupes: string[], choix: Choix) {
    for (const g of groupes) await resoudreConflit(this.#base, g, choix);
    await this.#apresChangement();
    this.programmer(500);
  }
  async remplacerLigne(a: Anomalie) {
    await remplacerLigneInvalide(this.#base, a);
    await this.#apresChangement();
    this.programmer(500);
  }
  lireBrouillon = <T>(cle: string) => lireMeta<T>(this.#base, `brouillon:${cle}`);
  ecrireBrouillon = (cle: string, v: unknown) => ecrireMeta(this.#base, `brouillon:${cle}`, v);
  effacerBrouillon = (cle: string) => effacerMeta(this.#base, `brouillon:${cle}`);

  // --- Synchronisation ---

  programmer(delai: number) {
    const { profil, session, enLigne } = this.#etat;
    if (profil?.genre !== 'google' || !profil.configure || !session || !enLigne) return;
    clearTimeout(this.#minuterie);
    this.#minuterie = setTimeout(() => void this.synchroniser(), delai);
  }

  async synchroniser(): Promise<boolean> {
    const { profil, syncEnCours, session } = this.#etat;
    if (profil?.genre !== 'google' || syncEnCours) return false;
    if (!session || !this.google.jeton()) {
      this.#changer({ session: null, erreurSync: { titre: 'Reconnectez-vous à Google pour synchroniser.', details: ['Vos changements sont conservés sur cet appareil.'], reconnexion: true } });
      return false;
    }
    clearTimeout(this.#minuterie);
    this.#changer({ syncEnCours: true, erreurSync: null });
    try {
      const cycle = () => synchroniser(this.#base, this.appel, profil.classeurId, attendre, () => void this.#apresChangement());
      // Un seul onglet synchronise à la fois.
      if (navigator.locks) await navigator.locks.request(`sync:${profil.id}`, cycle);
      else await cycle();
      this.#echecs = 0;
      return true;
    } catch (e) {
      const passagere = e instanceof ErreurGoogle && e.passagere;
      this.#changer({
        erreurSync: {
          titre: e instanceof ErreurSchema ? 'Le tableur a été modifié d\'une façon que l\'application ne sait pas lire. Rien n\'a été changé.' : e instanceof ErreurGoogle ? e.message : 'La synchronisation a échoué. Vos données locales sont intactes.',
          details: e instanceof ErreurSchema ? e.raisons : [],
          reconnexion: e instanceof ErreurGoogle && e.code === 'session',
        },
      });
      if (passagere) setTimeout(() => this.programmer(0), 15_000 + temporisation(Math.min(this.#echecs++, 5)) * 4);
      return false;
    } finally {
      this.#changer({ syncEnCours: false });
      await this.#apresChangement();
      // Une saisie faite pendant le cycle repart sans attendre l'intervalle suivant.
      if (this.#echecs === 0 && !this.#etat.erreurSync && this.#aEnvoyer()) this.programmer(3000);
    }
  }
  #aEnvoyer(): boolean {
    const l = this.#etat.local;
    if (!l) return false;
    const retenus = new Set([...l.conflits.map((c) => c.cle), ...l.anomalies.filter((a) => a.id).map((a) => `${a.table}:${a.id}`)]);
    return [...l.file.keys()].some((k) => !retenus.has(k));
  }

  // --- Connexion ---

  /** Renvoie le compte connecté. Un compte différent du profil actif n'est jamais utilisé pour synchroniser. */
  async connecter(): Promise<CompteGoogle> {
    const profil = this.#etat.profil;
    await this.google.connecter({ email: profil?.genre === 'google' ? profil.email || undefined : undefined });
    const compte = await lireCompteGoogle(this.appel);
    if (profil?.genre === 'google' && compte.id !== profil.compteGoogle) {
      this.google.oublier();
      this.#changer({
        session: null,
        erreurSync: { titre: `Vous avez choisi ${compte.email || 'un autre compte'}, mais ces données appartiennent à ${profil.email || 'un autre compte Google'}.`, details: ['Rien n\'a été synchronisé. Reconnectez-vous avec le bon compte, ou déconnectez-vous dans Réglages pour changer de compte.'], reconnexion: true },
      });
      return compte;
    }
    this.#changer({ session: compte, erreurSync: null });
    this.programmer(0);
    return compte;
  }

  listerTableurs = () => listerClasseurs(this.appel);

  async creerTableur(): Promise<void> {
    const { id } = await creerClasseur(this.appel, 'Suivi des dépenses');
    await this.ouvrirTableur(id);
  }

  /** Vérifie d'abord la compatibilité en lecture seule : un tableur incompatible n'est jamais modifié. */
  async ouvrirTableur(classeurId: string): Promise<void> {
    const session = this.#etat.session;
    if (!session) throw new ErreurGoogle('session', 'Reconnectez-vous à Google.');
    const { titre } = await lireClasseur(this.appel, classeurId);
    const profil: Profil = { id: idProfil(session.id, classeurId), genre: 'google', compteGoogle: session.id, email: session.email, classeurId, titre, configure: false };
    await this.#ouvrir(profil);
    activerProfil(profil);
    // Demande au navigateur de ne pas évincer les données locales si l'espace manque.
    void navigator.storage?.persist?.();
    await this.preparer();
  }
  /** Première lecture, puis catégories initiales si le tableur est vide. Peut être rejouée après une interruption. */
  async preparer() {
    if (!(await this.synchroniser())) return;
    if (!this.#etat.local?.donnees.categories.length) await this.enregistrer(categoriesInitiales(new Date().toISOString()).map((c) => mutation('categories', c.id, c.contenu)));
    if (this.#etat.local?.donnees.comptes.length) this.terminerConfiguration();
  }
  terminerConfiguration() {
    const profil = { ...this.#etat.profil!, configure: true };
    activerProfil(profil);
    this.#changer({ profil });
    this.programmer(0);
  }

  async sauvegarder(): Promise<string> {
    const p = this.#etat.profil!;
    const nom = `${p.titre} — sauvegarde du ${this.#etat.aujourdhui}`;
    return (await copierClasseur(this.appel, p.classeurId, nom)).name;
  }

  async demarrerDemo() {
    await deleteDB(PROFIL_DEMO.id);
    await this.#ouvrir(PROFIL_DEMO);
    activerProfil(PROFIL_DEMO);
    await this.enregistrer(donneesDemo());
  }

  #quitter() {
    this.google.oublier();
    clearTimeout(this.#minuterie);
    this.#db?.close();
    this.#db = null;
    this.#changer({ phase: 'accueil', profil: null, local: null, session: null, erreurSync: null });
    location.hash = '#/';
  }
  /** Les données locales et les changements en attente restent dans la base de ce profil. */
  deconnecter() {
    desactiverProfil();
    this.#quitter();
  }
  async revoquer() {
    await this.google.revoquer();
    this.deconnecter();
  }
  async effacerDonneesLocales() {
    const id = this.#etat.profil!.id;
    this.#quitter();
    retirerProfil(id);
    await deleteDB(id);
  }
}
