import { useEffect, useRef, useState } from 'react';
import { formaterAr, grouper, lireMontant } from '../../domaine/argent';
import { fraisDe, mutationsOperation, validerOperation, type SaisieOperation } from '../../domaine/actions';
import { decalerJours, libelleDateCourte } from '../../domaine/dates';
import { NOTE_MAX } from '../../google/codec';
import type { TypeOperation } from '../../domaine/types';
import { nouvelId } from '../../stockage/base';
import { Champ, ChampMontant, Entete, Puces, useAction, Vide } from '../composants';
import { aller, app, categoriesChoix, comptesChoix, dernierCompte, retour, useDonnees } from '../contexte';

type Texte = Omit<SaisieOperation, 'montant' | 'frais'> & { montant: string; frais: string };
const nombre = (t: string, vide: number | null) => (t.trim() === '' ? vide : lireMontant(t));
const TITRES = { depense: 'dépense', revenu: 'revenu', transfert: 'transfert' } as const;

export function FormulaireOperation({ type, id }: { type?: TypeOperation; id?: string }) {
  const { d, local, aujourdhui: jour } = useDonnees();
  const op = id ? d.operations.find((o) => o.id === id) : undefined;
  const cle = type ?? '';
  const [s, setS] = useState<Texte | null>(() => {
    if (!op) return null;
    const frais = fraisDe(d, op.id)[0];
    return { id: op.id, type: op.type, montant: grouper(op.montant), date: op.date, categorieId: op.categorieId ?? '', compteId: op.compteId, compteDestinationId: op.compteDestinationId ?? '',
      note: op.note, frais: frais ? grouper(frais.montant) : '', compteFraisId: frais?.compteId ?? op.compteId };
  });
  const [reprise, setReprise] = useState(false);
  const [essaye, setEssaye] = useState(false);
  const modifie = useRef(false);
  const { occupe, lancer, erreur } = useAction();

  const neuve = (): Texte => ({
    // L'identifiant naît avec le formulaire : l'enregistrer deux fois ne crée qu'une opération.
    id: nouvelId('op-'), type: type!, montant: '', date: jour, categorieId: '', compteId: dernierCompte(d, type!), compteDestinationId: '', note: '', frais: '', compteFraisId: '',
  });
  useEffect(() => {
    if (id) return;
    let actif = true;
    void app.lireBrouillon<Texte>(cle).catch(() => undefined).then((b) => {
      if (!actif) return;
      const valable = b && !local.enregistrements.has(`operations:${b.id}`);
      setS(valable ? b : neuve());
      setReprise(!!valable);
    });
    return () => { actif = false; };
    // Seulement à l'ouverture du formulaire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (!id && s && modifie.current) void app.ecrireBrouillon(cle, s); }, [id, s, cle]);

  if (id && !op) return <main><Entete titre="Opération" /><Vide titre="Cette opération n'existe plus." /></main>;
  if (!s) return <main><p role="status">Chargement…</p></main>;

  const changer = (p: Partial<Texte>) => {
    modifie.current = true;
    setS({ ...s, ...p });
  };
  const saisie: SaisieOperation = { ...s, montant: nombre(s.montant, null), frais: nombre(s.frais, 0), compteFraisId: s.compteFraisId || s.compteId };
  const erreurs = essaye ? validerOperation(saisie, d) : {};
  const comptes = comptesChoix(d, op?.compteId ?? '', op?.compteDestinationId ?? '');
  const compte = d.comptes.find((c) => c.id === s.compteId);
  const abandonner = async () => {
    modifie.current = false;
    if (!id) await app.effacerBrouillon(cle).catch(() => undefined);
    retour();
  };
  const valider = () => {
    setEssaye(true);
    if (Object.keys(validerOperation(saisie, d)).length) return;
    void lancer(async () => {
      await app.enregistrer(mutationsOperation(saisie, d));
      modifie.current = false;
      if (!id) await app.effacerBrouillon(cle);
      retour();
    });
  };

  return (
    <main className="formulaire">
      <Entete titre={`${id ? 'Modifier' : s.type === 'depense' ? 'Nouvelle' : 'Nouveau'} ${id ? (s.type === 'depense' ? 'la ' : 'le ') : ''}${TITRES[s.type]}`} />
      {reprise && <div className="bandeau info"><span>Votre saisie non terminée a été reprise.</span><button type="button" onClick={() => { modifie.current = false; void app.effacerBrouillon(cle); setS(neuve()); setReprise(false); }}>Recommencer</button></div>}
      <form noValidate onSubmit={(e) => { e.preventDefault(); valider(); }}>
        <ChampMontant titre="Montant" grand focus={!id} valeur={s.montant} surChange={(montant) => changer({ montant })} erreur={erreurs.montant} />
        {s.type !== 'transfert' && <Puces titre="Catégorie" options={categoriesChoix(d, s.type, op?.categorieId ?? '')} valeur={s.categorieId} surChange={(categorieId) => changer({ categorieId })} erreur={erreurs.categorieId} />}
        <Puces titre={s.type === 'depense' ? 'Payé avec' : s.type === 'revenu' ? 'Reçu sur' : 'Depuis'} options={comptes} valeur={s.compteId} surChange={(compteId) => changer({ compteId })} erreur={erreurs.compteId} />
        {s.type === 'transfert' && <>
          <Puces titre="Vers" options={comptes.filter((c) => c.id !== s.compteId)} valeur={s.compteDestinationId} surChange={(compteDestinationId) => changer({ compteDestinationId })} erreur={erreurs.compteDestinationId} />
          <ChampMontant titre="Frais (facultatif)" valeur={s.frais} surChange={(frais) => changer({ frais })} erreur={erreurs.frais} aide="Enregistrés comme une dépense liée au transfert." />
          {!!saisie.frais && saisie.frais > 0 && <Puces titre="Frais payés par" options={comptes} valeur={saisie.compteFraisId} surChange={(compteFraisId) => changer({ compteFraisId })} erreur={erreurs.compteFraisId} />}
          {saisie.montant && saisie.frais !== null && s.compteId && s.compteDestinationId && s.compteId !== s.compteDestinationId && (
            <p className="aide">{compte?.nom} : −{formaterAr(saisie.montant + (saisie.compteFraisId === s.compteId ? saisie.frais : 0))} · {d.comptes.find((c) => c.id === s.compteDestinationId)?.nom} : +{formaterAr(saisie.montant)}</p>)}
        </>}
        <Champ titre="Date" erreur={erreurs.date} aide={<>
          {compte && s.date < compte.dateSoldeInitial && <span className="attention-texte">⚠ Avant le solde initial de {compte.nom} ({libelleDateCourte(compte.dateSoldeInitial)}) : comptée dans le mois, mais pas dans le solde du compte. </span>}
          {s.date > jour && <span className="attention-texte">⚠ Date future : le solde actuel ne changera qu'à cette date. Pour une dépense à venir, préférez une prévision.</span>}</>}>
          {(p) => <div className="date"><input {...p} type="date" value={s.date} onChange={(e) => changer({ date: e.target.value })} />
            <button type="button" aria-pressed={s.date === jour} onClick={() => changer({ date: jour })}>Aujourd'hui</button>
            <button type="button" aria-pressed={s.date === decalerJours(jour, -1)} onClick={() => changer({ date: decalerJours(jour, -1) })}>Hier</button></div>}
        </Champ>
        <Champ titre="Note (facultatif)">{(p) => <input {...p} type="text" maxLength={NOTE_MAX} autoComplete="off" value={s.note} onChange={(e) => changer({ note: e.target.value })} />}</Champ>
        {op?.previsionId && <p className="aide">Liée à une prévision : le reste et la provision seront recalculés. <button type="button" className="lien" onClick={() => aller('prevision', op.previsionId!)}>Voir la prévision</button></p>}
        {(erreur || Object.keys(erreurs).length > 0) && <p className="erreur-champ" role="alert">⚠ {erreur || 'Complétez les champs signalés.'}</p>}
        <div className="actions collantes"><button type="button" onClick={() => void abandonner()}>Annuler</button><button className="principal" disabled={occupe}>{occupe ? 'Enregistrement…' : 'Enregistrer'}</button></div>
      </form>
    </main>
  );
}
