export type CodeErreur = 'session' | 'hors_ligne' | 'quota' | 'refus' | 'introuvable' | 'serveur' | 'api_desactivee' | 'requete';

export class ErreurGoogle extends Error {
  constructor(readonly code: CodeErreur, message: string, readonly attendreMs = 0) {
    super(message);
    this.name = 'ErreurGoogle';
  }
  /** Vaut la peine de réessayer plus tard, sans intervention de l'utilisateur. */
  get passagere(): boolean {
    return this.code === 'hors_ligne' || this.code === 'quota' || this.code === 'serveur';
  }
}

export interface Dependances {
  /** Jeton d'accès en mémoire, ou null s'il faut se reconnecter. */
  jeton: () => string | null;
  surSessionExpiree: () => void;
  attendre: (ms: number) => Promise<void>;
  fetch: typeof fetch;
}

const TENTATIVES_LECTURE = 5;
const DELAI_MAX = 32_000;
const TIMEOUT = 30_000;

/** Temporisation exponentielle avec part aléatoire, comme recommandé par Google. */
export function temporisation(tentative: number, alea = Math.random()): number {
  return Math.min(2 ** tentative * 1000 + alea * 1000, DELAI_MAX);
}

async function erreurDepuis(r: Response): Promise<ErreurGoogle> {
  let detail = '';
  try {
    detail = JSON.stringify(await r.json());
  } catch {
    /* corps vide ou non JSON */
  }
  const attendre = Number(r.headers.get('Retry-After')) * 1000 || 0;
  if (r.status === 401) return new ErreurGoogle('session', 'La session Google a expiré ou a été révoquée.');
  if (r.status === 429 || (r.status === 403 && /rateLimitExceeded|RESOURCE_EXHAUSTED|quotaExceeded/i.test(detail))) {
    return new ErreurGoogle('quota', 'Quota Google momentanément atteint. Nouvel essai automatique.', attendre);
  }
  if (r.status === 403 && /SERVICE_DISABLED|accessNotConfigured/i.test(detail)) {
    return new ErreurGoogle('api_desactivee', 'L\'API Google Sheets ou Google Drive n\'est pas activée dans le projet Google Cloud.');
  }
  if (r.status === 403) return new ErreurGoogle('refus', 'Google refuse l\'accès à ce fichier avec ce compte.');
  if (r.status === 404) return new ErreurGoogle('introuvable', 'Tableur introuvable : supprimé, ou non autorisé pour cette application.');
  if (r.status >= 500) return new ErreurGoogle('serveur', 'Google est momentanément indisponible.', attendre);
  return new ErreurGoogle('requete', `Google a refusé la demande (code ${r.status}).`);
}

export type Appel = <T>(url: string, options?: { methode?: 'GET' | 'POST'; corps?: unknown }) => Promise<T>;

/**
 * Les lectures sont retentées ici. Les écritures ne le sont JAMAIS à l'aveugle : après un échec ambigu,
 * le moteur relit le tableur pour savoir si l'écriture est passée, ce qui évite les doublons.
 */
export function creerAppel(d: Dependances): Appel {
  return async <T,>(url: string, { methode = 'GET', corps }: { methode?: 'GET' | 'POST'; corps?: unknown } = {}): Promise<T> => {
    for (let tentative = 0; ; tentative++) {
      const jeton = d.jeton();
      if (!jeton) throw new ErreurGoogle('session', 'Reconnectez-vous à Google pour synchroniser.');
      let erreur: ErreurGoogle;
      try {
        const r = await d.fetch(url, {
          method: methode,
          // Le jeton ne voyage que dans l'en-tête, jamais dans l'URL ; aucun cache HTTP.
          headers: { Authorization: `Bearer ${jeton}`, ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }) },
          ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
          cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(TIMEOUT),
        });
        if (r.ok) return (await r.json()) as T;
        erreur = await erreurDepuis(r);
      } catch {
        erreur = new ErreurGoogle('hors_ligne', 'Connexion à Google impossible. Vérifiez Internet.');
      }
      if (erreur.code === 'session') d.surSessionExpiree();
      if (methode !== 'GET' || !erreur.passagere || tentative >= TENTATIVES_LECTURE - 1) throw erreur;
      await d.attendre(Math.max(erreur.attendreMs, temporisation(tentative)));
    }
  };
}
