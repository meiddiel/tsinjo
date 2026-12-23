# Déployer sur GitHub Pages

Dépôt : <https://github.com/meiddiel/tsinjo> (public : avec GitHub Free, Pages l'exige). Adresse : <https://meiddiel.github.io/tsinjo/>.

1. **Settings > Pages > Build and deployment > Source : GitHub Actions**.
2. **Settings > Secrets and variables > Actions > Variables** : ajoutez `GOOGLE_CLIENT_ID` ([docs/GOOGLE.md](GOOGLE.md)). C'est une *variable*, pas un *secret* : la valeur est publique.
3. Envoyez le code sur `main`, puis suivez l'onglet **Actions**.
4. Dans Google Cloud, vérifiez que l'origine `https://meiddiel.github.io` est autorisée.

Si le premier déploiement a échoué parce que Pages n'était pas encore activé, relancez-le (*Re-run jobs*). Après avoir modifié une variable, relancez aussi le déploiement : elle est intégrée lors de la compilation.

## Workflows

- `ci.yml` : types, lint, tests, compilation et tests navigateur, sur les branches et pull requests.
- `deploiement.yml` : sur `main`, exécute la CI, puis publie seulement si tout réussit. Il refuse de publier si un secret OAuth est détecté dans le site.

Les actions officielles sont épinglées par empreinte.

## Chemins et rechargement

- **Chemin de base relatif** (`./`) : le même site compilé fonctionne sous `/tsinjo/` comme sous `/Tsinjo/`. GitHub Pages reprend le nom exact du dépôt, majuscules comprises.
- **Pas d'`id` dans le manifeste** : il vaut alors `start_url`. Un `id` relatif désignerait la racine de `meiddiel.github.io`, partagée avec vos autres sites.
- **Navigation par `#/…`** : GitHub Pages ne voit que la racine, donc aucun écran ne donne d'erreur 404 au rechargement.
- **Manifeste et service worker** : portée `./`, limitée au sous-dossier du dépôt.

## Gratuité et quotas

| Service | Conditions |
|---|---|
| GitHub Actions | Gratuit pour les dépôts publics avec les runners **standards** (`ubuntu-latest`, utilisé ici). Les *larger runners* sont payants. |
| GitHub Pages | Site de 1 Go maximum, 100 Go de trafic par mois (limite souple), déploiement de 10 minutes maximum. Usage commercial de type SaaS ou boutique interdit. |
| Google Sheets et Drive | Voir les [quotas](GOOGLE.md#quotas). Le tableur utilise l'espace de votre compte Google. |

Ces conditions peuvent changer : [limites Pages](https://docs.github.com/pages/getting-started-with-github-pages/github-pages-limits), [facturation Actions](https://docs.github.com/billing/concepts/product-billing/github-actions).

GitHub déconseille Pages pour des échanges sensibles. Ici, aucune donnée financière ne passe par GitHub : le navigateur dialogue directement avec Google.

## Mise à jour

Un `git push` sur `main` publie la nouvelle version. L'application affiche alors un bandeau ; l'ancienne reste active jusqu'à ce que vous touchiez **Mettre à jour**. Données, file d'attente et saisie en cours sont conservées.
