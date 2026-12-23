import { useEffect, useState } from 'react';
import { libelleInstant } from '../domaine/dates';
import { enregistrerServiceWorker } from '../pwa/enregistrement';
import { urlClasseur } from '../google/classeur';
import { app, lien, useApp, useRoute } from './contexte';
import { Accueil } from './ecrans/Accueil';
import { AVenir } from './ecrans/AVenir';
import { Bienvenue } from './ecrans/Bienvenue';
import { Budgets } from './ecrans/Budgets';
import { DetailOperation } from './ecrans/DetailOperation';
import { FormulaireOperation } from './ecrans/FormulaireOperation';
import { DetailPrevision, FormulairePaiement, FormulairePrevision } from './ecrans/Prevision';
import { Recurrences, FormulaireRecurrence } from './ecrans/Recurrences';
import { Historique } from './ecrans/Historique';
import { Reglages } from './ecrans/Reglages';
import { Verifier } from './ecrans/Verifier';
import { DetailsTechniques, diagnosticDe, Vide } from './composants';
import type { Diagnostic } from '../google/api';
import type { TypeOperation } from '../domaine/types';

const ONGLETS = [
  ['', 'Accueil', 'M4 11l8-7 8 7v9h-5v-6H9v6H4z'],
  ['a-venir', 'À venir', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'],
  ['historique', 'Historique', 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01'],
  ['budgets', 'Budgets', 'M12 3a9 9 0 1 0 9 9h-9zM16 3.5A9 9 0 0 1 20.5 8H16z'],
  ['reglages', 'Réglages', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5'],
] as const;

export function App() {
  const etat = useApp();
  const [page = '', a = '', b = ''] = useRoute();
  const [majour, setMajour] = useState<(() => void) | null>(null);
  useEffect(() => enregistrerServiceWorker((activer) => setMajour(() => activer)), []);
  useEffect(() => { scrollTo(0, 0); }, [page, a, b]);

  if (etat.phase === 'chargement') return <main className="centre"><p role="status">Chargement de vos données…</p></main>;
  if (etat.phase === 'panne') {
    return (
      <main className="centre"><h1>Données locales indisponibles</h1>
        <p>Une autre version de l'application est peut-être ouverte dans un autre onglet, ou le navigateur bloque le stockage (navigation privée). Rien n'a été effacé.</p>
        <button type="button" className="principal" onClick={() => location.reload()}>Recharger</button></main>
    );
  }
  if (etat.phase === 'accueil' || !etat.profil?.configure) return <Bienvenue />;

  const cle = `${page}/${a}/${b}`;
  const ecran = (() => {
    switch (page) {
      case '': return <Accueil />;
      case 'a-venir': return <AVenir />;
      case 'historique': return <Historique />;
      case 'budgets': return <Budgets />;
      case 'reglages': return <Reglages />;
      case 'verifier': return <Verifier />;
      case 'nouvelle': return ['depense', 'revenu', 'transfert'].includes(a) ? <FormulaireOperation key={cle} type={a as TypeOperation} /> : null;
      case 'operation': return b === 'modifier' ? <FormulaireOperation key={cle} id={a} /> : <DetailOperation id={a} />;
      case 'prevision':
        if (a === 'nouvelle') return <FormulairePrevision key={cle} modele={b} />;
        if (b === 'modifier') return <FormulairePrevision key={cle} id={a} />;
        if (b === 'payer') return <FormulairePaiement key={cle} id={a} />;
        return <DetailPrevision id={a} />;
      case 'recurrences': return <Recurrences />;
      case 'recurrence': return <FormulaireRecurrence key={cle} id={a} />;
      default: return null;
    }
  })() ?? <main><Vide titre="Page introuvable"><a href="#/">Revenir à l'accueil</a></Vide></main>;

  const onglet = ONGLETS.some(([p]) => p === page);
  return (
    <>
      {onglet && <BarreEtat />}
      {/* Jamais pendant une saisie : le bandeau réapparaît une fois le formulaire quitté. */}
      {onglet && majour && (
        <div className="bandeau info" role="status"><span>Une nouvelle version est disponible. Vos données et changements en attente sont conservés.</span>
          <button type="button" onClick={majour}>Mettre à jour</button></div>
      )}
      {ecran}
      {onglet && (
        <div className="bas">
          {(page === '' || page === 'historique') && (
            <div className="saisie-rapide">
              <a className="bouton" href={lien('nouvelle', 'transfert')}>⇄ Transfert</a>
              <a className="bouton" href={lien('nouvelle', 'revenu')}>+ Revenu</a>
              <a className="bouton principal" href={lien('nouvelle', 'depense')}>+ Dépense</a>
            </div>
          )}
          <nav aria-label="Navigation principale">
            {ONGLETS.map(([p, nom, icone]) => <a key={p} href={`#/${p}`} aria-current={p === page ? 'page' : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icone} /></svg>{nom}</a>)}
          </nav>
        </div>
      )}
    </>
  );
}

function BarreEtat() {
  const { profil, local, enLigne, session, syncEnCours, erreurSync, partage } = useApp();
  const [erreur, setErreur] = useState<{ message: string; diagnostic: Diagnostic | null } | null>(null);
  if (profil?.genre === 'demo') {
    return <div className="bandeau attention"><span><strong>Mode démonstration</strong> — données fictives, jamais synchronisées.</span>
      <button type="button" onClick={() => void app.effacerDonneesLocales()}>Quitter</button></div>;
  }
  const attente = local?.file.size ?? 0;
  const aVerifier = new Set(local?.conflits.map((c) => c.groupe)).size + (local?.anomalies.length ?? 0);
  const connecter = () => {
    setErreur(null);
    app.connecter().catch((e: Error) => setErreur({ message: e.message, diagnostic: diagnosticDe(e) }));
  };
  // La saisie est déjà en sécurité : l'envoi vers Sheets ne doit pas donner l'impression qu'il faut attendre.
  const envoi = attente > 0 && enLigne && !!session && !erreurSync;
  const texte = envoi ? 'Enregistré sur l\'appareil' : syncEnCours ? 'Synchronisation en cours…' : !enLigne ? 'Hors connexion' : !session ? 'Google déconnecté' : erreurSync ? 'Erreur de synchronisation' : 'À jour';
  const message = erreur?.message || (erreurSync && enLigne ? [erreurSync.titre, ...erreurSync.details].join(' ') : '');
  return (
    <>
      <div className="barre-etat">
        <div role="status">
          <strong>{texte}</strong>
          <span>{attente ? `${attente} changement${attente > 1 ? 's' : ''} en attente · ` : ''}{envoi && syncEnCours ? 'Envoi vers Google Sheets…' : local?.derniereSync ? `Dernière synchro : ${libelleInstant(local.derniereSync)}` : 'Jamais synchronisé'}</span>
        </div>
        {enLigne && (session
          ? <button type="button" disabled={syncEnCours} onClick={() => void app.synchroniser()}>Synchroniser</button>
          : <button type="button" onClick={connecter}>Se reconnecter</button>)}
      </div>
      {message && <div className="bandeau erreur" role="alert"><div>⚠ {message}<DetailsTechniques diagnostic={erreur ? erreur.diagnostic : erreurSync?.diagnostic} /></div></div>}
      {partage && profil && <div className="bandeau attention" role="status"><span>⚠ {partage === 'lien' ? 'Votre tableur est visible par toute personne qui a son lien.' : 'Votre tableur est partagé avec d\'autres personnes.'} Dans Google Sheets, touchez Partager, puis limitez l'accès à vous seul.</span>
        <a href={urlClasseur(profil.classeurId)} target="_blank" rel="noreferrer">Ouvrir</a></div>}
      {aVerifier > 0 && <a className="bandeau attention" href={lien('verifier')}><span>⚠ {aVerifier} point{aVerifier > 1 ? 's' : ''} à vérifier dans vos données</span><span aria-hidden="true">→</span></a>}
    </>
  );
}
