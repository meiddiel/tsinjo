import type { DateIso, MoisIso } from './types';

export const FUSEAU = 'Indian/Antananarivo';

const formatJour = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Date civile à Antananarivo, quel que soit le fuseau de l'appareil. */
export function aujourdhui(instant: Date = new Date()): DateIso {
  const p = Object.fromEntries(formatJour.formatToParts(instant).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function estDateValide(d: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return false;
  const an = Number(m[1]);
  if (an < 1970 || an > 2199) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

export function estMoisValide(m: string): boolean {
  return /^\d{4}-\d{2}$/.test(m) && estDateValide(`${m}-01`);
}

export function moisDe(d: DateIso): MoisIso {
  return d.slice(0, 7);
}

export function decalerMois(m: MoisIso, delta: number): MoisIso {
  const total = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + delta;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function decalerJours(d: DateIso, delta: number): DateIso {
  return new Date(Date.parse(`${d}T00:00:00Z`) + delta * 86_400_000).toISOString().slice(0, 10);
}

export function dernierJour(m: MoisIso): DateIso {
  return decalerJours(`${decalerMois(m, 1)}-01`, -1);
}

/** Numéro de série Sheets : nombre de jours depuis le 30/12/1899. */
const ORIGINE_SERIE = Date.UTC(1899, 11, 30);

export function versSerie(d: DateIso): number {
  return Math.round((Date.parse(`${d}T00:00:00Z`) - ORIGINE_SERIE) / 86_400_000);
}

export function depuisSerie(n: number): DateIso | null {
  if (!Number.isFinite(n)) return null;
  const t = new Date(ORIGINE_SERIE + Math.floor(n) * 86_400_000);
  if (Number.isNaN(t.getTime())) return null;
  const d = t.toISOString().slice(0, 10);
  return estDateValide(d) ? d : null;
}

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options });
const fLong = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fCourt = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const fMois = fmt({ month: 'long', year: 'numeric' });
const fInstant = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, dateStyle: 'medium', timeStyle: 'short' });

const premier = (s: string) => s.replace(/(^|\s)1 /, '$11er ');
const utc = (d: DateIso) => new Date(`${d}T00:00:00Z`);
export const libelleDate = (d: DateIso) => premier(fLong.format(utc(d)));
export const libelleDateCourte = (d: DateIso) => premier(fCourt.format(utc(d)));
export const libelleMois = (m: MoisIso) => fMois.format(utc(`${m}-01`));
export const libelleInstant = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? '—' : fInstant.format(t);
};
