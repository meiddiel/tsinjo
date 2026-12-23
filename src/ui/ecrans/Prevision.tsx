import { useState } from 'react';
import { estMontantPositif, formaterAr, formaterArSigne, grouper, lireMontant } from '../../domaine/argent';
import { estDateValide, libelleDate, libelleDateCourte, moisDe } from '../../domaine/dates';
import { modifierSuivantes, mutationPrevision, mutationsPaiement, occurrence, previsionsJusqua, prochainIdPaiement, suivre } from '../../domaine/previsions';
import type { Article, AvecId, Donnees, Prevision } from '../../domaine/types';
import { LIBELLE_MAX, nettoyerArticles, nettoyerTexte, NOTE_MAX } from '../../google/codec';
import { nouvelId } from '../../stockage/base';
import type { Mutation } from '../../stockage/depot';
import { Case, Champ, ChampMontant, Confirmation, Entete, Puces, useAction, Vide } from '../composants';
import { aller, app, categoriesChoix, comptesChoix, dernierCompte, lien, nomDe, retour, useDonnees } from '../contexte';
import { ListeOperations } from './listes';

/** Retrouve aussi une occurrence récurrente pas encore enregistrée (« occ-<modèle>-AAAA-MM »). */
function trouver(d: Donnees, id: string): AvecId<Prevision> | undefined {
  const connue = d.previsions.find((p) => p.id === id);
  if (connue) return connue;
  const mois = /-(\d{4}-\d{2})$/.exec(id)?.[1];
  const r = d.recurrences.find((x) => id === `occ-${x.id}-${mois}`);
  return r && mois ? previsionsJusqua({ ...d, recurrences: [r] }, occurrence(r, mois).date).find((p) => p.id === id) : undefined;
}
const Introuvable = () => <main><Entete titre="Prévision" /><Vide titre="Cette prévision n'existe plus." /></main>;

