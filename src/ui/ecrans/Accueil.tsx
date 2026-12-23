import { useMemo, useState } from 'react';
import { formaterAr, formaterArSigne } from '../../domaine/argent';
import { bilanMois, soldes, trierOperations } from '../../domaine/calculs';
import { dernierJour, libelleDate, libelleDateCourte, libelleMois, moisDe } from '../../domaine/dates';
import { resteDuMois, situation, suivreToutes } from '../../domaine/previsions';
import { Barre, Vide } from '../composants';
import { comptesChoix, lien, nomDe, useDonnees } from '../contexte';
import { ListeOperations } from './listes';
import { ChoixMois } from './ChoixMois';

export function Accueil() {
  const { d, aujourdhui: jour } = useDonnees();
  const [mois, setMois] = useState(moisDe(jour));
  const s = useMemo(() => situation(d, jour), [d, jour]);
  const parCompte = useMemo(() => new Map(soldes(d, jour).parCompte.map((x) => [x.compte.id, x.solde])), [d, jour]);
  const bilan = useMemo(() => bilanMois(d.operations, mois), [d, mois]);
  const prevu = useMemo(() => resteDuMois(d, mois), [d, mois]);
  const depassees = useMemo(() => suivreToutes(d, jour).filter((x) => x.etat === 'ouverte' && x.prevision.date < jour).length, [d, jour]);
  const recentes = useMemo(() => trierOperations(d.operations).slice(0, 6), [d]);
  // Un compte archivé qui contient encore de l'argent reste compté, donc reste visible.
  const comptes = [...comptesChoix(d), ...d.comptes.filter((c) => c.archive && parCompte.get(c.id))];
  const max = bilan.parCategorie[0]?.montant ?? 0;

  return (
    <main>
      <h1 className="cache">Accueil</h1>
      {depassees > 0 && <a className="bandeau attention" href={lien('a-venir')}><span>⚠ {depassees} échéance{depassees > 1 ? 's' : ''} dépassée{depassees > 1 ? 's' : ''} à confirmer</span><span aria-hidden="true">→</span></a>}
      <div className="colonnes">
        <section aria-labelledby="t-argent">
          <h2 id="t-argent">Argent actuel <small>au {libelleDateCourte(jour)}</small></h2>
          <p className="chiffre-cle"><span>Total détenu</span><strong>{formaterAr(s.soldeReel)}</strong></p>
          {s.reserve > 0 && (
            <dl className="paires"><div><dt>Réservé (provisions)</dt><dd>{formaterAr(s.reserve)}</dd></div>
              <div><dt>Disponible non réservé</dt><dd><strong>{formaterAr(s.disponible)}</strong></dd></div></dl>
          )}
          {s.disponible < 0 && <p className="erreur-champ">⚠ Les provisions dépassent l'argent détenu.</p>}
          <ul className="comptes">
            {comptes.map((c) => (
              <li key={c.id}><span>{c.nom}{c.archive && ' (archivé)'}
                {!!s.parCompte.get(c.id) && <small>dont réservé : {formaterAr(s.parCompte.get(c.id)!)}{s.comptesInsuffisants.includes(c.id) && ' ⚠ insuffisant'}</small>}</span>
                <span className="valeur">{formaterAr(parCompte.get(c.id) ?? 0)}</span></li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="t-mois">
          <h2 id="t-mois">Résultat du mois</h2>
          <ChoixMois mois={mois} surChange={setMois} />
          <p className="aide">Du {libelleDateCourte(`${mois}-01`)} au {libelleDateCourte(dernierJour(mois))}. Transferts et soldes initiaux exclus.</p>
          <dl className="tuiles">
            <div><dt>Revenus</dt><dd>+{formaterAr(bilan.revenus)}</dd></div>
            <div><dt>Dépenses</dt><dd>−{formaterAr(bilan.depenses)}</dd></div>
            <div><dt>Différence</dt><dd>{formaterArSigne(bilan.difference)}</dd></div>
          </dl>
          {(prevu.revenus > 0 || prevu.depenses > 0) && (
            <dl className="paires prevu"><div><dt>Encore attendu (revenus)</dt><dd>+{formaterAr(prevu.revenus)}</dd></div>
              <div><dt>Encore prévu (dépenses)</dt><dd>−{formaterAr(prevu.depenses)}</dd></div></dl>
          )}
        </section>

        <section aria-labelledby="t-cat">
          <h2 id="t-cat">Dépenses par catégorie <small>{libelleMois(mois)}</small></h2>
          {bilan.parCategorie.length === 0 ? <p className="aide">Aucune dépense ce mois-ci.</p> : (
            <ul className="categories">
              {bilan.parCategorie.map((c) => (
                <li key={c.categorieId}><span>{nomDe(d, c.categorieId)}</span><span className="valeur">{formaterAr(c.montant)} <small>{Math.round((c.montant * 100) / bilan.depenses)} %</small></span>
                  <Barre part={(c.montant * 100) / max} /></li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="t-dern">
          <h2 id="t-dern">Dernières opérations</h2>
          {recentes.length === 0
            ? <Vide titre="Aucune opération pour l'instant"><p>Touchez « + Dépense » pour enregistrer la première. {libelleDate(jour)} sera proposé comme date.</p></Vide>
            : <><ListeOperations operations={recentes} /><a href={lien('historique')}>Tout l'historique</a></>}
        </section>
      </div>
    </main>
  );
}
