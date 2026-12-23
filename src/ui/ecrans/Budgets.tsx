import { useMemo, useState } from 'react';
import { formaterAr, grouper, lireMontant } from '../../domaine/argent';
import { mutationBudget } from '../../domaine/actions';
import { libelleMois, moisDe } from '../../domaine/dates';
import { budgetEnVigueur, budgetsAvecPrevisions } from '../../domaine/previsions';
import { Barre, ChampMontant, Etat, Modale, useAction, Vide } from '../composants';
import { app, categoriesChoix, nomDe, useDonnees } from '../contexte';
import { ChoixMois } from './ChoixMois';

export function Budgets() {
  const { d, aujourdhui: jour } = useDonnees();
  const [mois, setMois] = useState(moisDe(jour));
  const [edite, setEdite] = useState<string | null>(null);
  const suivis = useMemo(() => budgetsAvecPrevisions(d, mois), [d, mois]);
  const avec = new Set(suivis.map((s) => s.categorieId));
  const sans = categoriesChoix(d, 'depense').filter((c) => !avec.has(c.id));
  return (
    <main>
      <h1>Budgets mensuels</h1>
      <ChoixMois mois={mois} surChange={setMois} />
      <p className="aide">Un budget est un repère : il ne change aucun solde. Il s'applique à partir du mois choisi, jusqu'à ce que vous le changiez.</p>
      {suivis.length === 0 && <Vide titre={`Aucun budget en ${libelleMois(mois)}`}><p>Choisissez une catégorie ci-dessous.</p></Vide>}
      <ul className="budgets">
        {suivis.map((s) => {
          const depasse = s.reste < 0;
          const risque = !depasse && s.resteApresPrevisions < 0;
          return (
            <li key={s.categorieId} className="carte">
              <div className="entre"><strong>{nomDe(d, s.categorieId)}</strong>
                {depasse ? <Etat mots="⚠ Dépassé" ton="attention" /> : risque ? <Etat mots="⚠ Dépassement prévu" ton="attention" /> : <Etat mots="✓ Dans le budget" ton="ok" />}</div>
              <Barre part={s.pourcentage} alerte={depasse} />
              <dl className="paires">
                <div><dt>Budget prévu</dt><dd>{formaterAr(s.prevu)}</dd></div>
                <div><dt>Dépenses réalisées ({s.pourcentage} %)</dt><dd>{formaterAr(s.reel)}</dd></div>
                <div><dt>{depasse ? 'Dépassement' : 'Reste'}</dt><dd><strong>{formaterAr(Math.abs(s.reste))}</strong></dd></div>
                {s.encorePrevu > 0 && <><div><dt>Dépenses encore prévues</dt><dd>{formaterAr(s.encorePrevu)}</dd></div>
                  <div><dt>Reste après prévisions</dt><dd>{formaterAr(s.resteApresPrevisions)}</dd></div></>}
              </dl>
              <button type="button" onClick={() => setEdite(s.categorieId)}>Modifier le budget</button>
            </li>
          );
        })}
      </ul>
      {sans.length > 0 && <><h2>Sans budget</h2><div className="puces">{sans.map((c) => <button type="button" key={c.id} onClick={() => setEdite(c.id)}>+ {c.nom}</button>)}</div></>}
      {edite && <EditeurBudget key={edite} categorieId={edite} mois={mois} fermer={() => setEdite(null)} />}
    </main>
  );
}

function EditeurBudget({ categorieId, mois, fermer }: { categorieId: string; mois: string; fermer: () => void }) {
  const { d } = useDonnees();
  const actuel = budgetEnVigueur(d.budgets, categorieId, mois);
  const [v, setV] = useState(actuel ? grouper(actuel) : '');
  const { occupe, lancer, erreur, setErreur } = useAction();
  const enregistrer = (montant: number | null) => {
    if (montant === null || montant < 0) return setErreur('Saisissez un nombre entier.');
    void lancer(async () => { await app.enregistrer([mutationBudget(d, categorieId, mois, montant)]); fermer(); });
  };
  return (
    <Modale titre={`Budget — ${nomDe(d, categorieId)}`} fermer={fermer}>
      <form className="pile" onSubmit={(e) => { e.preventDefault(); enregistrer(lireMontant(v)); }}>
        <ChampMontant titre={`Montant par mois, à partir de ${libelleMois(mois)}`} valeur={v} surChange={setV} focus erreur={erreur} />
        <div className="actions"><button type="button" onClick={fermer}>Annuler</button><button className="principal" disabled={occupe}>Enregistrer</button></div>
        {actuel > 0 && <button type="button" className="lien" disabled={occupe} onClick={() => enregistrer(0)}>Ne plus fixer de budget à partir de {libelleMois(mois)}</button>}
      </form>
    </Modale>
  );
}
