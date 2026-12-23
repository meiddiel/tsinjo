import { cleDe, type Anomalie, type Conflit, type Enregistrement, type EntreeFile, type RaisonConflit } from '../stockage/base';
import { TABLES, type Budget, type Categorie, type Compte, type Operation, type ParTable, type Table } from '../domaine/types';
import { decoder, encoder, estMarqueeSupprimee, type Reference, type References } from '../google/codec';
import type { Cellules, Instantane, Ligne } from '../google/schema';
import { identiques } from './empreinte';

/** Écriture à envoyer à Sheets. `numero` absent = nouvelle ligne à ajouter. */
export interface Ecriture {
  table: Table;
  numero?: number;
  cellules: Cellules;
  /** Les écritures d'un même groupe partent dans le même appel atomique. */
  groupe: string;
}

export interface Plan {
  aEcrire: Enregistrement[];
  aEffacer: string[];
  /** Entrées de file dont le contenu est confirmé dans Sheets. */
  confirmees: string[];
  conflits: Conflit[];
  anomalies: Anomalie[];
  ecritures: Ecriture[];
}

export interface EtatSync {
  enregistrements: Map<string, Enregistrement>;
  file: Map<string, EntreeFile>;
}

interface LigneDistante { ligne: Ligne; contenu: ParTable[Table]; reparations: Cellules }

