import type { Appel } from './api';
import {
  COLONNES, ErreurSchema, lireFeuille, lireParametres, MARQUEUR_APPLICATION, ONGLET_PARAMETRES, ONGLETS, VERSION_SCHEMA,
  type Cellules, type Colonne, type Feuille, type Instantane, type Valeur,
} from './schema';
import { LIBELLES_FREQUENCE, LIBELLES_STATUT_PREVISION, LIBELLES_STATUT_RECURRENCE, LIBELLES_TYPE_COMPTE, TABLES, type Table } from '../domaine/types';
import type { Ecriture } from '../sync/plan';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
export const DRIVE = 'https://www.googleapis.com/drive/v3';
export const TYPE_TABLEUR = 'application/vnd.google-apps.spreadsheet';

const FORMATS = {
  texte: { type: 'TEXT', pattern: '@' },
  date: { type: 'DATE', pattern: 'yyyy-mm-dd' },
  montant: { type: 'NUMBER', pattern: '#,##0' },
} as const;

/** `stringValue` est stocké tel quel par Sheets : une note « =1+1 » n'est jamais évaluée. */
function cellule(col: Colonne, v: Valeur) {
  const numberFormat = FORMATS[col.format];
  const userEnteredValue = v === null ? {} : typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: v };
  return { userEnteredValue, userEnteredFormat: { numberFormat } };
}
const CHAMPS = 'userEnteredValue,userEnteredFormat.numberFormat';

/** Traduit les écritures en une seule requête batchUpdate, que Google applique entièrement ou pas du tout. */
export function versRequetes(ecritures: readonly Ecriture[], feuilles: Record<Table, Feuille>): unknown[] {
  const requetes: unknown[] = [];
  const ajouts = new Map<Table, Cellules[]>();
  for (const e of ecritures) {
    if (e.numero === undefined) {
      ajouts.set(e.table, [...(ajouts.get(e.table) ?? []), e.cellules]);
      continue;
    }
    const f = feuilles[e.table];
    const cols = COLONNES[e.table].filter((c) => c.cle in e.cellules).map((c) => ({ c, pos: f.positions[c.cle]! })).sort((a, b) => a.pos - b.pos);
    // Segments contigus : on n'écrit jamais dans une colonne ajoutée par l'utilisateur.
    for (let i = 0; i < cols.length; ) {
      let j = i + 1;
      while (j < cols.length && cols[j]!.pos === cols[j - 1]!.pos + 1) j++;
      requetes.push({
        updateCells: {
          start: { sheetId: f.sheetId, rowIndex: e.numero - 1, columnIndex: cols[i]!.pos },
          rows: [{ values: cols.slice(i, j).map(({ c }) => cellule(c, e.cellules[c.cle] ?? null)) }],
          fields: CHAMPS,
        },
      });
      i = j;
    }
  }
  for (const [table, lignes] of ajouts) {
    const f = feuilles[table];
    const largeur = Math.max(...Object.values(f.positions)) + 1;
    requetes.push({
      appendCells: {
        sheetId: f.sheetId,
        rows: lignes.map((l) => {
          const values: unknown[] = Array.from({ length: largeur }, () => ({}));
          for (const c of COLONNES[table]) values[f.positions[c.cle]!] = cellule(c, l[c.cle] ?? null);
          return { values };
        }),
        fields: CHAMPS,
      },
    });
  }
  return requetes;
}

interface MetaClasseur {
  spreadsheetId: string;
  properties: { title: string };
  sheets: { properties: { sheetId: number; title: string } }[];
}

export const chemin = (id: string) => `${SHEETS}/${encodeURIComponent(id)}`;

/**
 * Lit tout le classeur. Toute anomalie de structure lève ErreurSchema AVANT la moindre comparaison.
 * Structure et données sont demandées en même temps : sur un réseau lent, l'attente est divisée par deux.
 */