export function DetailPrevision({ id }: { id: string }) {
  const { d, aujourdhui: jour } = useDonnees();
  const [dialogue, setDialogue] = useState<'annulee' | 'ignoree' | 'soldee' | null>(null);
  const { occupe, lancer, erreur } = useAction();
  const p = trouver(d, id);
  if (!p) return <Introuvable />;
  const s = suivre(p, d.operations);
  const depense = p.type === 'depense';
  const statut = (x: Prevision['statut']) => app.enregistrer([mutationPrevision({ ...p, statut: x })]);
  const articles = p.articles.reduce((t, a) => t + (a.montant ?? 0), 0);
  return (
    <main>
      <Entete titre={p.libelle} />
      <p className="chiffre-cle"><span>{depense ? 'Dépense prévue' : 'Revenu attendu'} · {libelleDate(p.date)}{s.etat === 'ouverte' && p.date < jour && ' · ⚠ échéance dépassée'}</span><strong>{formaterAr(p.montant)}</strong></p>
      <dl className="paires">
        <div><dt>État</dt><dd>{{ brouillon: 'Brouillon, hors planning', ouverte: s.paye ? 'Partiellement réglée' : 'Planifiée', soldee: '✓ Soldée', annulee: 'Annulée', ignoree: 'Ignorée' }[s.etat]}</dd></div>
        <div><dt>Montant prévu</dt><dd>{formaterAr(p.montant)}</dd></div>
        <div><dt>Total {depense ? 'payé' : 'reçu'}</dt><dd>{formaterAr(s.paye)}</dd></div>
        {s.ecart !== null ? <div><dt>Écart (réel − prévu)</dt><dd><strong>{formaterArSigne(s.ecart)}</strong></dd></div> : <div><dt>Reste prévu</dt><dd><strong>{formaterAr(s.reste)}</strong></dd></div>}
        {p.provision > 0 && <div><dt>Provision active</dt><dd>{formaterAr(s.provisionActive)} <small>(réservé au départ : {formaterAr(p.provision)})</small></dd></div>}
        <div><dt>Catégorie</dt><dd>{nomDe(d, p.categorieId)}</dd></div>
        <div><dt>Compte envisagé</dt><dd>{p.compteId ? nomDe(d, p.compteId) : 'À choisir au paiement'}</dd></div>
        {p.note && <div><dt>Note</dt><dd>{p.note}</dd></div>}
      </dl>
      {p.articles.length > 0 && <section><h2>Liste d'articles <small>indicative : {formaterAr(articles)}</small></h2>
        <ul className="comptes">{p.articles.map((a, i) => <li key={i}><span>{a.nom}</span><span>{a.montant === null ? '—' : formaterAr(a.montant)}</span></li>)}</ul></section>}
      {s.paiements.length > 0 && <section><h2>{depense ? 'Paiements réels' : 'Réceptions réelles'}</h2><ListeOperations operations={s.paiements} /></section>}
      {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
      <div className="pile">
        {s.etat === 'brouillon' && <button type="button" className="principal large" disabled={occupe} onClick={() => void lancer(() => statut('planifiee'))}>Valider la prévision (l'ajouter au planning)</button>}
        {s.etat === 'ouverte' && <a className="bouton principal large" href={lien('prevision', id, 'payer')}>{depense ? 'Confirmer le paiement' : 'Confirmer la réception'}</a>}
        {s.etat === 'ouverte' && s.paye > 0 && <button type="button" className="large" onClick={() => setDialogue('soldee')}>Solder cette prévision</button>}
        {(s.etat === 'ouverte' || s.etat === 'brouillon') && <a className="bouton large" href={lien('prevision', id, 'modifier')}>Modifier ou reporter</a>}
        {s.etat === 'ouverte' && p.recurrenceId && s.paye === 0 && <button type="button" className="large" onClick={() => setDialogue('ignoree')}>Ignorer cette occurrence</button>}
        {(s.etat === 'ouverte' || s.etat === 'brouillon') && !p.recurrenceId && <button type="button" className="large danger" onClick={() => setDialogue('annulee')}>Annuler la prévision</button>}
        {(s.etat === 'annulee' || s.etat === 'ignoree' || (s.etat === 'soldee' && s.paye < p.montant)) && <button type="button" className="large" disabled={occupe} onClick={() => void lancer(() => statut('planifiee'))}>Rouvrir</button>}
        {p.recurrenceId && <a href={lien('recurrence', p.recurrenceId)}>Voir le modèle récurrent</a>}
      </div>
      {dialogue && <Confirmation fermer={() => setDialogue(null)} danger={dialogue !== 'soldee'}
        titre={{ annulee: 'Annuler cette prévision ?', ignoree: 'Ignorer cette occurrence ?', soldee: 'Solder cette prévision ?' }[dialogue]}
        action={{ annulee: 'Annuler la prévision', ignoree: 'Ignorer', soldee: 'Solder' }[dialogue]}
        texte={<p>{dialogue === 'soldee' ? `Le total réel est de ${formaterAr(s.paye)}. Les ${formaterAr(s.reste)} restants ne sont plus attendus` : 'Elle quitte le planning. Les paiements déjà enregistrés sont conservés'}
          {s.provisionActive > 0 && ` et ${formaterAr(s.provisionActive)} de provision sont libérés`}.</p>}
        confirmer={() => statut(dialogue)} />}
    </main>
  );
}

export function FormulairePaiement({ id }: { id: string }) {
  const { d, local, aujourdhui: jour } = useDonnees();
  const p = trouver(d, id);
  const s0 = p && suivre(p, d.operations);
  const [paiementId] = useState(() => prochainIdPaiement(id, (i) => local.enregistrements.has(`operations:${i}`)));
  const [montant, setMontant] = useState(s0 ? grouper(s0.reste) : '');
  const [date, setDate] = useState(jour);
  const [compteId, setCompte] = useState(p ? p.compteId ?? dernierCompte(d, p.type) : '');
  const [note, setNote] = useState(p?.libelle ?? '');
  const [solder, setSolder] = useState(true);
  const [essaye, setEssaye] = useState(false);
  const { occupe, lancer, erreur } = useAction();
  if (!p || !s0) return <Introuvable />;
  const depense = p.type === 'depense';
  if (s0.etat !== 'ouverte' && !occupe) return <main><Entete titre={p.libelle} /><Vide titre="Cette prévision est déjà clôturée."><a href={lien('prevision', id)}>Voir le détail</a></Vide></main>;
  const n = lireMontant(montant);
  const e = {
    montant: estMontantPositif(n) ? undefined : 'Saisissez un montant entier supérieur à 0.',
    date: estDateValide(date) && date <= jour ? undefined : 'Un paiement réel ne peut pas être daté dans le futur.',
    compte: compteId ? undefined : 'Choisissez un compte.',
  };
  const total = s0.paye + (n ?? 0);
  const clot = solder || total >= p.montant;
  const garde = clot ? 0 : Math.min(Math.max(0, p.provision - total), p.montant - total);
  const valider = () => {
    setEssaye(true);
    if (e.montant || e.date || e.compte) return;
    void lancer(async () => {
      await app.enregistrer(mutationsPaiement(p, { id: paiementId, montant: n!, date, compteId, note, solder }));
      retour();
    });
  };
  return (
    <main className="formulaire">
      <Entete titre={depense ? 'Confirmer le paiement' : 'Confirmer la réception'} />
      <p><strong>{p.libelle}</strong> · prévu {formaterAr(p.montant)}{s0.paye > 0 && ` · déjà ${depense ? 'payé' : 'reçu'} ${formaterAr(s0.paye)}`}</p>
      <form noValidate onSubmit={(x) => { x.preventDefault(); valider(); }}>
        <ChampMontant titre="Montant réel" grand focus valeur={montant} surChange={setMontant} erreur={essaye ? e.montant : undefined} />
        <Case titre="C'est le montant final : solder cette prévision" coche={solder} surChange={setSolder} aide="Décochez pour un paiement partiel : le reste demeure prévu." />
        {n !== null && n > 0 && <p className="aide" role="status">{clot
          ? `Écart avec l'estimation : ${formaterArSigne(total - p.montant)}.${s0.provisionActive ? ' La provision sera clôturée.' : ''}`
          : `Restera prévu : ${formaterAr(p.montant - total)}${garde ? `, dont ${formaterAr(garde)} toujours réservés` : ''}.`}</p>}
        <Puces titre={depense ? 'Payé avec' : 'Reçu sur'} options={comptesChoix(d, p.compteId ?? '')} valeur={compteId} surChange={setCompte} erreur={essaye ? e.compte : undefined} />
        <Champ titre="Date réelle" erreur={essaye ? e.date : undefined}>{(q) => <input {...q} type="date" max={jour} value={date} onChange={(x) => setDate(x.target.value)} />}</Champ>
        <Champ titre="Note (facultatif)">{(q) => <input {...q} type="text" maxLength={NOTE_MAX} value={note} onChange={(x) => setNote(x.target.value)} />}</Champ>
        {erreur && <p className="erreur-champ" role="alert">⚠ {erreur}</p>}
        <div className="actions collantes"><button type="button" onClick={retour}>Annuler</button><button className="principal" disabled={occupe}>{occupe ? 'Enregistrement…' : depense ? 'Confirmer le paiement' : 'Confirmer la réception'}</button></div>
      </form>
    </main>
  );
}

interface LigneArticle { cle: number; nom: string; montant: string }

export function FormulairePrevision({ id, modele }: { id?: string; modele?: string }) {
  const { d, aujourdhui: jour } = useDonnees();
  const existante = id ? trouver(d, id) : undefined;
  const courses = modele === 'courses';
  const type = existante?.type ?? (modele === 'revenu' ? 'revenu' : 'depense');
  const [ident] = useState(() => existante?.id ?? nouvelId('prev-'));
  const [libelle, setLibelle] = useState(existante?.libelle ?? (courses ? 'Courses' : ''));
  const [montant, setMontant] = useState(existante ? grouper(existante.montant) : '');
  const [date, setDate] = useState(existante?.date ?? jour);
  const [categorieId, setCategorie] = useState(existante?.categorieId ?? (courses && d.categories.some((c) => c.id === 'cat-alimentation' && !c.archive) ? 'cat-alimentation' : ''));
  const [compteId, setCompte] = useState(existante?.compteId ?? '');
  const [note, setNote] = useState(existante?.note ?? '');
  const [provision, setProvision] = useState(existante?.provision ? grouper(existante.provision) : '');
  const [articles, setArticles] = useState<LigneArticle[]>(() => (existante?.articles ?? []).map((a, i) => ({ cle: i, nom: a.nom, montant: a.montant === null ? '' : grouper(a.montant) })));
  const [portee, setPortee] = useState<'une' | 'suivantes'>('une');
  const [essaye, setEssaye] = useState(false);
  const { occupe, lancer, erreur } = useAction();
  if (id && !existante) return <Introuvable />;

  const depense = type === 'depense';
  const n = lireMontant(montant);
  const prov = !depense || provision.trim() === '' ? 0 : lireMontant(provision);
  const lus = articles.map((a) => ({ nom: a.nom, montant: a.montant.trim() === '' ? null : lireMontant(a.montant), invalide: a.montant.trim() !== '' && (lireMontant(a.montant) ?? -1) < 0 }));
  const totalArticles = lus.reduce((t, a) => t + (a.montant ?? 0), 0);
  const e = {
    libelle: libelle.trim() ? undefined : 'Donnez un libellé.',
    montant: estMontantPositif(n) ? undefined : 'Saisissez un montant entier supérieur à 0.',
    date: estDateValide(date) ? undefined : 'Choisissez une date valide.',
    categorie: categorieId ? undefined : 'Choisissez une catégorie.',
    provision: prov === null || prov < 0 ? 'Nombre entier attendu.' : n !== null && prov > n ? 'La provision ne peut pas dépasser le montant prévu.' : undefined,
    articles: lus.some((a) => a.invalide) ? 'Un montant d\'article est invalide.' : undefined,
  };
  const rec = existante?.recurrenceId ? d.recurrences.find((r) => r.id === existante.recurrenceId) : undefined;
  const recurrente = !!rec && rec.statut !== 'archive' && !!existante?.occurrence;

  const enregistrer = (statut: Prevision['statut']) => {
    setEssaye(true);
    if (Object.values(e).some(Boolean)) return;
    const p: AvecId<Prevision> = {
      id: ident, type, libelle: nettoyerTexte(libelle, LIBELLE_MAX), montant: n!, date, categorieId, compteId: compteId || null, note: nettoyerTexte(note, NOTE_MAX),
      provision: prov!, statut, articles: nettoyerArticles(lus.map((a): Article => ({ nom: a.nom, montant: a.montant }))),
      recurrenceId: existante?.recurrenceId ?? null, occurrence: existante?.occurrence ?? null, creeLe: '', modifieLe: '',
    };
    let m: Mutation[] = [mutationPrevision(p)];
    if (recurrente && portee === 'suivantes') {
      const jourEcheance = date === existante.date ? rec.jour : Number(date.slice(8));
      const nouveau = { ...rec, libelle: p.libelle, montant: p.montant, categorieId, compteId: p.compteId, jour: jourEcheance };
      const autres = modifierSuivantes(d, rec, nouveau, existante.occurrence!).filter((x) => x.id !== p.id);
      m = [...autres, ...m];
    }
    void lancer(async () => {
      await app.enregistrer(m);
      if (id) retour();
      else location.replace(lien('a-venir'));
    });
  };

  return (
    <main className="formulaire">
      <Entete titre={id ? 'Modifier la prévision' : courses ? 'Courses prévues' : depense ? 'Nouvelle dépense prévue' : 'Nouveau revenu attendu'} />
      <p className="aide">Une prévision ne modifie pas vos soldes. Vous confirmerez le montant réel le moment venu.</p>
      <form noValidate onSubmit={(x) => { x.preventDefault(); enregistrer(existante && existante.statut !== 'brouillon' ? existante.statut : 'planifiee'); }}>
        <ChampMontant titre="Montant estimé" grand focus={!id} valeur={montant} surChange={setMontant} erreur={essaye ? e.montant : undefined} />
        <Champ titre="Libellé" erreur={essaye ? e.libelle : undefined}>{(q) => <input {...q} type="text" maxLength={LIBELLE_MAX} value={libelle} onChange={(x) => setLibelle(x.target.value)} />}</Champ>
        <Champ titre="Date prévue ou échéance" erreur={essaye ? e.date : undefined} aide={existante && date !== existante.date ? `Reportée du ${libelleDateCourte(existante.date)}.` : undefined}>{(q) => <input {...q} type="date" value={date} onChange={(x) => setDate(x.target.value)} />}</Champ>
        <Puces titre="Catégorie" options={categoriesChoix(d, type, existante?.categorieId)} valeur={categorieId} surChange={setCategorie} erreur={essaye ? e.categorie : undefined} />
        <Puces titre="Compte envisagé (facultatif)" options={[{ id: '', nom: 'Pas encore choisi' }, ...comptesChoix(d, existante?.compteId ?? '')]} valeur={compteId} surChange={setCompte} />
        {depense && <ChampMontant titre="Provision : argent à réserver (facultatif)" valeur={provision} surChange={setProvision} erreur={essaye ? e.provision : undefined}
          aide={<>L'argent reste sur vos comptes, mais n'est plus compté comme disponible. {estMontantPositif(n) && prov !== n && <button type="button" className="lien" onClick={() => setProvision(grouper(n))}>Réserver tout ({formaterAr(n)})</button>}</>} />}
        {depense && (courses || articles.length > 0) && (
          <fieldset className="champ"><legend>Articles (facultatif, indicatif)</legend>
            {articles.map((a, i) => (
              <div key={a.cle} className="article">
                <input type="text" aria-label={`Article ${i + 1}`} placeholder="Article" maxLength={80} value={a.nom} onChange={(x) => setArticles(articles.map((y) => (y === a ? { ...a, nom: x.target.value } : y)))} />
                <input type="text" inputMode="numeric" aria-label={`Montant estimé de l'article ${i + 1}`} placeholder="Ar" value={a.montant} onChange={(x) => setArticles(articles.map((y) => (y === a ? { ...a, montant: x.target.value } : y)))} />
                <button type="button" aria-label={`Retirer l'article ${i + 1}`} onClick={() => setArticles(articles.filter((y) => y !== a))}>✕</button>
              </div>))}
            <button type="button" onClick={() => setArticles([...articles, { cle: Math.max(-1, ...articles.map((a) => a.cle)) + 1, nom: '', montant: '' }])}>+ Article</button>
            {totalArticles > 0 && totalArticles !== n && <button type="button" className="lien" onClick={() => setMontant(grouper(totalArticles))}>Utiliser le total des articles ({formaterAr(totalArticles)})</button>}
            {essaye && e.articles && <p className="erreur-champ">⚠ {e.articles}</p>}
            <p className="aide">Seul le total réellement payé sera compté comme dépense.</p>
          </fieldset>)}
        <Champ titre="Note (facultatif)">{(q) => <input {...q} type="text" maxLength={NOTE_MAX} value={note} onChange={(x) => setNote(x.target.value)} />}</Champ>
        {recurrente && <Puces titre="Appliquer à" options={[{ id: 'une', nom: 'Cette occurrence' }, { id: 'suivantes', nom: 'Celle-ci et toutes les suivantes' }]} valeur={portee} surChange={(v) => setPortee(v as 'une')}
          aide={portee === 'suivantes' ? `Montant, libellé, catégorie, compte et jour changent à partir de ${moisDe(existante.date)}. Note et provision ne concernent que cette occurrence.` : 'Le modèle et les autres occurrences ne changent pas.'} />}
        {(erreur || (essaye && Object.values(e).some(Boolean))) && <p className="erreur-champ" role="alert">⚠ {erreur || 'Complétez les champs signalés.'}</p>}
        {(!existante || existante.statut === 'brouillon') && <button type="button" className="large" disabled={occupe} onClick={() => enregistrer('brouillon')}>Garder en brouillon, hors planning</button>}
        <div className="actions collantes"><button type="button" onClick={() => (id ? retour() : aller('a-venir'))}>Annuler</button><button className="principal" disabled={occupe}>{existante && existante.statut !== 'brouillon' ? 'Enregistrer' : 'Valider la prévision'}</button></div>
      </form>
    </main>
  );
}
