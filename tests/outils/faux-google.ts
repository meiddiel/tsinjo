/**
 * SIMULATEUR, pas Google : reproduit en mémoire le sous-ensemble des API Sheets v4 et Drive v3 utilisé
 * par l'application, au niveau HTTP. Ne prouve pas la compatibilité avec le vrai service.
 */
type V = string | number | boolean | null;
interface Feuille { sheetId: number; title: string; grille: V[][] }
interface Classeur { id: string; titre: string; feuilles: Feuille[]; appProperties?: Record<string, string>; partage?: 'anyone' | 'user'; corbeille?: boolean }
type Panne = { quand: 'avant' | 'apres'; methode?: 'GET' | 'POST'; url?: RegExp; reponse: () => Response };

const json = (corps: unknown, status = 200, entetes: Record<string, string> = {}) =>
  new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json', ...entetes } });
export const reseauCoupe = (): Response => { throw new TypeError('Failed to fetch'); };
export const erreurHttp = (status: number, corps: unknown = {}, entetes = {}) => () => json(corps, status, entetes);
/** Corps d'erreur au format actuel de Google (Sheets) ou historique (Drive). */
export const erreurGoogle = (code: number, status: string, reason?: string, metadata?: Record<string, string>) =>
  erreurHttp(code, { error: { code, status, message: 'Texte libre de Google', ...(reason ? { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, metadata }] } : {}) } });
export const erreurDrive = (code: number, reason: string) => erreurHttp(code, { error: { code, message: 'Texte libre de Google', errors: [{ domain: 'global', reason }] } });

interface Cellule { userEnteredValue?: { stringValue?: string; numberValue?: number; boolValue?: boolean } }
const valeur = (c: Cellule): V => c.userEnteredValue?.stringValue ?? c.userEnteredValue?.numberValue ?? c.userEnteredValue?.boolValue ?? null;

export class FauxGoogle {
  classeurs = new Map<string, Classeur>();
  pannes: Panne[] = [];
  requetes: { methode: string; url: string; corps: string }[] = [];
  compte = { permissionId: 'compte-test', emailAddress: 'test@example.com' };
  jetonValide = 'jeton-test';
  stockage: { limit?: string; usage: string } = { limit: '100', usage: '10' };
  /** Appelé juste après chaque lecture de valeurs : simule une modification concurrente. */
  apresLecture: (() => void) | null = null;
  #n = 0;