export async function lireClasseur(appel: Appel, id: string): Promise<Instantane> {
  const onglets = [ONGLET_PARAMETRES, ...TABLES.map((t) => ONGLETS[t])];
  const p = new URLSearchParams({ majorDimension: 'ROWS', valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER' });
  for (const o of onglets) p.append('ranges', `'${o}'`);
  const [structure, donnees] = await Promise.allSettled([
    appel<MetaClasseur>(`${chemin(id)}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)`, { operation: 'lecture de la structure du tableur' }),
    appel<{ valueRanges?: { values?: Valeur[][] }[] }>(`${chemin(id)}/values:batchGet?${p}`, { operation: 'lecture des données du tableur' }),
  ]);
  if (structure.status === 'rejected') throw structure.reason;
  const meta = structure.value;
  const parTitre = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
  const raisons = onglets.filter((o) => !parTitre.has(o)).map((o) => `Onglet « ${o} » introuvable.`);
  // Avant l'échec des données : Google refuse la lecture d'un onglet absent sans dire clairement lequel.
  if (raisons.length) throw new ErreurSchema(raisons);
  if (donnees.status === 'rejected') throw donnees.reason;
  const { valueRanges } = donnees.value;
  if (valueRanges?.length !== onglets.length) throw new ErreurSchema(['Lecture incomplète du tableur : rien n\'a été modifié.']);

  lireParametres(valueRanges[0]!.values ?? [], raisons);
  const feuilles = {} as Record<Table, Feuille>;
  TABLES.forEach((t, i) => {
    feuilles[t] = lireFeuille(t, parTitre.get(ONGLETS[t])!, valueRanges[i + 1]!.values ?? [], raisons);
  });
  if (raisons.length) throw new ErreurSchema(raisons);
  return { titre: meta.properties.title, feuilles };
}

export async function ecrireClasseur(appel: Appel, id: string, ecritures: readonly Ecriture[], feuilles: Record<Table, Feuille>): Promise<void> {
  await appel(`${chemin(id)}:batchUpdate`, { operation: 'écriture dans le tableur', methode: 'POST', corps: { requests: versRequetes(ecritures, feuilles) } });
}

const IDS_FEUILLES: Record<Table, number> = { comptes: 2, categories: 3, operations: 1, budgets: 4, previsions: 6, recurrences: 7 };
const ORDRE: readonly Table[] = ['operations', 'previsions', 'recurrences', 'comptes', 'categories', 'budgets'];
const GRIS = { red: 0.93, green: 0.93, blue: 0.93 };

/** Onglets et en-têtes, en une seule requête : Google applique tout ou rien, jamais un tableur à moitié prêt. */
export function corpsInitialisation(feuillesVides: readonly number[]): { requests: unknown[] } {
  const entete = (t: string, technique = false) => ({
    userEnteredValue: { stringValue: t },
    userEnteredFormat: { textFormat: { bold: true }, ...(technique ? { backgroundColor: GRIS } : {}) },
  });
  const ligne = (...v: string[]) => ({ values: v.map((x) => ({ userEnteredValue: { stringValue: x }, userEnteredFormat: { numberFormat: FORMATS.texte } })) });
  const onglet = (sheetId: number, title: string, index: number, rowCount: number, columnCount: number, rows: unknown[]) => [
    { addSheet: { properties: { sheetId, title, index, gridProperties: { frozenRowCount: 1, rowCount, columnCount } } } },
    { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows, fields: 'userEnteredValue,userEnteredFormat' } },
  ];
  return {
    requests: [
      { updateSpreadsheetProperties: { properties: { locale: 'fr_FR', timeZone: 'Indian/Antananarivo' }, fields: 'locale,timeZone' } },
      ...ORDRE.flatMap((t, i) => onglet(IDS_FEUILLES[t], ONGLETS[t], i, 1000, COLONNES[t].length, [{ values: COLONNES[t].map((c) => entete(c.titre, c.technique)) }])),
      ...onglet(5, ONGLET_PARAMETRES, ORDRE.length, 50, 3, [
        { values: ['Paramètre', 'Valeur', 'Description'].map((t) => entete(t)) },
        ligne('application', MARQUEUR_APPLICATION, 'Technique : ne pas modifier.'),
        ligne('version_schema', String(VERSION_SCHEMA), 'Technique : ne pas modifier.'),
        ligne('devise', 'MGA', 'Montants entiers en ariary.'),
        ligne('fuseau', 'Indian/Antananarivo', 'Fuseau des dates financières.'),
        ligne('regle_solde_initial', 'debut_de_journee', 'Les opérations antérieures à la date du solde initial n\'en modifient pas le solde.'),
      ]),
      // La feuille vide que Google ajoute à tout nouveau tableur.
      ...feuillesVides.map((sheetId) => ({ deleteSheet: { sheetId } })),
    ],
  };
}

/** Formats, listes déroulantes et avertissements : du confort, l'application fonctionne sans. */
export function corpsMiseEnForme(): unknown {
  const requests: unknown[] = [];
  const OUI_NON = ['OUI', 'NON'];
  const listes: Partial<Record<Table, Record<string, readonly string[]>>> = {
    comptes: { type: Object.values(LIBELLES_TYPE_COMPTE), archive: OUI_NON },
    categories: { type: ['Dépense', 'Revenu'], archive: OUI_NON },
    operations: { type: ['Dépense', 'Revenu', 'Transfert'], supprime: OUI_NON },
    previsions: { type: ['Dépense', 'Revenu'], statut: Object.values(LIBELLES_STATUT_PREVISION) },
    recurrences: { type: ['Dépense', 'Revenu'], frequence: Object.values(LIBELLES_FREQUENCE), statut: Object.values(LIBELLES_STATUT_RECURRENCE) },
  };
  const plages: Partial<Record<Table, Record<string, string>>> = {
    operations: { categorie: `='${ONGLETS.categories}'!$A$2:$A`, compte: `='${ONGLETS.comptes}'!$A$2:$A`, compteDestination: `='${ONGLETS.comptes}'!$A$2:$A` },
    previsions: { categorie: `='${ONGLETS.categories}'!$A$2:$A`, compte: `='${ONGLETS.comptes}'!$A$2:$A` },
    recurrences: { categorie: `='${ONGLETS.categories}'!$A$2:$A`, compte: `='${ONGLETS.comptes}'!$A$2:$A` },
    budgets: { categorie: `='${ONGLETS.categories}'!$A$2:$A` },
  };
  for (const t of ORDRE) {
    const sheetId = IDS_FEUILLES[t];
    COLONNES[t].forEach((c, i) => {
      const range = { sheetId, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 };
      requests.push({ repeatCell: { range, cell: { userEnteredFormat: { numberFormat: FORMATS[c.format] } }, fields: 'userEnteredFormat.numberFormat' } });
      const valider = (condition: unknown) => requests.push({ setDataValidation: { range, rule: { condition, strict: false, showCustomUi: true } } });
      const liste = listes[t]?.[c.cle];
      const plage = plages[t]?.[c.cle];
      if (liste) valider({ type: 'ONE_OF_LIST', values: liste.map((userEnteredValue) => ({ userEnteredValue })) });
      else if (plage) valider({ type: 'ONE_OF_RANGE', values: [{ userEnteredValue: plage }] });
      else if (c.format === 'date') valider({ type: 'DATE_IS_VALID' });
      else if (c.cle === 'montant') valider({ type: t === 'budgets' ? 'NUMBER_GREATER_THAN_EQ' : 'NUMBER_GREATER', values: [{ userEnteredValue: '0' }] });
    });
    const premiere = COLONNES[t].findIndex((c) => c.technique);
    requests.push({
      addProtectedRange: { protectedRange: { range: { sheetId, startColumnIndex: premiere, endColumnIndex: COLONNES[t].length }, description: 'Colonnes techniques gérées par l\'application', warningOnly: true } },
    });
  }
  const colSupprime = COLONNES.operations.findIndex((c) => c.cle === 'supprime');
  requests.push({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [{ sheetId: IDS_FEUILLES.operations, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLONNES.operations.length }],
        booleanRule: {
          condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: `=$${String.fromCharCode(65 + colSupprime)}2="OUI"` }] },
          format: { textFormat: { strikethrough: true, foregroundColor: { red: 0.5, green: 0.5, blue: 0.5 } } },
        },
      },
    },
  });
  return { requests };
}

