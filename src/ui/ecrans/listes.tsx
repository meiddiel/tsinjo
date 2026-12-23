import { formaterAr } from '../../domaine/argent';
import { libelleDateCourte } from '../../domaine/dates';
import type { Suivi } from '../../domaine/previsions';
import { LIBELLES_TYPE_OPERATION, type AvecId, type Operation } from '../../domaine/types';
import { Etat } from '../composants';
import { lien, nomDe, useDonnees } from '../contexte';

export function ListeOperations({ operations }: { operations: AvecId<Operation>[] }) {
  const { d, local, profil } = useDonnees();
  return (
    <ul className="liste">
      {operations.map((o) => {
        const signe = o.type === 'depense' ? '−' : o.type === 'revenu' ? '+' : '';
        const titre = o.type === 'transfert' ? `${nomDe(d, o.compteId)} → ${nomDe(d, o.compteDestinationId)}` : nomDe(d, o.categorieId);
        return (
          <li key={o.id}>
            <a href={lien('operation', o.id)}>
              <span className="principal-ligne"><strong>{titre}</strong>
                <small>{libelleDateCourte(o.date)} · {LIBELLES_TYPE_OPERATION[o.type]}{o.type !== 'transfert' && ` · ${nomDe(d, o.compteId)}`}{o.lieA && ' · Frais de transfert'}</small>
                {o.note && <small className="note">{o.note}</small>}</span>
              <span className={`valeur ${o.type}`}>{signe}{formaterAr(o.montant)}
                {profil.genre === 'google' && local.file.has(`operations:${o.id}`) && <Etat mots="En attente" ton="attention" />}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function LignePrevision({ s, jour, children }: { s: Suivi; jour: string; children?: React.ReactNode }) {
  const { d } = useDonnees();
  const p = s.prevision;
  return (
    <li>
      <a href={lien('prevision', p.id)}>
        <span className="principal-ligne"><strong>{p.libelle}</strong>
          <small>{libelleDateCourte(p.date)} · {p.type === 'depense' ? 'Dépense prévue' : 'Revenu attendu'} · {nomDe(d, p.categorieId)}</small>
          <span className="etats">
            {s.etat === 'ouverte' && p.date < jour && <Etat mots="⚠ Échéance dépassée" ton="attention" />}
            {p.recurrenceId && <Etat mots="Récurrent" />}
            {s.provisionActive > 0 && <Etat mots={`Réservé : ${formaterAr(s.provisionActive)}`} ton="ok" />}
            {s.etat === 'ouverte' && s.paye > 0 && <Etat mots={`Déjà ${p.type === 'depense' ? 'payé' : 'reçu'} : ${formaterAr(s.paye)}`} />}
            {s.etat === 'soldee' && <Etat mots={`✓ Soldée : ${formaterAr(s.paye)}`} ton="ok" />}
            {(s.etat === 'annulee' || s.etat === 'ignoree' || s.etat === 'brouillon') && <Etat mots={{ annulee: 'Annulée', ignoree: 'Ignorée', brouillon: 'Brouillon' }[s.etat]} />}
          </span></span>
        <span className={`valeur ${p.type}`}>{p.type === 'depense' ? '−' : '+'}{formaterAr(s.etat === 'ouverte' ? s.reste : p.montant)}</span>
      </a>
      {children}
    </li>
  );
}