const texte = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
export const brutDe = (l: Ligne) => JSON.stringify(Object.entries(l.cellules).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Fusion à trois voies, sans aucun effet de bord. Pour chaque identifiant, on compare :
 *   base    : dernière version commune connue,
 *   local   : version de l'application (en file si modifiée),
 *   distant : ligne lue dans Sheets.
 *
 *   local modifié  | distant modifié | résultat
 *   non            | oui             | importer
 *   oui            | non             | envoyer
 *   oui            | oui, identique  | confirmer
 *   oui            | oui, différent  | CONFLIT, rien n'est écrasé
 *   (indifférent)  | ligne disparue  | CONFLIT, l'utilisateur confirme ou restaure
 *   (indifférent)  | ligne invalide  | signaler, garder la version locale
 */
export function planifier(instantane: Instantane, etat: EtatSync, nouvelId: () => string, maintenant: string): Plan {
  const plan: Plan = { aEcrire: [], aEffacer: [], confirmees: [], conflits: [], anomalies: [], ecritures: [] };
  // Copie de travail : reflète les importations de cette passe, pour résoudre les références.
  const local = new Map(etat.enregistrements);
  const refs: References = { comptes: [], categories: [] };
  const libellesReecrits = new Set<string>();

  for (const table of TABLES) {
    planifierTable(table);
    if (table === 'comptes' || table === 'categories') refs[table] = references(table);
  }
  oublierAnciensNoms();
  return plan;

  function references(table: 'comptes' | 'categories'): Reference[] {
    const enConflit = new Map(plan.conflits.filter((c) => c.table === table).map((c) => [c.id, c]));
    return [...local.values()].filter((e) => e.table === table).map((e) => {
      const contenu = e.contenu as Compte | Categorie;
      const conflit = enConflit.get(e.id);
      const base = (conflit?.distant ?? null) as Compte | Categorie | null;
      return {
        id: e.id, nom: contenu.nom, anciensNoms: e.anciensNoms, gele: !!conflit,
        ...(base ? { nomDistant: base.nom } : {}),
        ...(table === 'categories' ? { type: (contenu as Categorie).type } : {}),
      };
    });
  }

  function anomalie(table: Table, ligne: Ligne, id: string, niveau: Anomalie['niveau'], message: string, brut?: string) {
    plan.anomalies.push({
      cle: `${table}:${ligne.numero}:${plan.anomalies.length}`, table, ligne: ligne.numero, id: id || null, niveau, message,
      ...(brut === undefined ? {} : { brut }),
    });
  }

  function planifierTable<T extends Table>(table: T) {
    const distants = new Map<string, LigneDistante>();
    /** Identifiants présents mais inexploitables : surtout ne pas les croire supprimés. */
    const retenus = new Map<string, Ligne | null>();
    const parId = new Map<string, Ligne[]>();

    for (const ligne of instantane.feuilles[table].lignes) {
      const id = texte(ligne.cellules.id);
      if (id) parId.set(id, [...(parId.get(id) ?? []), ligne]);
      else adopterLigneSansId(table, ligne);
    }

    for (const [id, lignes] of parId) {
      const connu = local.get(cleDe(table, id));
      const base = connu?.base ?? null;
      const decodees = lignes.map((ligne) => ({ ligne, d: decoder(table, ligne.cellules, refs) }));
      let choisie = decodees[0]!;
      if (decodees.length > 1) {
        const valides = decodees.filter((x) => x.d.contenu);
        const memes = valides.length === decodees.length && valides.every((x) => identiques(table, x.d.contenu, valides[0]!.d.contenu));
        const origine = memes ? decodees[0] : decodees.find((x) => identiques(table, x.d.contenu, base as ParTable[T] | null));
        if (!origine) {
          for (const x of decodees) anomalie(table, x.ligne, id, 'erreur', 'Identifiant présent sur plusieurs lignes différentes : aucune n\'est importée. Pour une nouvelle ligne, effacez sa cellule « Identifiant ».');
          retenus.set(id, null);
          continue;
        }
        choisie = origine;
        for (const x of decodees) {
          if (x !== origine) anomalie(table, x.ligne, id, 'erreur', memes ? 'Ligne en double, ignorée : vous pouvez la supprimer.' : 'Copie d\'une ligne existante, ignorée. Pour en faire une nouvelle ligne, effacez sa cellule « Identifiant ».');
        }
      }
      const { ligne, d } = choisie;
      let contenu = d.contenu as ParTable[Table] | null;
      if (!contenu && table === 'operations' && estMarqueeSupprimee(ligne.cellules)) {
        const reference = (base ?? connu?.contenu) as Operation | null | undefined;
        if (!reference) continue; // Supprimée et jamais connue ici : rien à importer.
        contenu = { ...reference, supprime: true };
      }
      if (!contenu) {
        anomalie(table, ligne, id, 'erreur', d.erreurs.join(' '), connu && decodees.length === 1 ? brutDe(ligne) : undefined);
        retenus.set(id, decodees.length === 1 ? ligne : null);
        continue;
      }
      for (const a of d.avertissements) anomalie(table, ligne, id, 'avertissement', a);
      distants.set(id, { ligne, contenu, reparations: contenu === d.contenu ? d.reparations : {} });
    }

    fusionner(table, distants, retenus);
  }

  /** Ligne saisie directement dans Sheets : on lui attribue un identifiant, elle sera importée à la passe suivante. */
  function adopterLigneSansId(table: Table, ligne: Ligne) {
    if (table === 'operations' && estMarqueeSupprimee(ligne.cellules)) return;
    const d = decoder(table, ligne.cellules, refs);
    if (!d.contenu) return anomalie(table, ligne, '', 'erreur', d.erreurs.join(' '));
    for (const a of d.avertissements) anomalie(table, ligne, '', 'avertissement', a);
    if (table === 'comptes' || table === 'categories') {
      const nom = (d.contenu as Compte).nom.toLowerCase();
      const pris = instantane.feuilles[table].lignes.some((l) => l !== ligne && texte(l.cellules.nom).toLowerCase() === nom && texte(l.cellules.type).toLowerCase() === texte(ligne.cellules.type).toLowerCase());
      if (pris) return anomalie(table, ligne, '', 'erreur', 'Ce nom existe déjà : la ligne n\'est pas importée.');
    }
    if (table === 'budgets') {
      const b = d.contenu as Budget;
      const pris = [...local.values()].some((e) => e.table === 'budgets' && (e.contenu as Budget).categorieId === b.categorieId && (e.contenu as Budget).mois === b.mois);
      if (pris) return anomalie(table, ligne, '', 'erreur', 'Un budget existe déjà pour cette catégorie et ce mois.');
    }
    plan.ecritures.push({
      table, numero: ligne.numero, groupe: `nouvelle:${table}:${ligne.numero}`,
      cellules: { ...d.reparations, id: nouvelId(), creeLe: texte(ligne.cellules.creeLe) || maintenant, modifieLe: maintenant },
    });
  }

  function fusionner(table: Table, distants: Map<string, LigneDistante>, retenus: Map<string, Ligne | null>) {
    const ids = new Set([...distants.keys(), ...[...local.values()].filter((e) => e.table === table).map((e) => e.id)]);
    type Decision =
      | { action: 'rien' | 'retenu' | 'importer' | 'confirmer' | 'envoyer' | 'ajouter' | 'oublier' | 'forcer' }
      | { action: 'conflit'; raison: RaisonConflit };

    const decider = (id: string): Decision => {
      const cle = cleDe(table, id);
      const e = local.get(cle);
      const attente = etat.file.get(cle);
      if (retenus.has(id)) {
        const ligne = retenus.get(id);
        return e && ligne && attente?.forcer !== undefined && attente.forcer === brutDe(ligne) ? { action: 'forcer' } : { action: 'retenu' };
      }
      const r = distants.get(id);
      if (r) {
        if (!e) return { action: 'importer' };
        if (identiques(table, e.contenu, r.contenu)) return { action: attente || !identiques(table, e.base, r.contenu) || e.envoye ? 'confirmer' : 'rien' };
        if (!attente) return { action: 'importer' };
        // `envoye` : l'envoi avait réussi même si la réponse s'est perdue ; ce n'est pas un conflit.
        if (identiques(table, e.base, r.contenu) || identiques(table, e.envoye, r.contenu)) return { action: 'envoyer' };
        return { action: 'conflit', raison: 'double_modification' };
      }
      if (!e) return { action: 'rien' };
      if (table === 'operations' && (e.contenu as Operation).supprime) return { action: 'oublier' };
      if (!e.base) return { action: 'ajouter' };
      return { action: 'conflit', raison: attente ? 'absente_modifiee' : 'absente' };
    };

    const decisions = new Map([...ids].map((id) => [id, decider(id)]));
    const groupeDe = (id: string) => {
      if (table !== 'operations') return cleDe(table, id);
      const o = (local.get(cleDe(table, id))?.contenu ?? distants.get(id)?.contenu) as Operation | undefined;
      return `operations:${o?.lieA ?? id}`;
    };

    // Un transfert et ses frais avancent ensemble ou pas du tout.
    if (table === 'operations') {
      const etatGroupe = new Map<string, 'conflit' | 'retenu'>();
      for (const [id, d] of decisions) {
        const g = groupeDe(id);
        if (d.action === 'conflit') etatGroupe.set(g, 'conflit');
        else if (d.action === 'retenu' && etatGroupe.get(g) !== 'conflit') etatGroupe.set(g, 'retenu');
      }
      for (const [id, d] of decisions) {
        const g = etatGroupe.get(groupeDe(id));
        if (g === 'conflit' && d.action !== 'conflit' && d.action !== 'retenu') decisions.set(id, { action: 'conflit', raison: 'groupe' });
        else if (g === 'retenu' && d.action !== 'rien' && d.action !== 'confirmer') decisions.set(id, { action: 'retenu' });
      }
    }

    for (const [id, d] of decisions) {
      const cle = cleDe(table, id);
      const e = local.get(cle);
      const r = distants.get(id);
      const poser = (x: Enregistrement) => {
        local.set(cle, x);
        plan.aEcrire.push(x);
      };
      switch (d.action) {
        case 'importer':
        case 'confirmer': {
          const anciensNoms = [...(e?.anciensNoms ?? [])];
          if (e && 'nom' in e.contenu && 'nom' in r!.contenu && e.contenu.nom !== r!.contenu.nom) anciensNoms.push(e.contenu.nom);
          poser({ cle, table, id, contenu: r!.contenu, base: r!.contenu, envoye: null, anciensNoms });
          if (etat.file.has(cle)) plan.confirmees.push(cle);
          break;
        }
        case 'envoyer':
          poser({ ...e!, base: r!.contenu, envoye: e!.contenu });
          plan.ecritures.push({ table, numero: r!.ligne.numero, groupe: groupeDe(id), cellules: encoder(table, id, e!.contenu, refs) });
          break;
        case 'forcer':
          poser({ ...e!, envoye: e!.contenu });
          plan.ecritures.push({ table, numero: retenus.get(id)!.numero, groupe: groupeDe(id), cellules: encoder(table, id, e!.contenu, refs) });
          break;
        case 'ajouter':
          poser({ ...e!, envoye: e!.contenu });
          plan.ecritures.push({ table, groupe: groupeDe(id), cellules: encoder(table, id, e!.contenu, refs) });
          break;
        case 'oublier':
          local.delete(cle);
          plan.aEffacer.push(cle);
          plan.confirmees.push(cle);
          break;
        case 'conflit':
          plan.conflits.push({ cle, groupe: groupeDe(id), table, id, raison: d.raison, local: e?.contenu ?? null, distant: r?.contenu ?? null });
          break;
      }
      if (r && Object.keys(r.reparations).length && d.action !== 'conflit' && d.action !== 'envoyer') {
        plan.ecritures.push({ table, numero: r.ligne.numero, groupe: groupeDe(id), cellules: r.reparations });
        for (const [col, refTable, ref] of [
          ['categorie', 'categories', 'categorieId'], ['compte', 'comptes', 'compteId'], ['compteDestination', 'comptes', 'compteDestinationId'],
        ] as const) {
          const cible = (r.contenu as unknown as Record<string, unknown>)[ref];
          if (col in r.reparations && typeof cible === 'string') libellesReecrits.add(cleDe(refTable, cible));
        }
      }
    }

    if (table === 'operations') {
      for (const [id, r] of distants) {
        const o = r.contenu as Operation;
        if (o.supprime) continue;
        if (o.previsionId && !local.has(cleDe('previsions', o.previsionId))) {
          anomalie(table, r.ligne, id, 'avertissement', 'La prévision liée est introuvable : l\'opération reste comptée normalement.');
        }
        if (!o.lieA) continue;
        const parent = local.get(cleDe('operations', o.lieA))?.contenu as Operation | undefined;
        if (!parent || parent.supprime || parent.type !== 'transfert') {
          anomalie(table, r.ligne, id, 'avertissement', 'Frais dont le transfert n\'existe plus : ils restent comptés comme une dépense.');
        }
      }
    }
  }

  /** Quand plus aucun libellé ne reste à réécrire, l'ancien nom redevient disponible pour autre chose. */
  function oublierAnciensNoms() {
    const attenteLibelles = plan.conflits.length > 0 || plan.anomalies.some((a) => a.niveau === 'erreur');
    if (attenteLibelles) return;
    const enCours = new Set([...plan.aEcrire.filter((e) => e.envoye).map((e) => e.cle), ...libellesReecrits]);
    for (const e of local.values()) {
      if (!e.anciensNoms.length || enCours.has(e.cle)) continue;
      const propre = { ...e, anciensNoms: [] };
      const i = plan.aEcrire.findIndex((x) => x.cle === e.cle);
      if (i >= 0) plan.aEcrire[i] = propre;
      else plan.aEcrire.push(propre);
    }
  }
}
