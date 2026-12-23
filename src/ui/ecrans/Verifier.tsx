import { formaterAr } from '../../domaine/argent';
import { libelleDateCourte } from '../../domaine/dates';
import { LIBELLES_FREQUENCE, LIBELLES_STATUT_PREVISION, LIBELLES_STATUT_RECURRENCE, LIBELLES_TYPE_COMPTE, LIBELLES_TYPE_OPERATION, type Budget, type Categorie, type Compte, type Donnees, type Operation, type ParTable, type Prevision, type Recurrence, type Table } from '../../domaine/types';
import { ONGLETS } from '../../google/schema';
import { urlClasseur } from '../../google/classeur';
import type { Conflit, RaisonConflit } from '../../stockage/base';
import { Entete, useAction, Vide } from '../composants';
import { app, nomDe, useDonnees } from '../contexte';

function decrire(table: Table, c: ParTable[Table] | null, d: Donnees): [string, string][] {
  if (!c) return [];
  switch (table) {
    case 'comptes': { const x = c as Compte; return [['Nom', x.nom], ['Type', LIBELLES_TYPE_COMPTE[x.type]], ['Solde initial', formaterAr(x.soldeInitial)], ['Date', libelleDateCourte(x.dateSoldeInitial)], ['Archivé', x.archive ? 'Oui' : 'Non']]; }
    case 'categories': { const x = c as Categorie; return [['Nom', x.nom], ['Type', LIBELLES_TYPE_OPERATION[x.type]], ['Archivée', x.archive ? 'Oui' : 'Non']]; }
    case 'budgets': { const x = c as Budget; return [['Catégorie', nomDe(d, x.categorieId)], ['À partir de', x.mois], ['Budget', formaterAr(x.montant)]]; }
    case 'recurrences': { const x = c as Recurrence; return [['Libellé', x.libelle], ['Montant', formaterAr(x.montant)], ['Catégorie', nomDe(d, x.categorieId)], ['Compte', nomDe(d, x.compteId)], ['Fréquence', LIBELLES_FREQUENCE[x.frequence]], ['Jour', String(x.jour)], ['Début', x.debut], ['Fin', x.fin ?? '—'], ['État', LIBELLES_STATUT_RECURRENCE[x.statut]]]; }
    case 'previsions': { const x = c as Prevision; return [['Libellé', x.libelle], ['Montant', formaterAr(x.montant)], ['Échéance', libelleDateCourte(x.date)], ['Catégorie', nomDe(d, x.categorieId)], ['Compte', nomDe(d, x.compteId)], ['Provision', formaterAr(x.provision)], ['État', LIBELLES_STATUT_PREVISION[x.statut]], ['Articles', String(x.articles.length)], ['Note', x.note || '—']]; }
    default: {
      const x = c as Operation;
      if (x.supprime) return [['État', 'Supprimée']];
      return [['Type', x.lieA ? 'Frais de transfert' : LIBELLES_TYPE_OPERATION[x.type]], ['Date', libelleDateCourte(x.date)], ['Montant', formaterAr(x.montant)], ...(x.categorieId ? [['Catégorie', nomDe(d, x.categorieId)] as [string, string]] : []),
        ['Compte', nomDe(d, x.compteId)], ...(x.compteDestinationId ? [['Vers', nomDe(d, x.compteDestinationId)] as [string, string]] : []), ['Note', x.note || '—']];
    }
  }
}
const RAISONS: Record<RaisonConflit, string> = {
  double_modification: 'Modifié à la fois ici et dans Google Sheets.',
  absente: 'La ligne a disparu de Google Sheets.',
  absente_modifiee: 'Modifié ici, alors que la ligne a disparu de Google Sheets.',
  groupe: 'Lié à un élément en conflit.',
};

/** Un compte ou une catégorie encore utilisé ne peut pas disparaître : ce serait perdre l'historique. */
function utilise(c: Conflit, d: Donnees): boolean {
  if (c.distant) return false;
  if (c.table === 'comptes') return [...d.operations, ...d.previsions, ...d.recurrences].some((o) => o.compteId === c.id || ('compteDestinationId' in o && o.compteDestinationId === c.id));
  if (c.table === 'categories') return [...d.operations, ...d.previsions, ...d.recurrences, ...d.budgets].some((o) => o.categorieId === c.id);
  return false;
}

