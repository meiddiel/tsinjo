import { useState } from 'react';
import { estMontantPositif, formaterAr, grouper, lireMontant } from '../../domaine/argent';
import { estDateValide, libelleDateCourte } from '../../domaine/dates';
import { arreterRecurrence, echeance, modifierSuivantes, moisSuivant, mutationRecurrence, reprendreRecurrence } from '../../domaine/previsions';
import { LIBELLES_FREQUENCE, type AvecId, type Frequence, type Recurrence, type TypeCategorie } from '../../domaine/types';
import { LIBELLE_MAX, nettoyerTexte } from '../../google/codec';
import { nouvelId } from '../../stockage/base';
import { Champ, ChampMontant, Confirmation, Entete, Etat, Puces, useAction, Vide } from '../composants';
import { app, categoriesChoix, comptesChoix, lien, nomDe, retour, useDonnees } from '../contexte';

export function Recurrences() {
  const { d, aujourdhui: jour } = useDonnees();
  const visibles = d.recurrences.filter((r) => r.statut !== 'archive').sort((a, b) => a.type.localeCompare(b.type) || a.libelle.localeCompare(b.libelle, 'fr'));
  return (
    <main>
      <Entete titre="Abonnements et charges fixes" />
      <p className="aide">Chaque modèle propose une échéance à confirmer. Rien n'est jamais payé ou encaissé automatiquement.</p>
      <div className="actions"><a className="bouton principal" href={lien('recurrence', 'depense')}>+ Charge fixe</a><a className="bouton" href={lien('recurrence', 'revenu')}>+ Revenu régulier</a></div>
      {visibles.length === 0 && <Vide titre="Aucun modèle"><p>Par exemple : loyer, Internet, abonnement, salaire.</p></Vide>}
      <ul className="liste">
        {visibles.map((r) => {
          const prochaine = r.statut === 'actif' ? echeance(moisSuivant(r, jour), r.jour) : null;
          return <li key={r.id}><a href={lien('recurrence', r.id)}>
            <span className="principal-ligne"><strong>{r.libelle}</strong><small>{LIBELLES_FREQUENCE[r.frequence]}, le {r.jour} · {nomDe(d, r.categorieId)}</small>
              {r.statut === 'suspendu' ? <Etat mots="Suspendu" ton="attention" /> : <small>{prochaine && (!r.fin || prochaine <= r.fin) ? `Prochaine échéance : ${libelleDateCourte(prochaine)}` : 'Terminé'}</small>}</span>
            <span className={`valeur ${r.type}`}>{r.type === 'depense' ? '−' : '+'}{formaterAr(r.montant)}</span></a></li>;
        })}
      </ul>
    </main>
  );
}

