# Déployer sur GitHub Pages

1. Créez un dépôt GitHub **public**, vide, par exemple `suivi-depenses`. Avec GitHub Free, Pages nécessite un dépôt public.
2. **Settings > Pages > Build and deployment > Source : GitHub Actions**.
3. **Settings > Secrets and variables > Actions > Variables** : ajoutez `GOOGLE_CLIENT_ID` ([docs/GOOGLE.md](GOOGLE.md)). C'est une *variable*, pas un *secret* : la valeur est publique.
4. Envoyez le code :

   ```bash
   git remote add origin https://github.com/<pseudo>/<depot>.git
   git push -u origin main
   ```

5. Suivez l'onglet **Actions**. L'adresse sera `https://<pseudo>.github.io/<depot>/`.
6. Dans Google Cloud, vérifiez que l'origine `https://<pseudo>.github.io` est autorisée.

Si le premier déploiement a échoué parce que Pages n'était pas encore activé, relancez-le (*Re-run jobs*). Après avoir modifié une variable, relancez aussi le déploiement : elle est intégrée lors de la compilation.

## Workflows

- `ci.yml` : types, lint, tests, compilation et tests navigateur, sur les branches et pull requests.
- `deploiement.yml` : sur `main`, exécute la CI, puis publie seulement si tout réussit. Il refuse de publier si un secret OAuth est détecté dans le site.

Les actions officielles sont épinglées par empreinte.

## Chemins et rechargement

- **Chemin de base relatif** (`./`) : le même site compilé fonctionne à la racine ou dans un sous-dossier, quel que soit le nom du dépôt. `BASE_PATH=/mon-depot/ npm run build` impose un chemin absolu si nécessaire.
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