export function Verifier() {
  const { d, local, profil } = useDonnees();
  const { occupe, lancer, erreur } = useAction();
  const groupes = local.conflits.reduce((g, c) => g.set(c.groupe, [...(g.get(c.groupe) ?? []), c]), new Map<string, Conflit[]>());
  const disparus = [...groupes].filter(([, l]) => l.every((c) => c.raison === 'absente' || c.raison === 'groupe')).map(([g]) => g);
  return (
    <main>
      <Entete titre="À vérifier" />
      {groupes.size === 0 && local.anomalies.length === 0 && <Vide titre="✓ Rien à vérifier" />}
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      {disparus.length > 1 && <div className="bandeau attention"><span>{disparus.length} lignes ont disparu de Google Sheets. En cas de doute, restaurez-les : rien n'est perdu ici.</span>
        <button type="button" disabled={occupe} onClick={() => void lancer(() => app.resoudre(disparus, 'application'))}>Tout restaurer</button></div>}
      {groupes.size > 0 && <section><h2>Choisir la version à garder</h2><p className="aide">Tant que vous n'avez pas choisi, aucune version n'est écrasée et l'application utilise la sienne.</p>
        {[...groupes].map(([g, liste]) => {
          const bloque = liste.some((c) => utilise(c, d));
          return (
            <article key={g} className="carte conflit">
              <p><strong>{ONGLETS[liste[0]!.table]}</strong> — {RAISONS[(liste.find((c) => c.raison !== 'groupe') ?? liste[0]!).raison]}</p>
              {liste.map((c) => {
                const [a, b] = [decrire(c.table, local.enregistrements.get(c.cle)?.contenu ?? c.local, d), decrire(c.table, c.distant, d)];
                return <div key={c.cle} className="versions">
                  {([['Dans l\'application', a, b, 'Inconnue ici'], ['Dans Google Sheets', b, a, 'Ligne absente']] as const).map(([titre, v, autre, vide]) => (
                    <div key={titre}><h3>{titre}</h3>{v.length === 0 ? <p>{vide}</p> : <dl className="paires">{v.map(([k, x]) => {
                      const differe = autre.length > 0 && autre.find(([y]) => y === k)?.[1] !== x;
                      return <div key={k} className={differe ? 'differe' : ''}><dt>{k}{differe && ' (différent)'}</dt><dd>{x}</dd></div>;
                    })}</dl>}</div>))}
                </div>;
              })}
              {bloque && <p className="aide">Cet élément est utilisé par des opérations : il peut être restauré, puis archivé dans Réglages, mais pas supprimé.</p>}
              <div className="actions">
                <button type="button" disabled={occupe || bloque} onClick={() => void lancer(() => app.resoudre([g], 'sheets'))}>{liste.every((c) => !c.distant) ? 'Confirmer la disparition' : 'Garder Google Sheets'}</button>
                <button type="button" className="principal" disabled={occupe} onClick={() => void lancer(() => app.resoudre([g], 'application'))}>{liste.every((c) => !c.distant) ? 'Restaurer dans Sheets' : 'Garder l\'application'}</button>
              </div>
            </article>);
        })}</section>}
      {local.anomalies.length > 0 && <section><h2>Lignes à corriger dans Google Sheets</h2>
        <p className="aide">Les autres lignes sont importées normalement. Corrigez puis synchronisez. {profil.classeurId && <a href={urlClasseur(profil.classeurId)} target="_blank" rel="noreferrer">Ouvrir le tableur</a>}</p>
        {local.anomalies.map((a) => <div key={a.cle} className="carte"><p><strong>{a.niveau === 'erreur' ? '⚠ Ligne ignorée' : 'ℹ À noter'}</strong> — {ONGLETS[a.table]}, ligne {a.ligne}</p><p>{a.message}</p>
          {a.brut !== undefined && <button type="button" disabled={occupe} onClick={() => void lancer(() => app.remplacerLigne(a))}>Remettre la version de l'application</button>}</div>)}</section>}
    </main>
  );
}
