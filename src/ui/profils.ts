import type { Creation, SuiviCreation } from '../google/creation';

/** Un profil = un compte Google + un tableur. Chacun possède sa propre base IndexedDB. */
export interface Profil {
  /** Sert aussi de nom de base locale. */
  id: string;
  genre: 'google' | 'demo';
  compteGoogle: string;
  email: string;
  classeurId: string;
  titre: string;
  /** Faux tant que les comptes initiaux n'ont pas été choisis. */
  configure: boolean;
}

// Identifiants internes d'avant le nom « Tsinjo » : les changer rendrait introuvables les données déjà enregistrées.
const CLE = 'suivi-depenses:profils';
interface Registre { actif: string | null; profils: Profil[] }

export const PROFIL_DEMO: Profil = {
  id: 'suivi-depenses-demo', genre: 'demo', compteGoogle: '', email: '', classeurId: '', titre: 'Démonstration', configure: true,
};
export const idProfil = (compteGoogle: string, classeurId: string) => `suivi-depenses-${compteGoogle}-${classeurId}`;

function lire(): Registre {
  try {
    const r = JSON.parse(localStorage.getItem(CLE) ?? '') as Registre;
    if (Array.isArray(r.profils)) return r;
  } catch {
    /* premier lancement */
  }
  return { actif: null, profils: [] };
}
const ecrire = (r: Registre) => localStorage.setItem(CLE, JSON.stringify(r));

export const profilActif = (): Profil | null => {
  const r = lire();
  return r.profils.find((p) => p.id === r.actif) ?? null;
};
export const listerProfils = () => lire().profils;
export function activerProfil(p: Profil) {
  const r = lire();
  ecrire({ actif: p.id, profils: [...r.profils.filter((x) => x.id !== p.id), p] });
}
export const desactiverProfil = () => ecrire({ ...lire(), actif: null });
export function retirerProfil(id: string) {
  const r = lire();
  ecrire({ actif: r.actif === id ? null : r.actif, profils: r.profils.filter((p) => p.id !== id) });
}

/** Création de tableur commencée et pas encore terminée, par compte Google. Ne contient aucune donnée financière. */
const cleCreation = (compteGoogle: string) => `tsinjo:creation:${compteGoogle}`;
export function creationEnCours(compteGoogle: string): Creation | null {
  try {
    const c = JSON.parse(localStorage.getItem(cleCreation(compteGoogle)) ?? '') as Creation;
    return typeof c.cle === 'string' ? c : null;
  } catch {
    return null;
  }
}
export const suiviCreation = (compteGoogle: string): SuiviCreation => ({
  lire: () => creationEnCours(compteGoogle),
  ecrire: (c) => localStorage.setItem(cleCreation(compteGoogle), JSON.stringify(c)),
});
export const oublierCreation = (compteGoogle: string) => localStorage.removeItem(cleCreation(compteGoogle));
