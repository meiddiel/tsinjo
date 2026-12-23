export type CodeErreur =
  | 'session' | 'portee' | 'hors_ligne' | 'quota' | 'stockage' | 'refus' | 'introuvable' | 'serveur' | 'api_desactivee' | 'requete';

/** Faits techniques sans jeton, adresse, identifiant de fichier ni donnée saisie : peut être copié tel quel. */
export interface Diagnostic {
  /** Ce que l'application faisait, par exemple « création du fichier ». */
  operation: string;
  http?: number;
  /** Statut canonique de Google, par exemple PERMISSION_DENIED. */
  statut?: string;
  /** Raison détaillée, par exemple storageQuotaExceeded. */
  raison?: string;
  service?: string;
  /** Observation ajoutée par l'application. */
  constat?: string;
}

export class ErreurGoogle extends Error {
  constructor(readonly code: CodeErreur, message: string, readonly attendreMs = 0, readonly diagnostic: Diagnostic | null = null) {
    super(message);
    this.name = 'ErreurGoogle';
  }
  /** Vaut la peine de réessayer plus tard, sans intervention de l'utilisateur. */
  get passagere(): boolean {
    return this.code === 'hors_ligne' || this.code === 'quota' || this.code === 'serveur';
  }
}

/** Précise l'étape qui échoue, sans perdre la cause ni ses détails techniques. */
export async function pendant<T>(echec: string, f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (!(e instanceof ErreurGoogle)) throw e;
    throw new ErreurGoogle(e.code, `${echec} ${e.message}`, e.attendreMs, e.diagnostic);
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

interface CorpsErreur {
  error?: {
    status?: string;
    errors?: { reason?: string }[];
    details?: { reason?: string; metadata?: { service?: string } }[];
  };
}
const MESSAGES: Record<CodeErreur, string> = {
  session: 'La session Google a expiré ou a été révoquée. Reconnectez-vous.',
  portee: 'L\'autorisation Google est insuffisante. Reconnectez-vous en cochant l\'accès aux fichiers de l\'application.',
  hors_ligne: 'Connexion à Google impossible. Vérifiez Internet.',
  quota: 'Quota Google momentanément atteint. Réessayez dans une minute.',
  stockage: 'L\'espace de stockage de votre compte Google est plein. Libérez de la place (Drive, Gmail, Photos), puis réessayez.',
  refus: 'Google refuse cette action, sans en dire davantage.',
  introuvable: 'Tableur introuvable : supprimé, ou non autorisé pour cette application.',
  serveur: 'Google est momentanément indisponible.',
  api_desactivee: 'Une API nécessaire n\'est pas activée dans le projet Google Cloud.',
  requete: 'Google a refusé la demande.',
};
const NOMS_SERVICES: Record<string, string> = { 'sheets.googleapis.com': 'Google Sheets API', 'drive.googleapis.com': 'Google Drive API' };
/** Seuls des mots-clés sont repris : les messages libres de Google peuvent citer le contenu envoyé. */
const motCle = (v: unknown) => (typeof v === 'string' && /^[\w.-]{1,80}$/.test(v) ? v : undefined);

function coder(http: number, raisons: string): CodeErreur {
  if (http === 401) return 'session';
  // Avant « quota » : storageQuotaExceeded ne se résout pas en attendant.
  if (/storageQuotaExceeded/i.test(raisons)) return 'stockage';
  if (http === 429 || (http === 403 && /rateLimitExceeded|RATE_LIMIT_EXCEEDED|RESOURCE_EXHAUSTED|dailyLimitExceeded|quotaExceeded/i.test(raisons))) return 'quota';
  if (http === 403 && /SERVICE_DISABLED|accessNotConfigured/i.test(raisons)) return 'api_desactivee';
  if (http === 403 && /SCOPE_INSUFFICIENT|insufficientPermissions|insufficientScopes/i.test(raisons)) return 'portee';
  if (http === 403) return 'refus';
  if (http === 404) return 'introuvable';
  return http >= 500 ? 'serveur' : 'requete';
}

async function erreurDepuis(r: Response, operation: string): Promise<ErreurGoogle> {
  let e: CorpsErreur['error'];
  try {
    e = ((await r.json()) as CorpsErreur | null)?.error;
  } catch {
    /* corps vide ou non JSON */
  }
  const details = Array.isArray(e?.details) ? e.details : [];
  const erreurs = Array.isArray(e?.errors) ? e.errors : [];
  const statut = motCle(e?.status);
  const raisons = [...details, ...erreurs].map((x) => motCle(x?.reason)).filter((x) => x !== undefined);
  const service = motCle(details.find((x) => x?.metadata?.service)?.metadata?.service);
  const code = coder(r.status, [statut, ...raisons].join(' '));
  const message = code === 'api_desactivee' && service ? `${NOMS_SERVICES[service] ?? service} n'est pas activée dans le projet Google Cloud.` : MESSAGES[code];
  return new ErreurGoogle(code, message, Number(r.headers.get('Retry-After')) * 1000 || 0, {
    operation, http: r.status, ...(statut ? { statut } : {}), ...(raisons.length ? { raison: [...new Set(raisons)].join(', ') } : {}), ...(service ? { service } : {}),
  });
}

export interface OptionsAppel {
  /** Nom de l'étape, repris dans les détails techniques. */
  operation: string;
  methode?: 'GET' | 'POST';
  corps?: unknown;
}
export type Appel = <T>(url: string, options: OptionsAppel) => Promise<T>;

/**
 * Les lectures sont retentées ici. Les écritures ne le sont JAMAIS à l'aveugle : après un échec ambigu,
 * le moteur relit le tableur pour savoir si l'écriture est passée, ce qui évite les doublons.
 */
export function creerAppel(d: Dependances): Appel {
  return async <T,>(url: string, { operation, methode = 'GET', corps }: OptionsAppel): Promise<T> => {
    for (let tentative = 0; ; tentative++) {
      const jeton = d.jeton();
      if (!jeton) throw new ErreurGoogle('session', 'Reconnectez-vous à Google.', 0, { operation, constat: 'aucun jeton valide en mémoire' });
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
        erreur = await erreurDepuis(r, operation);
      } catch (e) {
        const delai = e instanceof DOMException && e.name === 'TimeoutError';
        erreur = new ErreurGoogle('hors_ligne', MESSAGES.hors_ligne, 0, { operation, constat: delai ? 'aucune réponse en 30 secondes' : 'aucune réponse exploitable (réseau coupé ou requête bloquée)' });
      }
      if (erreur.code === 'session') d.surSessionExpiree();
      if (methode !== 'GET' || !erreur.passagere || tentative >= TENTATIVES_LECTURE - 1) throw erreur;
      await d.attendre(Math.max(erreur.attendreMs, temporisation(tentative)));
    }
  };
}
