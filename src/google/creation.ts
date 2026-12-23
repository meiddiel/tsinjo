import { normaliser } from '../domaine/calculs';
import { ErreurGoogle, pendant, temporisation, type Appel } from './api';
import { chemin, corpsInitialisation, corpsMiseEnForme, DRIVE, TYPE_TABLEUR } from './classeur';
import { ErreurSchema, ONGLET_PARAMETRES, ONGLETS } from './schema';

/**
 * Création d'un tableur privé, reprenable à chaque étape :
 *   1. une clé aléatoire est notée sur l'appareil AVANT tout appel ;
 *   2. Drive crée un tableur vide portant cette clé (appProperties, lisible par cette application seule) ;
 *   3. un unique batchUpdate, atomique, ajoute onglets et en-têtes.
 * Après un échec ambigu, on cherche la clé avant de recréer : pas de second tableur.
 *
 * Le fichier est créé par Drive et non par spreadsheets.create : Drive accepte la clé, et donne une raison
 * exploitable (stockage plein, par exemple) là où Sheets peut répondre un simple PERMISSION_DENIED.
 */
export interface Creation { cle: string; id?: string }
export interface SuiviCreation {
  lire: () => Creation | null;
  ecrire: (c: Creation) => void;
}

const CLE = 'tsinjoCreation';
const CHAMPS = 'id,shared,trashed';
const TENTATIVES = 3;
interface Fichier { id: string; shared?: boolean; trashed?: boolean }
type Attendre = (ms: number) => Promise<void>;

async function chercher(appel: Appel, cle: string): Promise<Fichier | undefined> {
  const p = new URLSearchParams({
    q: `appProperties has { key='${CLE}' and value='${cle}' } and mimeType='${TYPE_TABLEUR}' and trashed=false`,
    fields: `files(${CHAMPS})`, orderBy: 'createdTime', pageSize: '1',
  });
  return (await appel<{ files?: Fichier[] }>(`${DRIVE}/files?${p}`, { operation: 'recherche d\'une création interrompue' })).files?.[0];
}

/** Un fichier déjà noté mais supprimé depuis par l'utilisateur n'est pas une erreur : il faut en créer un autre. */
async function verifier(appel: Appel, id: string): Promise<Fichier | undefined> {
  try {
    const f = await appel<Fichier>(`${DRIVE}/files/${encodeURIComponent(id)}?fields=${CHAMPS}`, { operation: 'vérification du tableur créé' });
    return f.trashed ? undefined : f;
  } catch (e) {
    if (e instanceof ErreurGoogle && e.code === 'introuvable') return undefined;
    throw e;
  }
}

/** Un refus sans raison à la création est souvent un stockage plein : on le vérifie au lieu de le supposer. */
async function preciserRefus(appel: Appel, e: ErreurGoogle): Promise<ErreurGoogle> {
  if (e.code !== 'refus') return e;
  let constat = 'espace de stockage non vérifiable';
  try {
    const { storageQuota: q } = await appel<{ storageQuota?: { limit?: string; usage?: string } }>(`${DRIVE}/about?fields=storageQuota(limit,usage)`, { operation: 'vérification de l\'espace de stockage' });
    if (q?.limit !== undefined && Number(q.usage) >= Number(q.limit)) {
      return new ErreurGoogle('stockage', 'L\'espace de stockage de votre compte Google est plein. Libérez de la place (Drive, Gmail, Photos), puis réessayez.', 0, { ...e.diagnostic!, constat: 'espace de stockage plein' });
    }
    constat = 'espace de stockage disponible';
  } catch {
    /* le premier refus reste l'information utile */
  }
  return new ErreurGoogle(e.code, e.message, 0, { ...e.diagnostic!, constat });
}