  fetch: typeof fetch = async (entree, init) => {
    const url = new URL(String(entree instanceof Request ? entree.url : entree));
    const methode = (init?.method ?? 'GET') as 'GET' | 'POST';
    const corps = String(init?.body ?? '');
    this.requetes.push({ methode, url: url.href, corps });
    const i = this.pannes.findIndex((p) => (!p.methode || p.methode === methode) && (!p.url || p.url.test(url.href)));
    const panne = i >= 0 ? this.pannes.splice(i, 1)[0] : undefined;
    if (panne?.quand === 'avant') return panne.reponse();
    if (new Headers(init?.headers).get('Authorization') !== `Bearer ${this.jetonValide}`) return json({}, 401);
    const r = this.#traiter(url, methode, corps ? JSON.parse(corps) : null);
    return panne ? panne.reponse() : r;
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  #traiter(url: URL, methode: string, corps: any): Response {
    const p = decodeURIComponent(url.pathname);
    if (p === '/drive/v3/about') return json(url.searchParams.get('fields')?.startsWith('storageQuota') ? { storageQuota: this.stockage } : { user: this.compte });
    if (p === '/drive/v3/files' && methode === 'POST') {
      const id = `classeur-${++this.#n}`;
      this.classeurs.set(id, { id, titre: corps.name, appProperties: corps.appProperties, feuilles: [{ sheetId: 0, title: 'Feuille 1', grille: [] }] });
      return json({ id, shared: false, trashed: false });
    }
    const fichier = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (fichier) {
      const c = this.classeurs.get(fichier[1]!);
      return c ? json({ id: c.id, shared: !!c.partage, trashed: !!c.corbeille, permissions: [{ type: 'user' }, ...(c.partage ? [{ type: c.partage }] : [])] }) : json({ error: { errors: [{ reason: 'notFound' }] } }, 404);
    }
    const recherche = /appProperties has \{ key='([^']+)' and value='([^']+)' \}/.exec(url.searchParams.get('q') ?? '');
    if (p === '/drive/v3/files') return json({ files: [...this.classeurs.values()].filter((c) => !c.corbeille && (!recherche || c.appProperties?.[recherche[1]!] === recherche[2])).map((c) => ({ id: c.id, name: c.titre, shared: !!c.partage, trashed: false, modifiedTime: '2026-01-01T00:00:00Z' })) });
    const copie = /^\/drive\/v3\/files\/([^/]+)\/copy$/.exec(p);
    if (copie) {
      const c = structuredClone(this.classeurs.get(copie[1]!)!);
      c.id = `classeur-${++this.#n}`;
      c.titre = corps.name;
      this.classeurs.set(c.id, c);
      return json({ id: c.id, name: c.titre, modifiedTime: '2026-01-01T00:00:00Z' });
    }
    const m = /^\/v4\/spreadsheets\/([^/:]+)(.*)$/.exec(p);
    const c = m && this.classeurs.get(m[1]!);
    if (!c) return json({ error: { status: 'NOT_FOUND' } }, 404);
    if (m[2] === '') return json({ spreadsheetId: c.id, properties: { title: c.titre }, sheets: c.feuilles.map((f) => ({
      properties: { sheetId: f.sheetId, title: f.title },
      data: [f.grille.length ? { rowData: f.grille.map((l) => ({ values: l.map((v) => (v === null || v === '' ? {} : { userEnteredValue: { stringValue: String(v) } })) })) } : {}],
    })) });
    if (m[2] === '/values:batchGet') {
      // Comme Google : un seul onglet absent fait refuser toute la lecture.
      if (url.searchParams.getAll('ranges').some((r) => !c.feuilles.some((x) => `'${x.title}'` === r))) return json({ error: { status: 'INVALID_ARGUMENT' } }, 400);
      const valueRanges = url.searchParams.getAll('ranges').map((r) => {
        const f = c.feuilles.find((x) => `'${x.title}'` === r)!;
        // Comme Google : cellules vides « "" », fins de ligne et lignes vides finales omises.
        const values = f.grille.map((l) => {
          const x = l.map((v) => v ?? '');
          while (x.length && x.at(-1) === '') x.pop();
          return x;
        });
        while (values.length && !values.at(-1)!.length) values.pop();
        return values.length ? { range: r, values } : { range: r };
      });
      const rep = json({ valueRanges });
      const f = this.apresLecture;
      this.apresLecture = null;
      f?.();
      return rep;
    }
    if (m[2] === ':batchUpdate') {
      for (const r of corps.requests) {
        if (r.updateCells) {
          const { start, rows } = r.updateCells;
          const f = c.feuilles.find((x) => x.sheetId === start.sheetId)!;
          rows.forEach((l: { values: Cellule[] }, i: number) => l.values.forEach((v, j) => {
            const y = start.rowIndex + i;
            while (f.grille.length <= y) f.grille.push([]);
            f.grille[y]![start.columnIndex + j] = valeur(v);
          }));
        } else if (r.appendCells) {
          const f = c.feuilles.find((x) => x.sheetId === r.appendCells.sheetId)!;
          while (f.grille.length && !f.grille.at(-1)!.some((v) => v !== null && v !== '')) f.grille.pop();
          f.grille.push(...r.appendCells.rows.map((l: { values: Cellule[] }) => l.values.map(valeur)));
        } else if (r.addSheet) {
          const { sheetId, title } = r.addSheet.properties;
          if (c.feuilles.some((x) => x.sheetId === sheetId || x.title === title)) return json({ error: { status: 'INVALID_ARGUMENT' } }, 400);
          c.feuilles.push({ sheetId, title, grille: [] });
        } else if (r.deleteSheet) c.feuilles = c.feuilles.filter((x) => x.sheetId !== r.deleteSheet.sheetId);
      }
      return json({ spreadsheetId: c.id, replies: [] });
    }
    return json({}, 404);
  }

  // --- Gestes d'un utilisateur dans Sheets ---
  feuille(titre: string, id = [...this.classeurs.keys()][0]!): Feuille {
    return this.classeurs.get(id)!.feuilles.find((f) => f.title === titre)!;
  }
  lignes(titre: string): Record<string, V>[] {
    const [e, ...l] = this.feuille(titre).grille;
    return l.filter((x) => x.some((v) => v !== null && v !== '')).map((x) => Object.fromEntries(e!.map((t, i) => [String(t), x[i] ?? null])));
  }
  modifier(titre: string, identifiant: string, colonne: string, v: V) {
    const g = this.feuille(titre).grille;
    const l = g.find((x) => x[g[0]!.indexOf('Identifiant')] === identifiant);
    if (!l) throw new Error(`ligne ${identifiant} absente`);
    l[g[0]!.indexOf(colonne)] = v;
  }
  ajouter(titre: string, ligne: Record<string, V>) {
    const g = this.feuille(titre).grille;
    g.push(g[0]!.map((t) => ligne[String(t)] ?? null));
  }
  retirer(titre: string, identifiant: string) {
    const f = this.feuille(titre);
    const i = f.grille[0]!.indexOf('Identifiant');
    f.grille = f.grille.filter((l) => l[i] !== identifiant);
  }
  inverser(titre: string) {
    const f = this.feuille(titre);
    f.grille = [f.grille[0]!, ...f.grille.slice(1).reverse()];
  }
}
