import { useState } from 'react';
import { estMontantSigne, formaterAr, grouper, lireMontant } from '../../domaine/argent';
import { normaliser, soldes, trierOperations } from '../../domaine/calculs';
import { previsionsVersCsv, recurrencesVersCsv, versCsv } from '../../domaine/csv';
import { decalerMois, dernierJour, estDateValide, libelleDateCourte, moisDe } from '../../domaine/dates';
import { suivreToutes } from '../../domaine/previsions';
import { LIBELLES_TYPE_COMPTE, TYPES_COMPTE, type AvecId, type Categorie, type Compte, type TypeCategorie, type TypeCompte } from '../../domaine/types';
import { urlClasseur } from '../../google/classeur';
import { NOM_MAX, nettoyerTexte } from '../../google/codec';
import { nouvelId } from '../../stockage/base';
import { mutation } from '../../stockage/depot';
import { Case, Champ, ChampMontant, Confirmation, DetailsTechniques, Modale, Puces, useAction } from '../composants';
import { app, categoriesChoix, comptesChoix, lien, telecharger, useDonnees } from '../contexte';

export function Reglages() {
  const { d, aujourdhui: jour, profil } = useDonnees();
  const [compte, setCompte] = useState<AvecId<Compte> | 'nouveau' | null>(null);
  const [categorie, setCategorie] = useState<AvecId<Categorie> | TypeCategorie | null>(null);
  const solde = new Map(soldes(d, jour).parCompte.map((x) => [x.compte.id, x.solde]));
  const archives = { comptes: d.comptes.filter((c) => c.archive), categories: d.categories.filter((c) => c.archive) };
  const horizon = dernierJour(decalerMois(moisDe(jour), 12));
  return (
    <main>
      <h1>Réglages</h1>
      <div className="colonnes">
        <section><h2>Comptes</h2>
          <ul className="liste">{comptesChoix(d).map((c) => <li key={c.id}><button type="button" className="ligne-bouton entre" onClick={() => setCompte(c)}><span><strong>{c.nom}</strong><small>{LIBELLES_TYPE_COMPTE[c.type]} · initial {formaterAr(c.soldeInitial)} au {libelleDateCourte(c.dateSoldeInitial)}</small></span><span className="valeur">{formaterAr(solde.get(c.id) ?? 0)}</span></button></li>)}</ul>
          <button type="button" onClick={() => setCompte('nouveau')}>+ Ajouter un compte</button>
          {archives.comptes.length > 0 && <details><summary>Comptes archivés ({archives.comptes.length})</summary><ul className="liste">{archives.comptes.map((c) => <li key={c.id}><button type="button" className="ligne-bouton" onClick={() => setCompte(c)}>{c.nom}</button></li>)}</ul></details>}
        </section>
        <section><h2>Catégories</h2>
          {(['depense', 'revenu'] as const).map((t) => <div key={t}><h3>{t === 'depense' ? 'Dépenses' : 'Revenus'}</h3>
            <div className="puces">{categoriesChoix(d, t).map((c) => <button type="button" key={c.id} onClick={() => setCategorie(c)}>{c.nom}</button>)}<button type="button" onClick={() => setCategorie(t)}>+ Ajouter</button></div></div>)}
          {archives.categories.length > 0 && <details><summary>Catégories archivées ({archives.categories.length})</summary><div className="puces">{archives.categories.map((c) => <button type="button" key={c.id} onClick={() => setCategorie(c)}>{c.nom}</button>)}</div></details>}
          <p><a href={lien('recurrences')}>Abonnements, charges fixes et salaire</a></p>
        </section>
        <section><h2>Exporter en CSV</h2><p className="aide">Fichiers lisibles par Excel. Pour exporter une sélection, utilisez les filtres de l'historique.</p>
          <div className="pile">
            <button type="button" onClick={() => telecharger(`operations-completes-${jour}.csv`, versCsv(trierOperations(d.operations), d))}>Toutes les opérations</button>
            <button type="button" onClick={() => telecharger(`previsions-${jour}.csv`, previsionsVersCsv(suivreToutes(d, horizon), d))}>Prévisions et provisions (12 mois)</button>
            <button type="button" onClick={() => telecharger(`recurrences-${jour}.csv`, recurrencesVersCsv(d))}>Modèles récurrents</button></div>
        </section>
        {profil.genre === 'google' && <SectionGoogle />}
      </div>
      {compte && <EditeurCompte compte={compte === 'nouveau' ? null : compte} fermer={() => setCompte(null)} />}
      {categorie && <EditeurCategorie categorie={typeof categorie === 'string' ? null : categorie} type={typeof categorie === 'string' ? categorie : categorie.type} fermer={() => setCategorie(null)} />}
    </main>
  );
}