export interface FichierDrive { id: string; name: string; modifiedTime: string }

/** Avec la portée drive.file, Drive ne renvoie que les fichiers créés ou ouverts par cette application. */
export async function listerClasseurs(appel: Appel): Promise<FichierDrive[]> {
  const p = new URLSearchParams({ q: `mimeType='${TYPE_TABLEUR}' and trashed=false`, fields: 'files(id,name,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '50' });
  return (await appel<{ files?: FichierDrive[] }>(`${DRIVE}/files?${p}`, { operation: 'liste des tableurs' })).files ?? [];
}

export async function copierClasseur(appel: Appel, id: string, nom: string): Promise<FichierDrive> {
  return appel<FichierDrive>(`${DRIVE}/files/${encodeURIComponent(id)}/copy?fields=id,name,modifiedTime`, { operation: 'copie de sauvegarde', methode: 'POST', corps: { name: nom } });
}

export interface CompteGoogle { id: string; email: string }

export async function lireCompteGoogle(appel: Appel): Promise<CompteGoogle> {
  const { user } = await appel<{ user: { permissionId: string; emailAddress?: string } }>(`${DRIVE}/about?fields=user(permissionId,emailAddress)`, { operation: 'identification du compte' });
  return { id: user.permissionId, email: user.emailAddress ?? '' };
}

export type Partage = 'lien' | 'personnes' | null;

/** Lecture seule : l'application ne modifie jamais les droits d'accès. Aucune adresse n'est demandée. */
export async function lirePartage(appel: Appel, id: string): Promise<Partage> {
  const f = await appel<{ shared?: boolean; permissions?: { type: string }[] }>(`${DRIVE}/files/${encodeURIComponent(id)}?fields=shared,permissions(type)`, { operation: 'contrôle du partage' });
  if (f.permissions?.some((p) => p.type === 'anyone')) return 'lien';
  return f.shared ? 'personnes' : null;
}

export const urlClasseur = (id: string) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;
