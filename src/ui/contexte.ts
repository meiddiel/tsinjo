import { useSyncExternalStore } from 'react';
import { Application } from './application';
import type { AvecId, Categorie, Donnees, TypeCategorie } from '../domaine/types';

export const app = new Application();
export const useApp = () => useSyncExternalStore(app.abonner, app.lire);

/** À n'utiliser que dans les écrans affichés une fois les données chargées. */
export function useDonnees() {
  const etat = useApp();
  if (!etat.local || !etat.profil) throw new Error('Données non chargées.');
  return { ...etat, local: etat.local, profil: etat.profil, d: etat.local.donnees };
}

// --- Navigation par fragment : aucun rechargement ni 404 possible sur GitHub Pages ---
const lireRoute = () => location.hash.replace(/^#\/?/, '');
let internes = 0;
addEventListener('hashchange', () => void internes++);
export const useRoute = () => useSyncExternalStore((f) => {
  addEventListener('hashchange', f);
  return () => removeEventListener('hashchange', f);
}, lireRoute).split('/').map(decodeURIComponent);
export const lien = (...parties: string[]) => `#/${parties.map(encodeURIComponent).join('/')}`;
export const aller = (...parties: string[]) => { location.hash = lien(...parties); };
export function retour() {
  if (internes > 0) history.back();
  else location.replace('#/');
}

export const nomDe = (d: Donnees, id: string | null) =>
  [...d.comptes, ...d.categories].find((x) => x.id === id)?.nom ?? (id ? 'Élément inconnu' : '—');

/** Actives du type demandé, plus celle déjà utilisée même si elle est archivée ; « Autres… » à la fin. */
export function categoriesChoix(d: Donnees, type: TypeCategorie, inclure = ''): AvecId<Categorie>[] {
  const autre = (c: Categorie) => (/^autres? /i.test(c.nom) ? 1 : 0);
  return d.categories.filter((c) => c.type === type && (!c.archive || c.id === inclure)).sort((a, b) => autre(a) - autre(b) || a.nom.localeCompare(b.nom, 'fr'));
}
export const comptesChoix = (d: Donnees, ...inclure: string[]) =>
  d.comptes.filter((c) => !c.archive || inclure.includes(c.id)).sort((a, b) => a.creeLe.localeCompare(b.creeLe) || a.nom.localeCompare(b.nom, 'fr'));

export function dernierCompte(d: Donnees, type: string): string {
  const actifs = new Set(d.comptes.filter((c) => !c.archive).map((c) => c.id));
  const der = d.operations.filter((o) => o.type === type && !o.lieA && actifs.has(o.compteId)).sort((a, b) => b.creeLe.localeCompare(a.creeLe))[0];
  return der?.compteId ?? (actifs.size === 1 ? [...actifs][0]! : '');
}

export function telecharger(nom: string, contenu: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
  a.download = nom;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
