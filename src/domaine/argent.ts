/**
 * Tous les montants sont des entiers en ariary. Avec un plafond de 10^12 par montant, il faudrait
 * plus de 9 000 opérations au plafond pour dépasser la limite des entiers exacts de JavaScript.
 */
export const MONTANT_MAX = 1_000_000_000_000;

const ESPACES = /[\s\u00a0\u202f]/g;

/**
 * Lit un montant saisi. Renvoie null si ce n'est pas un entier non ambigu :
 * « 12,5 » ou « 1.500 » sont refusés plutôt qu'interprétés.
 */
export function lireMontant(texte: string): number | null {
  const net = texte.replace(ESPACES, '').replace(/ar$/i, '').replace(/^[−–]/, '-');
  if (!/^-?\d{1,13}$/.test(net)) return null;
  const n = Number(net);
  return Math.abs(n) <= MONTANT_MAX ? n : null;
}

export function estMontantPositif(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MONTANT_MAX;
}

export function estMontantSigne(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= MONTANT_MAX;
}

/** Groupe les chiffres par milliers avec une espace fine insécable. */
export function grouper(n: number): string {
  const chiffres = Math.abs(n).toString().replace(/\B(?=(\d{3})+$)/g, '\u202f');
  return n < 0 ? `−${chiffres}` : chiffres;
}

export function formaterAr(n: number): string {
  return `${grouper(n)}\u00a0Ar`;
}

export function formaterArSigne(n: number): string {
  return n > 0 ? `+${formaterAr(n)}` : formaterAr(n);
}