function SectionGoogle() {
  const { profil, session, local, enLigne } = useDonnees();
  const [dialogue, setDialogue] = useState<'deconnecter' | 'revoquer' | 'effacer' | null>(null);
  const [message, setMessage] = useState('');
  const { occupe, lancer, erreur, diagnostic } = useAction();
  const n = local.file.size;
  const attente = n > 0 && <p className="erreur-champ">⚠ {n} changement{n > 1 ? 's' : ''} pas encore dans Google Sheets.</p>;
  return (
    <section><h2>Google et sauvegarde</h2>
      <p>Compte : <strong>{profil.email || '—'}</strong><br />Tableur : <a href={urlClasseur(profil.classeurId)} target="_blank" rel="noreferrer">{profil.titre}</a></p>
      <p className="aide">Synchroniser n'est pas sauvegarder : une suppression est synchronisée elle aussi. Créez une copie de temps en temps.</p>
      <div className="pile">
        <button type="button" disabled={occupe || !session || !enLigne} onClick={() => void lancer(async () => setMessage(`✓ Copie créée dans votre Drive : ${await app.sauvegarder()}`))}>Créer une copie de sauvegarde</button>
        {!session && <p className="aide">Reconnectez-vous à Google pour créer une copie.</p>}
        {message && <p role="status">{message}</p>}
        <button type="button" onClick={() => setDialogue('deconnecter')}>Se déconnecter ou changer de compte</button>
        {session && <button type="button" onClick={() => setDialogue('revoquer')}>Retirer l'accès Google</button>}
        <button type="button" className="danger" onClick={() => setDialogue('effacer')}>Effacer les données de cet appareil</button>
      </div>
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      <DetailsTechniques diagnostic={diagnostic} />
      {dialogue === 'deconnecter' && <Confirmation titre="Se déconnecter ?" action="Se déconnecter" danger={false} fermer={() => setDialogue(null)} confirmer={() => app.deconnecter()}
        texte={<>{attente}<p>Vos données restent sur cet appareil et réapparaîtront à la reconnexion avec le même compte. Il faudra Internet pour revenir. Pour ne rien laisser sur un appareil partagé, choisissez plutôt « Effacer les données de cet appareil ».</p></>} />}
      {dialogue === 'revoquer' && <Confirmation titre="Retirer l'accès Google ?" action="Retirer l'accès" fermer={() => setDialogue(null)} confirmer={() => app.revoquer()}
        texte={<>{attente}<p>L'application ne pourra plus lire votre tableur tant que vous ne l'autoriserez pas de nouveau. Le tableur et les données de cet appareil sont conservés.</p></>} />}
      {dialogue === 'effacer' && <Confirmation titre="Effacer les données de cet appareil ?" action="Effacer" fermer={() => setDialogue(null)} confirmer={() => app.effacerDonneesLocales()}
        texte={<>{attente}<p>{n > 0 ? 'Ces changements seront définitivement perdus. ' : ''}Votre tableur Google n'est pas modifié.</p></>} />}
    </section>
  );
}

function EditeurCompte({ compte, fermer }: { compte: AvecId<Compte> | null; fermer: () => void }) {
  const { d, aujourdhui: jour } = useDonnees();
  const [id] = useState(() => compte?.id ?? nouvelId('cpt-'));
  const [nom, setNom] = useState(compte?.nom ?? '');
  const [type, setType] = useState<TypeCompte>(compte?.type ?? 'especes');
  const [solde, setSolde] = useState(compte ? (compte.soldeInitial < 0 ? `-${grouper(-compte.soldeInitial)}` : grouper(compte.soldeInitial)) : '');
  const [date, setDate] = useState(compte?.dateSoldeInitial ?? jour);
  const [archive, setArchive] = useState(compte?.archive ?? false);
  const { occupe, lancer, erreur, setErreur } = useAction();
  const n = solde.trim() === '' ? 0 : lireMontant(solde);
  const valider = () => {
    const net = nettoyerTexte(nom, NOM_MAX);
    if (!net) return setErreur('Donnez un nom au compte.');
    if (d.comptes.some((c) => c.id !== id && normaliser(c.nom) === normaliser(net))) return setErreur('Un compte porte déjà ce nom.');
    if (!estMontantSigne(n)) return setErreur('Le solde initial doit être un nombre entier.');
    if (!estDateValide(date) || date > jour) return setErreur('La date du solde initial ne peut pas être future.');
    void lancer(async () => { await app.enregistrer([mutation('comptes', id, { nom: net, type, soldeInitial: n, dateSoldeInitial: date, archive, creeLe: '', modifieLe: '' })]); fermer(); });
  };
  return (
    <Modale titre={compte ? 'Modifier le compte' : 'Nouveau compte'} fermer={fermer}>
      <form className="pile" noValidate onSubmit={(e) => { e.preventDefault(); valider(); }}>
        <Champ titre="Nom">{(p) => <input {...p} type="text" maxLength={NOM_MAX} value={nom} onChange={(e) => setNom(e.target.value)} />}</Champ>
        <Puces titre="Type" options={TYPES_COMPTE.map((t) => ({ id: t, nom: LIBELLES_TYPE_COMPTE[t] }))} valeur={type} surChange={(t) => setType(t as TypeCompte)} />
        <ChampMontant titre="Solde initial" valeur={solde} surChange={setSolde} aide="N'est pas compté comme un revenu. Négatif possible (découvert)." />
        <Champ titre="Date du solde initial" aide="Les opérations antérieures à cette date sont considérées comme déjà incluses et ne changent pas le solde.">{(p) => <input {...p} type="date" max={jour} value={date} onChange={(e) => setDate(e.target.value)} />}</Champ>
        {compte && <Case titre="Archiver ce compte" coche={archive} surChange={setArchive} aide="Il n'est plus proposé à la saisie. Son historique et son solde restent comptés." />}
        {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
        <div className="actions"><button type="button" onClick={fermer}>Annuler</button><button className="principal" disabled={occupe}>Enregistrer</button></div>
      </form>
    </Modale>
  );
}

function EditeurCategorie({ categorie, type, fermer }: { categorie: AvecId<Categorie> | null; type: TypeCategorie; fermer: () => void }) {
  const { d } = useDonnees();
  const [id] = useState(() => categorie?.id ?? nouvelId('cat-'));
  const [nom, setNom] = useState(categorie?.nom ?? '');
  const [archive, setArchive] = useState(categorie?.archive ?? false);
  const { occupe, lancer, erreur, setErreur } = useAction();
  const valider = () => {
    const net = nettoyerTexte(nom, NOM_MAX);
    if (!net) return setErreur('Donnez un nom à la catégorie.');
    if (d.categories.some((c) => c.id !== id && c.type === type && normaliser(c.nom) === normaliser(net))) return setErreur('Une catégorie porte déjà ce nom.');
    void lancer(async () => { await app.enregistrer([mutation('categories', id, { nom: net, type, archive, creeLe: '', modifieLe: '' })]); fermer(); });
  };
  return (
    <Modale titre={categorie ? 'Modifier la catégorie' : `Nouvelle catégorie de ${type === 'depense' ? 'dépense' : 'revenu'}`} fermer={fermer}>
      <form className="pile" noValidate onSubmit={(e) => { e.preventDefault(); valider(); }}>
        <Champ titre="Nom">{(p) => <input {...p} type="text" maxLength={NOM_MAX} value={nom} onChange={(e) => setNom(e.target.value)} />}</Champ>
        {categorie && <Case titre="Archiver cette catégorie" coche={archive} surChange={setArchive} aide="Elle n'est plus proposée, mais reste visible dans l'historique." />}
        {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
        <div className="actions"><button type="button" onClick={fermer}>Annuler</button><button className="principal" disabled={occupe}>Enregistrer</button></div>
      </form>
    </Modale>
  );
}
