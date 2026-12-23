import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { ParTable, Table } from '../domaine/types';

/** Un enregistrement local et ce que l'on sait de sa version dans Google Sheets. */
export interface Enregistrement<T extends Table = Table> {
  /** « table:id » */
  cle: string;
  table: T;
  id: string;
  /** Version affichée et utilisée dans les calculs. */
  contenu: ParTable[T];
  /** Dernière version confirmée identique dans Sheets ; null si jamais synchronisée. */
  base: ParTable[T] | null;
  /** Dernière version envoyée dont la réponse n'a peut-être pas été reçue. */
  envoye: ParTable[T] | null;
  /** Anciens noms encore susceptibles de figurer dans les libellés de Sheets. */
  anciensNoms: string[];
}

export interface EntreeFile {
  cle: string;
  /** Change à chaque modification locale. */
  jeton: string;
  depuis: string;
  /** Contenu brut de la ligne invalide que l'utilisateur a accepté de remplacer. */
  forcer?: string;
}

export type RaisonConflit = 'double_modification' | 'absente' | 'absente_modifiee' | 'groupe';

export interface Conflit<T extends Table = Table> {
  cle: string;
  groupe: string;
  table: T;
  id: string;
  raison: RaisonConflit;
  local: ParTable[T] | null;
  distant: ParTable[T] | null;
}

export interface Anomalie {
  cle: string;
  table: Table;
  ligne: number;
  id: string | null;
  niveau: 'erreur' | 'avertissement';
  message: string;
  /** Présent si la version de l'application peut remplacer la ligne. */
  brut?: string;
}

interface Schema extends DBSchema {
  enregistrements: { key: string; value: Enregistrement };
  file: { key: string; value: EntreeFile };
  conflits: { key: string; value: Conflit };
  anomalies: { key: string; value: Anomalie };
  meta: { key: string; value: unknown };
}
export type Base = IDBPDatabase<Schema>;
type Montee = IDBPTransaction<Schema, ('enregistrements' | 'file' | 'conflits' | 'anomalies' | 'meta')[], 'versionchange'>;

/**
 * Migrations successives : l'élément d'indice n fait passer de la version n à n+1.
 * Règle : ne jamais modifier une migration publiée ni supprimer « file » ; en ajouter une à la fin.
 */
export const MIGRATIONS: readonly ((db: Base, tx: Montee) => void | Promise<void>)[] = [
  (db) => {
    db.createObjectStore('enregistrements', { keyPath: 'cle' });
    db.createObjectStore('file', { keyPath: 'cle' });
    db.createObjectStore('conflits', { keyPath: 'cle' });
    db.createObjectStore('anomalies', { keyPath: 'cle' });
    db.createObjectStore('meta');
  },
];

export async function ouvrirBase(nom: string, migrations = MIGRATIONS, surFermeture?: () => void): Promise<Base> {
  const db = await openDB<Schema>(nom, migrations.length, {
    async upgrade(base, ancienne, _nouvelle, tx) {
      for (const migrer of migrations.slice(ancienne)) await migrer(base, tx);
    },
    // Un autre onglet attend une version plus récente : on libère la base au lieu de le bloquer.
    blocking() {
      db.close();
      surFermeture?.();
    },
    terminated() {
      surFermeture?.();
    },
  });
  return db;
}

export const cleDe = (table: Table, id: string) => `${table}:${id}`;

export function nouvelId(prefixe = ''): string {
  return prefixe + crypto.randomUUID();
}
