import { decalerMois, libelleMois } from '../../domaine/dates';

export function ChoixMois({ mois, surChange }: { mois: string; surChange: (m: string) => void }) {
  return (
    <div className="choix-mois">
      <button type="button" onClick={() => surChange(decalerMois(mois, -1))} aria-label="Mois précédent">←</button>
      <strong aria-live="polite">{libelleMois(mois)}</strong>
      <button type="button" onClick={() => surChange(decalerMois(mois, 1))} aria-label="Mois suivant">→</button>
    </div>
  );
}
