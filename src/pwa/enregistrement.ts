/** Enregistre le service worker et signale une nouvelle version sans jamais recharger d'office. */
export function enregistrerServiceWorker(surNouvelleVersion: (activer: () => void) => void) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then((reg) => {
    const proposer = (sw: ServiceWorker | null) => {
      if (!sw || !navigator.serviceWorker.controller) return;
      surNouvelleVersion(() => {
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
        sw.postMessage('ACTIVER');
      });
    };
    proposer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      sw?.addEventListener('statechange', () => sw.state === 'installed' && proposer(sw));
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => undefined);
    });
  }).catch(() => undefined);
}
