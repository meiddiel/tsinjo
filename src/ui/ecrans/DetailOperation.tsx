import { useState } from 'react';
import { formaterAr } from '../../domaine/argent';
import { fraisDe, mutationsSuppression } from '../../domaine/actions';
import { libelleDate, libelleInstant } from '../../domaine/dates';
import { LIBELLES_TYPE_OPERATION } from '../../domaine/types';
import { Confirmation, Entete, Vide } from '../composants';
import { app, lien, nomDe, retour, useDonnees } from '../contexte';

export function DetailOperation({ id }: { id: string }) {
  const { d, local, profil } = useDonnees();
  const [confirme, setConfirme] = useState(false);
  const op = d.operations.find((o) => o.id === id);
  if (!op) return <main><Entete titre="Opération" /><Vide titre="Cette opération n'existe plus." /></main>;
  const frais = fraisDe(d, id);
  const transfert = op.type === 'transfert';
  const parent = op.lieA ? d.operations.find((o) => o.id === op.lieA) : undefined;
  const p = op.previsionId ? d.previsions.find((x) => x.id === op.previsionId) : undefined;
  return (
    <main>
      <Entete titre={LIBELLES_TYPE_OPERATION[op.type]} />
      <p className="chiffre-cle"><span>{libelleDate(op.date)}</span><strong>{op.type === 'depense' ? '−' : op.type === 'revenu' ? '+' : ''}{formaterAr(op.montant)}</strong></p>
      <dl className="paires">
        {!transfert && <div><dt>Catégorie</dt><dd>{nomDe(d, op.categorieId)}</dd></div>}
        <div><dt>{transfert ? 'Depuis' : 'Compte'}</dt><dd>{nomDe(d, op.compteId)}</dd></div>
        {transfert && <div><dt>Vers</dt><dd>{nomDe(d, op.compteDestinationId)}</dd></div>}
        {frais.map((f) => <div key={f.id}><dt>Frais</dt><dd>{formaterAr(f.montant)} ({nomDe(d, f.compteId)})</dd></div>)}
        {op.note && <div><dt>Note</dt><dd>{op.note}</dd></div>}
        {profil.genre === 'google' && <div><dt>Synchronisation</dt><dd>{local.file.has(`operations:${id}`) ? 'En attente d\'envoi' : 'Enregistrée dans Google Sheets'}</dd></div>}
        <div><dt>Créée le</dt><dd>{libelleInstant(op.creeLe)}</dd></div>
        <div><dt>Modifiée le</dt><dd>{libelleInstant(op.modifieLe)}</dd></div>
      </dl>
      {p && <p><a href={lien('prevision', p.id)}>Prévision liée : {p.libelle}</a></p>}
      {parent
        ? <p>Ces frais dépendent d'un transfert. <a href={lien('operation', parent.id)}>Ouvrir le transfert pour les modifier</a></p>
        : <div className="actions"><button type="button" className="danger" onClick={() => setConfirme(true)}>Supprimer</button><a className="bouton principal" href={lien('operation', id, 'modifier')}>Modifier</a></div>}
      {confirme && <Confirmation titre="Supprimer cette opération ?" action="Supprimer" fermer={() => setConfirme(false)}
        texte={<><p>{LIBELLES_TYPE_OPERATION[op.type]} de {formaterAr(op.montant)}{frais.length > 0 && ', avec ses frais'}. Les soldes seront recalculés.</p>{p && <p>La prévision « {p.libelle} » redeviendra à payer pour le montant correspondant.</p>}</>}
        confirmer={async () => { await app.enregistrer(mutationsSuppression(op, d)); retour(); }} />}
    </main>
  );
}
