import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { grouper, lireMontant } from '../domaine/argent';
import { ErreurGoogle, type Diagnostic } from '../google/api';
import { retour } from './contexte';

export function Champ({ titre, aide, erreur, children }: { titre: string; aide?: ReactNode; erreur?: string | undefined; children: (p: { id: string; 'aria-describedby': string; 'aria-invalid': boolean }) => ReactNode }) {
  const id = useId();
  return (
    <div className="champ">
      <label htmlFor={id}>{titre}</label>
      {children({ id, 'aria-describedby': `${id}-a`, 'aria-invalid': !!erreur })}
      <div id={`${id}-a`}>
        {erreur && <p className="erreur-champ">⚠ {erreur}</p>}
        {aide && <p className="aide">{aide}</p>}
      </div>
    </div>
  );
}

/** Le texte saisi reste la référence : « 12,5 » est signalé, pas transformé en 125. */
export function ChampMontant({ titre, valeur, surChange, erreur, aide, focus, grand }: {
  titre: string; valeur: string; surChange: (v: string) => void; erreur?: string | undefined; aide?: ReactNode; focus?: boolean; grand?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) ref.current?.focus(); }, [focus]);
  return (
    <Champ titre={titre} erreur={erreur} aide={aide}>
      {(p) => (
        <span className={grand ? 'montant grand' : 'montant'}>
          <input {...p} ref={ref} type="text" inputMode="numeric" autoComplete="off" enterKeyHint="done" maxLength={20} value={valeur} placeholder="0"
            onChange={(e) => {
              const n = lireMontant(e.target.value);
              surChange(n === null || e.target.value.trim().startsWith('-') ? e.target.value : grouper(n));
            }} />
          <span aria-hidden="true">Ar</span>
        </span>
      )}
    </Champ>
  );
}

export function Puces({ titre, options, valeur, surChange, erreur, aide }: {
  titre: string; options: { id: string; nom: string }[]; valeur: string; surChange: (id: string) => void; erreur?: string | undefined; aide?: string;
}) {
  const nom = useId();
  return (
    <fieldset className="champ">
      <legend>{titre}</legend>
      <div className="puces">
        {options.map((o) => (
          <label key={o.id} className="puce">
            <input type="radio" name={nom} checked={valeur === o.id} onChange={() => surChange(o.id)} />
            <span>{o.nom}</span>
          </label>
        ))}
      </div>
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      {aide && <p className="aide">{aide}</p>}
    </fieldset>
  );
}

export function Case({ titre, coche, surChange, aide }: { titre: string; coche: boolean; surChange: (v: boolean) => void; aide?: string }) {
  return (
    <label className="case">
      <input type="checkbox" checked={coche} onChange={(e) => surChange(e.target.checked)} />
      <span>{titre}{aide && <small className="aide">{aide}</small>}</span>
    </label>
  );
}

export function Modale({ titre, fermer, children }: { titre: string; fermer: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); fermer(); }}>
      <h2 id={id}>{titre}</h2>
      {children}
    </dialog>
  );
}

export function Confirmation({ titre, texte, action, danger = true, confirmer, fermer }: { titre: string; texte: ReactNode; action: string; danger?: boolean; confirmer: () => unknown; fermer: () => void }) {
  const { occupe, lancer, erreur } = useAction();
  return (
    <Modale titre={titre} fermer={fermer}>
      <div className="aide-forte">{texte}</div>
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      <div className="actions">
        <button type="button" onClick={fermer} disabled={occupe}>Annuler</button>
        <button type="button" className={danger ? 'danger' : 'principal'} disabled={occupe} onClick={() => void lancer(async () => { await confirmer(); fermer(); })}>{action}</button>
      </div>
    </Modale>
  );
}

/** Une seule exécution à la fois : un double appui ne lance pas deux fois l'action. */
export function useAction() {
  const verrou = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState('');
  const [diagnostic, setDiagnostic] = useState<Diagnostic | null>(null);
  const lancer = async (f: () => Promise<unknown>) => {
    if (verrou.current) return;
    verrou.current = true;
    setOccupe(true);
    setErreur('');
    setDiagnostic(null);
    try {
      await f();
    } catch (e) {
      setDiagnostic(diagnosticDe(e));
      setErreur(e instanceof Error && e.message ? e.message : 'Une erreur est survenue.');
    } finally {
      verrou.current = false;
      setOccupe(false);
    }
  };
  return { occupe, lancer, erreur, setErreur, diagnostic };
}

export const diagnosticDe = (e: unknown): Diagnostic | null => (e instanceof ErreurGoogle ? e.diagnostic : null);

/** Repliés par défaut. Ne contient ni jeton, ni adresse, ni donnée financière : peut être copié et partagé. */
export function DetailsTechniques({ diagnostic: d }: { diagnostic: Diagnostic | null | undefined }) {
  const [copie, setCopie] = useState(false);
  if (!d) return null;
  const lignes = [
    ['Opération', d.operation], ['Code HTTP', d.http], ['Statut Google', d.statut], ['Raison', d.raison ?? (d.http ? 'non précisée par Google' : undefined)], ['Service', d.service], ['Constat', d.constat],
  ].filter(([, v]) => v !== undefined);
  return (
    <details className="technique">
      <summary>Détails techniques</summary>
      <dl>{lignes.map(([t, v]) => <div key={t}><dt>{t}</dt><dd>{v}</dd></div>)}</dl>
      <button type="button" onClick={() => void navigator.clipboard?.writeText(lignes.map((l) => l.join(' : ')).join('\n')).then(() => setCopie(true), () => undefined)}>{copie ? '✓ Copié' : 'Copier'}</button>
    </details>
  );
}

export function Entete({ titre, children }: { titre: string; children?: ReactNode }) {
  return (
    <header className="entete">
      <button type="button" className="discret" onClick={retour} aria-label="Retour">←</button>
      <h1>{titre}</h1>
      {children}
    </header>
  );
}

export function Barre({ part, alerte }: { part: number; alerte?: boolean }) {
  return <div className={alerte ? 'barre alerte' : 'barre'} aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, part))}%` }} /></div>;
}

export function Vide({ titre, children }: { titre: string; children?: ReactNode }) {
  return <div className="vide"><p><strong>{titre}</strong></p>{children}</div>;
}

export function Etat({ mots, ton }: { mots: string; ton?: 'attention' | 'ok' | 'neutre' }) {
  return <span className={`etat ${ton ?? 'neutre'}`}>{mots}</span>;
}
