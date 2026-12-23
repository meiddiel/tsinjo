import { useMemo, useState } from 'react';
import { formaterAr } from '../../domaine/argent';
import { FILTRES_VIDES, filtrer, trierOperations, type Filtres } from '../../domaine/calculs';
import { versCsv } from '../../domaine/csv';
import { Champ, Vide } from '../composants';
import { telecharger, useDonnees } from '../contexte';
import { ListeOperations } from './listes';

const PAGE = 60;
/** Conservés pendant la session : revenir d'un détail ne fait pas perdre la recherche. */
let memoire: Filtres = FILTRES_VIDES;

export function Historique() {
  const { d, aujourdhui: jour } = useDonnees();
  const [f, setF] = useState(memoire);
  const [limite, setLimite] = useState(PAGE);
  const changer = (p: Partial<Filtres>) => { memoire = { ...f, ...p }; setF(memoire); setLimite(PAGE); };
  const resultats = useMemo(() => trierOperations(filtrer(d, f)), [d, f]);
  const actifs = Object.values(f).filter(Boolean).length;
  const total = (t: string) => resultats.reduce((s, o) => s + (o.type === t ? o.montant : 0), 0);
  return (
    <main>
      <h1>Historique</h1>
      <Champ titre="Rechercher dans les notes et libellés">{(p) => <input {...p} type="search" value={f.texte} onChange={(e) => changer({ texte: e.target.value })} />}</Champ>
      <details className="filtres" open={actifs > (f.texte ? 1 : 0) || undefined}>
        <summary>Filtres{actifs > 0 && ` (${actifs} actif${actifs > 1 ? 's' : ''})`}</summary>
        <div className="grille">
          <Champ titre="Du">{(p) => <input {...p} type="date" value={f.du} onChange={(e) => changer({ du: e.target.value })} />}</Champ>
          <Champ titre="Au">{(p) => <input {...p} type="date" value={f.au} onChange={(e) => changer({ au: e.target.value })} />}</Champ>
          <Champ titre="Type">{(p) => <select {...p} value={f.type} onChange={(e) => changer({ type: e.target.value as Filtres['type'] })}><option value="">Tous</option><option value="depense">Dépenses</option><option value="revenu">Revenus</option><option value="transfert">Transferts</option></select>}</Champ>
          <Champ titre="Compte">{(p) => <select {...p} value={f.compteId} onChange={(e) => changer({ compteId: e.target.value })}><option value="">Tous</option>{d.comptes.map((c) => <option key={c.id} value={c.id}>{c.nom}{c.archive ? ' (archivé)' : ''}</option>)}</select>}</Champ>
          <Champ titre="Catégorie">{(p) => <select {...p} value={f.categorieId} onChange={(e) => changer({ categorieId: e.target.value })}><option value="">Toutes</option>{d.categories.map((c) => <option key={c.id} value={c.id}>{c.nom}{c.type === 'revenu' ? ' (revenu)' : ''}{c.archive ? ' (archivée)' : ''}</option>)}</select>}</Champ>
        </div>
        {actifs > 0 && <button type="button" onClick={() => changer(FILTRES_VIDES)}>Effacer les filtres</button>}
      </details>
      <div className="resume"><span>{resultats.length} opération{resultats.length > 1 ? 's' : ''} · Dépenses {formaterAr(total('depense'))} · Revenus {formaterAr(total('revenu'))}</span>
        <button type="button" disabled={!resultats.length} onClick={() => telecharger(`operations-${actifs ? 'filtrees' : 'completes'}-${jour}.csv`, versCsv(resultats, d))}>Exporter en CSV</button></div>
      {resultats.length === 0
        ? <Vide titre={d.operations.length ? 'Aucune opération ne correspond à ces filtres' : 'Aucune opération pour l\'instant'} />
        : <ListeOperations operations={resultats.slice(0, limite)} />}
      {resultats.length > limite && <button type="button" className="large" onClick={() => setLimite(limite + PAGE)}>Afficher plus ({resultats.length - limite} restantes)</button>}
    </main>
  );
}
