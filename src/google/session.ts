/**
 * Autorisation par le « modèle jeton » de Google Identity Services, seul flux officiel sans serveur.
 * Le jeton d'accès reste dans une variable : il disparaît à la fermeture de la page et n'est jamais
 * écrit dans IndexedDB, localStorage, une URL ou un journal. Google ne fournit pas de jeton de
 * rafraîchissement ici : à l'expiration, l'utilisateur doit toucher « Se reconnecter ».
 */
export const PORTEE = 'https://www.googleapis.com/auth/drive.file';
const SCRIPT_GIS = 'https://accounts.google.com/gsi/client';

interface ReponseJeton { access_token?: string; expires_in?: string | number; scope?: string; error?: string }
interface ClientJeton { requestAccessToken: () => void }
interface OAuth2 {
  initTokenClient: (c: {
    client_id: string; scope: string; prompt: string; login_hint?: string; include_granted_scopes: boolean;
    callback: (r: ReponseJeton) => void; error_callback: (e: { type: string }) => void;
  }) => ClientJeton;
  revoke: (jeton: string, fin: () => void) => void;
}
declare global {
  interface Window { google?: { accounts?: { oauth2?: OAuth2 }; picker?: unknown } }
}

export class ErreurConnexion extends Error {
  constructor(readonly code: 'configuration' | 'script' | 'popup_bloquee' | 'annulee' | 'refusee', message: string) {
    super(message);
    this.name = 'ErreurConnexion';
  }
}

const scripts = new Map<string, Promise<void>>();
export function chargerScript(src: string): Promise<void> {
  const enCours = scripts.get(src);
  if (enCours) return enCours;
  const p = new Promise<void>((ok, ko) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => {
      scripts.delete(src);
      s.remove();
      ko(new ErreurConnexion('script', 'Le service de connexion Google n\'a pas pu être chargé. Vérifiez Internet ou votre bloqueur de publicités.'));
    };
    document.head.append(s);
  });
  scripts.set(src, p);
  return p;
}

/** À appeler avant l'affichage du bouton : la fenêtre Google doit s'ouvrir directement au clic. */
export const preparerConnexion = () => chargerScript(SCRIPT_GIS);

export class SessionGoogle {
  #jeton: string | null = null;
  #expire = 0;

  constructor(private readonly clientId: string | undefined) {}

  get configuree(): boolean {
    return !!this.clientId && /\.apps\.googleusercontent\.com$/.test(this.clientId) && !this.clientId.includes('exemple');
  }

  jeton(): string | null {
    // Marge d'une minute pour ne pas démarrer un cycle avec un jeton mourant.
    if (this.#jeton && Date.now() > this.#expire - 60_000) this.#jeton = null;
    return this.#jeton;
  }

  oublier() {
    this.#jeton = null;
  }

  async connecter(options: { email?: string | undefined } = {}): Promise<void> {
    if (!this.configuree) throw new ErreurConnexion('configuration', 'L\'identifiant client Google n\'est pas configuré (voir le README).');
    if (!window.google?.accounts?.oauth2) await preparerConnexion();
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) throw new ErreurConnexion('script', 'Le service de connexion Google est indisponible.');
    const r = await new Promise<ReponseJeton>((ok, ko) => {
      oauth2.initTokenClient({
        client_id: this.clientId!,
        scope: PORTEE,
        // Réduit les questions lors d'une reconnexion ; force le choix du compte la première fois.
        prompt: options.email ? '' : 'select_account',
        ...(options.email ? { login_hint: options.email } : {}),
        include_granted_scopes: false,
        callback: ok,
        error_callback: (e) => ko(e.type === 'popup_failed_to_open'
          ? new ErreurConnexion('popup_bloquee', 'La fenêtre Google a été bloquée. Autorisez les fenêtres pop-up pour ce site puis réessayez.')
          : new ErreurConnexion('annulee', 'La fenêtre Google a été fermée avant la fin. Vos données locales sont intactes.')),
      }).requestAccessToken();
    });
    if (r.error || !r.access_token) throw new ErreurConnexion('refusee', 'Autorisation refusée. Rien n\'a été modifié ; vous pouvez réessayer.');
    if (!(r.scope ?? '').split(' ').includes(PORTEE)) {
      throw new ErreurConnexion('refusee', 'L\'accès aux fichiers de l\'application n\'a pas été coché sur l\'écran Google : il est nécessaire pour enregistrer vos données.');
    }
    this.#jeton = r.access_token;
    this.#expire = Date.now() + Number(r.expires_in ?? 3600) * 1000;
  }

  /** Retire l'autorisation donnée à l'application dans le compte Google. */
  async revoquer(): Promise<void> {
    const jeton = this.jeton();
    const oauth2 = window.google?.accounts?.oauth2;
    this.oublier();
    if (jeton && oauth2) await new Promise<void>((ok) => oauth2.revoke(jeton, ok));
  }
}
