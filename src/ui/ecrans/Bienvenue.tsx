import { useEffect, useState } from 'react';
import { lireMontant } from '../../domaine/argent';
import { COMPTES_PROPOSES } from '../../domaine/defauts';
import { libelleInstant } from '../../domaine/dates';
import type { FichierDrive } from '../../google/classeur';
import { ErreurSchema } from '../../google/schema';
import { choisirFichier, selecteurDisponible } from '../../google/selecteur';
import { preparerConnexion } from '../../google/session';
import { nouvelId } from '../../stockage/base';
import { mutation } from '../../stockage/depot';
import { Champ, ChampMontant, DetailsTechniques, diagnosticDe, useAction } from '../composants';
import { app, useApp } from '../contexte';
import { listerProfils } from '../profils';

export function Bienvenue() {
  const { profil, session, local } = useApp();
  const [commence, setCommence] = useState(false);
  // Tableur choisi mais comptes pas encore créés, y compris après une interruption.
  if (profil && local) return local.derniereSync ? <ChoixComptes /> : <Reprise />;
  if (session) return <ChoixTableur />;
  return <Presentation commence={commence} commencer={() => setCommence(true)} />;
}

const Etape = ({ n }: { n: number }) => <p className="etape">Étape {n} sur 3</p>;

function Presentation({ commence, commencer }: { commence: boolean; commencer: () => void }) {
  const { enLigne, erreurSync } = useApp();
  const { occupe, lancer, erreur, diagnostic } = useAction();
  const connus = listerProfils().filter((p) => p.genre === 'google');
  useEffect(() => { if (enLigne && app.google.configuree) preparerConnexion().catch(() => undefined); }, [enLigne]);
  const configuree = app.google.configuree;

  if (!commence) {
    return (
      <main className="centre">
        <img src="./icones/icone-192.png" width="72" height="72" alt="" />
        <h1>Tsinjo</h1>
        <p><strong>Mes finances, aujourd’hui et demain.</strong></p>
        <p>Notez vos dépenses et revenus en ariary, préparez les prochains et mettez de l'argent de côté, même sans Internet.</p>
        <ul className="points">
          <li><strong>Vos données restent chez vous.</strong> Elles sont enregistrées sur cet appareil et dans un tableur privé de votre Google Drive.</li>
          <li><strong>Accès minimal.</strong> L'application ne voit que les fichiers qu'elle crée ou que vous lui ouvrez.</li>
          <li><strong>Reconnexion de temps en temps.</strong> Google demande de se reconnecter pour synchroniser ; la saisie fonctionne sans cela.</li>
        </ul>
        <button type="button" className="principal large" onClick={commencer}>Commencer</button>
        <button type="button" className="large" disabled={occupe} onClick={() => void lancer(() => app.demarrerDemo())}>Essayer avec des données fictives</button>
        {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      </main>
    );
  }
  return (
    <main className="centre">
      <Etape n={1} />
      <h1>Connecter votre compte Google</h1>
      <p>Une fenêtre Google s'ouvre. Acceptez l'accès aux « fichiers Google Drive que vous utilisez avec cette application ».</p>
      {connus.length > 0 && <p className="aide">Données déjà présentes sur cet appareil : {connus.map((p) => p.email || p.titre).join(', ')}. Elles réapparaîtront après connexion avec le même compte et le même tableur.</p>}
      {!configuree && <p className="bandeau attention"><span>⚠ La connexion Google n'est pas encore configurée sur ce site. Suivez docs/GOOGLE.md. La démonstration fonctionne déjà.</span></p>}
      {!enLigne && <p className="bandeau attention"><span>⚠ La première configuration nécessite Internet.</span></p>}
      {erreurSync && !erreur && <p className="bandeau attention" role="status"><span>⚠ {erreurSync.titre}</span></p>}
      <button type="button" className="principal large" disabled={occupe || !enLigne || !configuree} onClick={() => void lancer(() => app.connecter())}>{occupe ? 'Connexion…' : 'Se connecter avec Google'}</button>
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      <DetailsTechniques diagnostic={diagnostic} />
    </main>
  );
}

function ChoixTableur() {
  const { session } = useApp();
  const [fichiers, setFichiers] = useState<FichierDrive[] | null>(null);
  const [raisons, setRaisons] = useState<string[]>([]);
  const { occupe, lancer, erreur, diagnostic } = useAction();
  const [echecListe, setEchecListe] = useState<Error | null>(null);
  const lister = () => app.listerTableurs().then((f) => { setFichiers(f); setEchecListe(null); }, (e: Error) => { setFichiers([]); setEchecListe(e); });
  useEffect(() => void lister(), []);
  const reprise = app.creationInterrompue() !== null;
  const ouvrir = (id: string) => lancer(async () => {
    setRaisons([]);
    try {
      await app.ouvrirTableur(id);
    } catch (e) {
      if (!(e instanceof ErreurSchema)) throw e;
      setRaisons(e.raisons);
    }
  });
  return (
    <main className="centre">
      <Etape n={2} />
      <h1>Choisir le tableur</h1>
      <p>Connecté avec <strong>{session?.email || 'votre compte Google'}</strong>. <button type="button" className="lien" onClick={() => app.deconnecter()}>Changer</button></p>
      {raisons.length > 0 && (
        <div className="bandeau erreur" role="alert"><div><strong>Ce tableur n'est pas compatible. Il n'a pas été modifié.</strong>
          <ul>{raisons.slice(0, 6).map((r) => <li key={r}>{r}</li>)}</ul>Vous pouvez en créer un nouveau, séparé.</div></div>
      )}
      {reprise && !occupe && !erreur && <p className="bandeau info"><span>Une création de tableur a été interrompue. La reprendre n'en crée pas un second.</span></p>}
      <button type="button" className="principal large" disabled={occupe} onClick={() => void lancer(() => app.creerTableur().catch((e: unknown) => { void lister(); throw e; }))}>{occupe ? 'Préparation…' : reprise ? 'Reprendre la création du tableur' : 'Créer un nouveau tableur privé'}</button>
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      <DetailsTechniques diagnostic={diagnostic} />
      <h2>Ou reprendre un tableur existant</h2>
      {echecListe && <><p className="erreur-champ" role="alert">⚠ {echecListe.message}</p><DetailsTechniques diagnostic={diagnosticDe(echecListe)} /></>}
      {fichiers === null ? <p role="status">Recherche…</p> : fichiers.length === 0
        ? <p className="aide">Aucun tableur déjà utilisé avec cette application.</p>
        : <ul className="liste">{fichiers.map((f) => (
          <li key={f.id}><button type="button" className="ligne-bouton" disabled={occupe} onClick={() => void ouvrir(f.id)}><strong>{f.name}</strong><small>Modifié le {libelleInstant(f.modifiedTime)}</small></button></li>))}</ul>}
      {selecteurDisponible && <button type="button" className="large" disabled={occupe} onClick={() => void lancer(async () => {
        const id = await choisirFichier(app.google.jeton() ?? '');
        if (id) void ouvrir(id);
      })}>Parcourir mon Google Drive</button>}
    </main>
  );
}

function Reprise() {
  const { session, syncEnCours, erreurSync } = useApp();
  const { occupe, lancer, erreur } = useAction();
  return (
    <main className="centre">
      <h1>{syncEnCours || occupe ? 'Préparation du tableur…' : 'Terminer la configuration'}</h1>
      <p role="status">{erreurSync?.titre ?? 'Lecture de votre tableur.'}</p>
      <DetailsTechniques diagnostic={erreurSync?.diagnostic} />
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      {!syncEnCours && <button type="button" className="principal large" disabled={occupe} onClick={() => void lancer(async () => {
        if (!session) await app.connecter();
        await app.preparer();
      })}>Reprendre</button>}
      <button type="button" className="lien" onClick={() => app.deconnecter()}>Revenir au début</button>
    </main>
  );
}

function ChoixComptes() {
  const { aujourdhui: jour } = useApp();
  const [choix, setChoix] = useState<Record<string, { nom: string; solde: string }>>({ especes: { nom: 'Espèces', solde: '' } });
  const [date, setDate] = useState(jour);
  const [essaye, setEssaye] = useState(false);
  const { occupe, lancer, erreur } = useAction();
  const actifs = COMPTES_PROPOSES.filter((c) => choix[c.type]);
  const solde = (t: string) => (choix[t]!.solde.trim() === '' ? 0 : lireMontant(choix[t]!.solde));
  const valide = actifs.length > 0 && date && date <= jour && actifs.every((c) => solde(c.type) !== null && choix[c.type]!.nom.trim())
    && new Set(actifs.map((c) => choix[c.type]!.nom.trim().toLowerCase())).size === actifs.length;
  const valider = () => {
    setEssaye(true);
    if (!valide) return;
    void lancer(async () => {
      await app.enregistrer(actifs.map((c) => mutation('comptes', nouvelId('cpt-'), {
        nom: choix[c.type]!.nom.trim().slice(0, 60), type: c.type, soldeInitial: solde(c.type)!, dateSoldeInitial: date, archive: false, creeLe: '', modifieLe: '',
      })));
      app.terminerConfiguration();
    });
  };
  return (
    <main className="centre">
      <Etape n={3} />
      <h1>Vos comptes</h1>
      <p>Cochez ceux que vous utilisez et indiquez l'argent qui s'y trouve maintenant. Vous pourrez en ajouter plus tard.</p>
      <form className="pile" onSubmit={(e) => { e.preventDefault(); valider(); }}>
        {COMPTES_PROPOSES.map((c) => (
          <div key={c.type} className="carte">
            <label className="case"><input type="checkbox" checked={!!choix[c.type]} onChange={(e) => {
              const { [c.type]: _, ...reste } = choix;
              setChoix(e.target.checked ? { ...choix, [c.type]: { nom: c.nom, solde: '' } } : reste);
            }} /><strong>{c.nom}</strong></label>
            {choix[c.type] && <ChampMontant titre={`Solde actuel — ${c.nom}`} valeur={choix[c.type]!.solde} surChange={(v) => setChoix({ ...choix, [c.type]: { ...choix[c.type]!, solde: v } })}
              erreur={essaye && solde(c.type) === null ? 'Nombre entier attendu.' : undefined} />}
          </div>
        ))}
        <Champ titre="Date de ces soldes" erreur={essaye && (!date || date > jour) ? 'Choisissez une date passée ou aujourd\'hui.' : undefined}
          aide="N'enregistrez ensuite que les opérations faites après ce relevé : les précédentes sont déjà dans le solde.">
          {(p) => <input {...p} type="date" max={jour} value={date} onChange={(e) => setDate(e.target.value)} />}
        </Champ>
        {essaye && !valide && <p className="erreur-champ" role="alert">⚠ Vérifiez vos comptes : au moins un, avec un solde entier.</p>}
        {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
        <button className="principal large" disabled={occupe}>Commencer la saisie</button>
      </form>
    </main>
  );
}