async function obtenirFichier(appel: Appel, suivi: SuiviCreation, nom: string, attendre: Attendre): Promise<Fichier> {
  const connue = suivi.lire();
  if (connue?.id) {
    const f = await verifier(appel, connue.id);
    if (f) return f;
  }
  const cle = connue && !connue.id ? connue.cle : crypto.randomUUID();
  let aChercher = !!connue && !connue.id;
  suivi.ecrire({ cle });
  for (let tentative = 1; ; tentative++) {
    try {
      const f = (aChercher ? await chercher(appel, cle) : undefined) ?? await appel<Fichier>(`${DRIVE}/files?fields=${CHAMPS}&ignoreDefaultVisibility=true`, {
        operation: 'création du fichier', methode: 'POST', corps: { name: nom, mimeType: TYPE_TABLEUR, appProperties: { [CLE]: cle } },
      });
      suivi.ecrire({ cle, id: f.id });
      return f;
    } catch (e) {
      if (!(e instanceof ErreurGoogle)) throw e;
      if (!e.passagere || tentative >= TENTATIVES) throw await preciserRefus(appel, e);
      aChercher = true;
      await attendre(Math.max(e.attendreMs, temporisation(tentative)));
    }
  }
}

interface Structure { sheets: { properties: { sheetId: number; title: string }; data?: { rowData?: { values?: { userEnteredValue?: unknown }[] }[] }[] }[] }

/** Vrai si les onglets viennent d'être créés, faux s'ils l'étaient déjà. */
async function initialiser(appel: Appel, id: string, attendre: Attendre): Promise<boolean> {
  const attendus = [...Object.values(ONGLETS), ONGLET_PARAMETRES];
  for (let tentative = 1; ; tentative++) {
    try {
      const { sheets } = await appel<Structure>(`${chemin(id)}?fields=sheets(properties(sheetId,title),data.rowData.values.userEnteredValue)`, { operation: 'lecture du nouveau tableur' });
      const presents = sheets.filter((s) => attendus.some((a) => normaliser(a) === normaliser(s.properties.title)));
      if (presents.length === attendus.length) return false;
      if (presents.length) throw new ErreurSchema(['Le tableur en cours de création a été modifié. Mettez-le à la corbeille, puis recommencez.']);
      // Une feuille où quelque chose a été écrit entre-temps est conservée.
      const vides = sheets.filter((s) => !s.data?.some((d) => d.rowData?.some((l) => l.values?.some((v) => v.userEnteredValue)))).map((s) => s.properties.sheetId);
      await appel(`${chemin(id)}:batchUpdate`, { operation: 'création des onglets', methode: 'POST', corps: corpsInitialisation(vides) });
      return true;
    } catch (e) {
      // L'accès à un fichier tout juste créé peut mettre un instant à se propager entre Drive et Sheets.
      const propagation = e instanceof ErreurGoogle && (e.code === 'refus' || e.code === 'introuvable');
      if (!(e instanceof ErreurGoogle) || !(e.passagere || propagation) || tentative >= TENTATIVES) throw e;
      await attendre(Math.max(e.attendreMs, temporisation(tentative)));
    }
  }
}

/** Ne touche à aucun fichier existant. En cas d'échec, un nouvel appel avec le même suivi reprend où c'était resté. */
export async function creerClasseur(appel: Appel, suivi: SuiviCreation, nom: string, attendre: Attendre): Promise<string> {
  const f = await pendant('Le tableur n\'a pas pu être créé.', () => obtenirFichier(appel, suivi, nom, attendre));
  if (f.shared) throw new ErreurGoogle('requete', 'Le tableur créé est partagé avec d\'autres personnes. Retirez ce partage dans Google Drive, puis réessayez.', 0, { operation: 'contrôle de confidentialité', constat: 'fichier partagé' });
  await pendant('Le tableur est créé dans votre Drive, mais sa préparation a échoué. Réessayez : elle reprendra sur le même fichier.', async () => {
    if (!(await initialiser(appel, f.id, attendre))) return;
    // Confort seulement : l'application fonctionne sans.
    await appel(`${chemin(f.id)}:batchUpdate`, { operation: 'mise en forme', methode: 'POST', corps: corpsMiseEnForme() }).catch(() => undefined);
  });
  return f.id;
}
