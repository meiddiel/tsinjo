import { chargerScript, ErreurConnexion } from './session';

/**
 * Google Picker (facultatif) : permet d'autoriser UN fichier que l'application n'a pas créé, sans
 * demander l'accès à tout le Drive. Nécessite une clé d'API navigateur et le numéro de projet.
 */
const CLE = import.meta.env.VITE_GOOGLE_API_KEY;
const PROJET = import.meta.env.VITE_GOOGLE_PROJECT_NUMBER;
export const selecteurDisponible = !!CLE && !!PROJET;

interface Constructeur {
  addView(v: unknown): Constructeur;
  setAppId(v: string): Constructeur;
  setOAuthToken(v: string): Constructeur;
  setDeveloperKey(v: string): Constructeur;
  setLocale(v: string): Constructeur;
  setCallback(f: (d: { action: string; docs?: { id: string }[] }) => void): Constructeur;
  build(): { setVisible(v: boolean): void };
}
interface Picker { PickerBuilder: new () => Constructeur; ViewId: { SPREADSHEETS: string } }

export async function choisirFichier(jeton: string): Promise<string | null> {
  if (!CLE || !PROJET) return null;
  await chargerScript('https://apis.google.com/js/api.js');
  const gapi = (window as unknown as { gapi?: { load(n: string, o: { callback: () => void; onerror: () => void }): void } }).gapi;
  if (!gapi) throw new ErreurConnexion('script', 'Google Picker est indisponible.');
  await new Promise<void>((callback, ko) => gapi.load('picker', { callback, onerror: () => ko(new ErreurConnexion('script', 'Google Picker est indisponible.')) }));
  const picker = window.google?.picker as Picker | undefined;
  if (!picker) throw new ErreurConnexion('script', 'Google Picker est indisponible.');
  return new Promise((ok) => {
    new picker.PickerBuilder()
      .addView(picker.ViewId.SPREADSHEETS).setAppId(PROJET).setOAuthToken(jeton).setDeveloperKey(CLE).setLocale('fr')
      .setCallback((d) => {
        if (d.action === 'picked') ok(d.docs?.[0]?.id ?? null);
        else if (d.action === 'cancel') ok(null);
      })
      .build().setVisible(true);
  });
}