export function FormulaireRecurrence({ id }: { id: string }) {
  const { d, aujourdhui: jour } = useDonnees();
  const nouvelle = id === 'depense' || id === 'revenu';
  const r = nouvelle ? undefined : d.recurrences.find((x) => x.id === id);
  const type: TypeCategorie = r?.type ?? (id === 'revenu' ? 'revenu' : 'depense');
  const [ident] = useState(() => r?.id ?? nouvelId('rec-'));
  const [libelle, setLibelle] = useState(r?.libelle ?? '');
  const [montant, setMontant] = useState(r ? grouper(r.montant) : '');
  const [categorieId, setCategorie] = useState(r?.categorieId ?? (type === 'revenu' && d.categories.some((c) => c.id === 'cat-salaire' && !c.archive) ? 'cat-salaire' : ''));
  const [compteId, setCompte] = useState(r?.compteId ?? '');
  const [frequence, setFrequence] = useState<Frequence>(r?.frequence ?? 'mensuelle');
  const [jourEch, setJour] = useState(String(r?.jour ?? Number(jour.slice(8))));
  const [debut, setDebut] = useState(r?.debut ?? jour);
  const [fin, setFin] = useState(r?.fin ?? '');
  const [essaye, setEssaye] = useState(false);
  const [archiver, setArchiver] = useState(false);
  const { occupe, lancer, erreur } = useAction();
  if (!nouvelle && !r) return <main><Entete titre="Modèle récurrent" /><Vide titre="Ce modèle n'existe plus." /></main>;
  const n = lireMontant(montant);
  const j = lireMontant(jourEch);
  const pasCommence = !r || r.debut > jour;
  const e = {
    libelle: libelle.trim() ? undefined : 'Donnez un libellé.',
    montant: estMontantPositif(n) ? undefined : 'Saisissez un montant entier supérieur à 0.',
    categorie: categorieId ? undefined : 'Choisissez une catégorie.',
    jour: j !== null && j >= 1 && j <= 31 ? undefined : 'Un jour entre 1 et 31.',
    debut: estDateValide(debut) ? undefined : 'Choisissez une date valide.',
    fin: !fin || (estDateValide(fin) && fin >= debut) ? undefined : 'La fin doit suivre le début.',
  };
  const valider = () => {
    setEssaye(true);
    if (Object.values(e).some(Boolean)) return;
    const x: AvecId<Recurrence> = { id: ident, type, libelle: nettoyerTexte(libelle, LIBELLE_MAX), montant: n!, categorieId, compteId: compteId || null, frequence, jour: j!, debut, fin: fin || null, statut: r?.statut ?? 'actif', creeLe: '', modifieLe: '' };
    void lancer(async () => { await app.enregistrer(!r || pasCommence ? [mutationRecurrence(x)] : modifierSuivantes(d, r, x, moisSuivant(r, jour))); retour(); });
  };
  return (
    <main className="formulaire">
      <Entete titre={r ? 'Modèle récurrent' : type === 'depense' ? 'Nouvelle charge fixe' : 'Nouveau revenu régulier'} />
      {r?.statut === 'suspendu' && <p className="bandeau attention"><span>⚠ Modèle suspendu : aucune nouvelle échéance.</span></p>}
      <form noValidate onSubmit={(x) => { x.preventDefault(); valider(); }}>
        <Champ titre="Libellé" erreur={essaye ? e.libelle : undefined}>{(q) => <input {...q} type="text" maxLength={LIBELLE_MAX} placeholder={type === 'depense' ? 'Loyer, Internet…' : 'Salaire…'} value={libelle} onChange={(x) => setLibelle(x.target.value)} />}</Champ>
        <ChampMontant titre="Montant habituel" valeur={montant} surChange={setMontant} erreur={essaye ? e.montant : undefined} />
        <Puces titre="Catégorie" options={categoriesChoix(d, type, r?.categorieId)} valeur={categorieId} surChange={setCategorie} erreur={essaye ? e.categorie : undefined} />
        <Puces titre="Compte par défaut" options={[{ id: '', nom: 'À choisir à chaque fois' }, ...comptesChoix(d, r?.compteId ?? '')]} valeur={compteId} surChange={setCompte} aide="Avec un compte, la confirmation se fait en une seule action." />
        <div className="grille">
          <Champ titre="Fréquence">{(q) => <select {...q} value={frequence} onChange={(x) => setFrequence(x.target.value as Frequence)}>{Object.entries(LIBELLES_FREQUENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Champ>
          <Champ titre="Jour d'échéance" erreur={essaye ? e.jour : undefined} aide={j !== null && j > 28 ? 'Dernier jour du mois quand ce jour n\'existe pas.' : undefined}>{(q) => <input {...q} type="text" inputMode="numeric" maxLength={2} value={jourEch} onChange={(x) => setJour(x.target.value)} />}</Champ>
          {pasCommence && <Champ titre="Début" erreur={essaye ? e.debut : undefined} aide={debut < jour ? '⚠ Les échéances passées apparaîtront à confirmer.' : undefined}>{(q) => <input {...q} type="date" value={debut} onChange={(x) => setDebut(x.target.value)} />}</Champ>}
          <Champ titre="Fin (facultatif)" erreur={essaye ? e.fin : undefined}>{(q) => <input {...q} type="date" value={fin} onChange={(x) => setFin(x.target.value)} />}</Champ>
        </div>
        {r && <p className="aide">Les changements valent pour les prochaines échéances. Les paiements passés et les occurrences que vous avez modifiées une à une restent tels quels.</p>}
        {(erreur || (essaye && Object.values(e).some(Boolean))) && <p className="erreur-champ" role="alert">⚠ {erreur || 'Complétez les champs signalés.'}</p>}
        {r && <div className="pile">
          {r.statut === 'actif'
            ? <button type="button" className="large" disabled={occupe} onClick={() => void lancer(async () => { await app.enregistrer(arreterRecurrence(d, r, 'suspendu', jour)); retour(); })}>Suspendre les prochaines échéances</button>
            : <button type="button" className="large" disabled={occupe} onClick={() => void lancer(async () => { await app.enregistrer(reprendreRecurrence(r, jour)); retour(); })}>Reprendre</button>}
          <button type="button" className="large danger" onClick={() => setArchiver(true)}>Archiver ce modèle</button></div>}
        <div className="actions collantes"><button type="button" onClick={retour}>Annuler</button><button className="principal" disabled={occupe}>Enregistrer</button></div>
      </form>
      {archiver && r && <Confirmation titre="Archiver ce modèle ?" action="Archiver" fermer={() => setArchiver(false)} texte={<p>Aucune nouvelle échéance ne sera proposée. Les paiements enregistrés sont conservés.</p>}
        confirmer={async () => { await app.enregistrer(arreterRecurrence(d, r, 'archive', jour)); retour(); }} />}
    </main>
  );
}
