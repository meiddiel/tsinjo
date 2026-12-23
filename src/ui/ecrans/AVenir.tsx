import { useMemo, useState } from 'react';
import { formaterAr } from '../../domaine/argent';
import { mutationsSuppression } from '../../domaine/actions';
import { decalerMois, dernierJour, libelleDateCourte, libelleMois, moisDe } from '../../domaine/dates';
import { mutationsPaiement, prochainIdPaiement, resteDuMois, situation, soldePrevisionnel, suivreToutes, type Suivi } from '../../domaine/previsions';
import type { AvecId, Operation } from '../../domaine/types';
import { Champ, useAction, Vide } from '../composants';
import { app, lien, nomDe, useDonnees } from '../contexte';
import { LignePrevision } from './listes';

export function AVenir() {
  const { d, local, aujourdhui: jour } = useDonnees();
  const mois = moisDe(jour);
  const [date, setDate] = useState(dernierJour(mois));
  const [type, setType] = useState<'' | 'depense' | 'revenu'>('');
  const [horizon, setHorizon] = useState(1);
  const [fait, setFait] = useState<{ id: string; texte: string } | null>(null);
  const { occupe, lancer, erreur } = useAction();
  const s = useMemo(() => situation(d, jour), [d, jour]);
  const prevu = useMemo(() => resteDuMois(d, mois), [d, mois]);
  const projection = useMemo(() => (date >= jour ? soldePrevisionnel(d, date) : null), [d, date, jour]);
  const fin = dernierJour(decalerMois(mois, horizon));
  const suivis = useMemo(() => suivreToutes(d, fin).filter((x) => !type || x.prevision.type === type), [d, fin, type]);
  const ouvertes = suivis.filter((x) => x.etat === 'ouverte');
  const groupes: [string, Suivi[]][] = [
    ['Échéances dépassées, à confirmer', ouvertes.filter((x) => x.prevision.date < jour)],
    [`À venir en ${libelleMois(mois)}`, ouvertes.filter((x) => x.prevision.date >= jour && moisDe(x.prevision.date) === mois)],
    ['Plus tard', ouvertes.filter((x) => moisDe(x.prevision.date) > mois)],
    ['Brouillons, hors planning', suivis.filter((x) => x.etat === 'brouillon')],
  ];
  const closes = suivis.filter((x) => ['soldee', 'annulee', 'ignoree'].includes(x.etat)).reverse();

  const confirmer = (x: Suivi) => lancer(async () => {
    const p = x.prevision;
    const id = prochainIdPaiement(p.id, (i) => local.enregistrements.has(`operations:${i}`));
    await app.enregistrer(mutationsPaiement(p, { id, montant: x.reste, date: jour, compteId: p.compteId!, note: p.libelle, solder: true }));
    setFait({ id, texte: `${p.libelle} : ${formaterAr(x.reste)} ${p.type === 'depense' ? 'payés avec' : 'reçus sur'} ${nomDe(d, p.compteId)}.` });
  });
  const defaire = () => lancer(async () => {
    const op = d.operations.find((o: AvecId<Operation>) => o.id === fait?.id);
    if (op) await app.enregistrer(mutationsSuppression(op, d));
    setFait(null);
  });

  return (
    <main>
      <h1>À venir</h1>
      <div className="actions en-tete-actions">
        <a className="bouton principal" href={lien('prevision', 'nouvelle', 'depense')}>+ Dépense prévue</a>
        <a className="bouton" href={lien('prevision', 'nouvelle', 'revenu')}>+ Revenu attendu</a>
        <a className="bouton" href={lien('prevision', 'nouvelle', 'courses')}>+ Courses</a>
        <a className="bouton" href={lien('recurrences')}>Charges fixes</a>
      </div>
      {fait && <div className="bandeau info" role="status"><span>✓ {fait.texte}</span><button type="button" disabled={occupe} onClick={() => void defaire()}>Annuler</button></div>}
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      <div className="colonnes">
        <section aria-labelledby="t-sit">
          <h2 id="t-sit">Situation <small>au {libelleDateCourte(jour)}</small></h2>
          <dl className="paires">
            <div><dt>Solde réel</dt><dd>{formaterAr(s.soldeReel)}</dd></div>
            <div><dt>Argent réservé (provisions)</dt><dd>{formaterAr(s.reserve)}</dd></div>
            <div><dt>Disponible non réservé</dt><dd><strong>{formaterAr(s.disponible)}</strong></dd></div>
            <div><dt>Encore attendu en {libelleMois(mois)}</dt><dd>+{formaterAr(prevu.revenus)}</dd></div>
            <div><dt>Encore à payer en {libelleMois(mois)}</dt><dd>−{formaterAr(prevu.depenses)}</dd></div>
          </dl>
          {s.disponible < 0 && <p className="erreur-champ">⚠ Les provisions dépassent l'argent détenu.</p>}
          {s.comptesInsuffisants.map((c) => <p key={c} className="erreur-champ">⚠ {nomDe(d, c)} contient moins que ses provisions.</p>)}
        </section>
        <section aria-labelledby="t-proj">
          <h2 id="t-proj">Solde prévisionnel</h2>
          <Champ titre="À la date du" erreur={date < jour ? 'Choisissez aujourd\'hui ou une date future.' : undefined}>{(p) => <input {...p} type="date" min={jour} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />}</Champ>
          {projection && <>
            <p className="chiffre-cle"><span>Estimation au {libelleDateCourte(date)}</span><strong>{formaterAr(projection.solde)}</strong></p>
            <p className="aide">{formaterAr(projection.base)} + {formaterAr(projection.revenus)} attendus − {formaterAr(projection.depenses)} à payer, échéances dépassées comprises. Les provisions ne sont pas déduites en plus.</p></>}
        </section>
      </div>
      <div className="puces filtre-type" role="group" aria-label="Afficher">
        {([['', 'Tout'], ['depense', 'Dépenses'], ['revenu', 'Revenus']] as const).map(([v, n]) => <button key={v} type="button" aria-pressed={type === v} onClick={() => setType(v)}>{n}</button>)}
      </div>
      {ouvertes.length === 0 && <Vide titre="Rien de prévu"><p>Ajoutez une dépense ou un revenu à venir : vos soldes ne changeront qu'à la confirmation.</p></Vide>}
      {groupes.filter(([, l]) => l.length).map(([titre, liste]) => (
        <section key={titre}><h2>{titre}</h2>
          <ul className="liste">{liste.map((x) => (
            <LignePrevision key={x.prevision.id} s={x} jour={jour}>
              {x.etat === 'ouverte' && <div className="actions-ligne">
                {x.prevision.compteId && moisDe(x.prevision.date) <= mois && <button type="button" disabled={occupe} onClick={() => void confirmer(x)}>✓ {x.prevision.type === 'depense' ? 'Payé' : 'Reçu'} {formaterAr(x.reste)}</button>}
                <a className="bouton" href={lien('prevision', x.prevision.id, 'payer')}>{x.prevision.compteId && moisDe(x.prevision.date) <= mois ? 'Autre montant…' : x.prevision.type === 'depense' ? 'Confirmer le paiement' : 'Confirmer la réception'}</a></div>}
            </LignePrevision>))}</ul></section>
      ))}
      <button type="button" className="large" onClick={() => setHorizon(horizon + 3)}>Voir au-delà du {libelleDateCourte(fin)}</button>
      {closes.length > 0 && <details><summary>Clôturées ({closes.length})</summary><ul className="liste">{closes.slice(0, 100).map((x) => <LignePrevision key={x.prevision.id} s={x} jour={jour} />)}</ul></details>}
    </main>
  );
}
