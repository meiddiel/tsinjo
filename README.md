# Tsinjo

**Mes finances, aujourd’hui et demain.** — <https://meiddiel.github.io/tsinjo/>

Application personnelle, en français, pour noter ses dépenses, revenus et transferts en ariary, préparer ses échéances et suivre ses budgets. Elle s'installe sur Android, fonctionne hors connexion et enregistre les données dans **un tableur Google Sheets privé**.

- **Aucun serveur, aucun abonnement** : site statique sur GitHub Pages.
- **Le code est public, pas les données** : elles restent sur vos appareils et dans votre Google Drive.
- **Pas de connexion Google permanente** : la saisie marche toujours, mais la synchronisation demande de se reconnecter régulièrement ([pourquoi](docs/GOOGLE.md#durée-de-connexion)).

| Document | Contenu |
|---|---|
| [docs/GOOGLE.md](docs/GOOGLE.md) | Google Cloud et OAuth, pas à pas |
| [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md) | GitHub Pages, quotas |
| [docs/SCHEMA_SHEETS.md](docs/SCHEMA_SHEETS.md) | Onglets, colonnes, règles pour modifier le tableur |
| [docs/SYNCHRONISATION.md](docs/SYNCHRONISATION.md) | Fusion, conflits, limites |
| [docs/REGLES_DE_CALCUL.md](docs/REGLES_DE_CALCUL.md) | Soldes, provisions, prévisions, budgets |
| [docs/TESTS.md](docs/TESTS.md) | Ce qui est testé, simulé, ou reste à faire |

## 1. Lancer le projet

Il faut Node.js 22.12 ou plus récent.

```bash
npm ci
cp .env.example .env.local   # facultatif : la démonstration fonctionne sans Google
npm run dev                  # http://localhost:5173
```

| Commande | Rôle |
|---|---|
| `npm run verifier` | Types, lint, tests, compilation |
| `npm run test:e2e` | Tests dans Chromium (une fois : `npx playwright install chromium`) |
| `npm run build && npm run preview` | Site compilé, servi comme GitHub Pages |

Le service worker n'est actif que dans le site compilé.

## 2. Configurer Google

Suivez [docs/GOOGLE.md](docs/GOOGLE.md). Vous obtiendrez un **identifiant client OAuth** (`….apps.googleusercontent.com`). Il est public par nature. Un *client secret* (`GOCSPX-…`) ne doit jamais être utilisé ici.

## 3. Connecter le tableur

1. Ouvrez l'application, puis **Commencer** et **Se connecter avec Google**.
2. Cochez l'accès aux fichiers de l'application sur l'écran Google.
3. **Créer un nouveau tableur privé**, ou reprenez un tableur de la liste. Un tableur incompatible est refusé sans être modifié.
4. Choisissez vos comptes, leur solde et la date du relevé.

Sur un second appareil, connectez-vous avec le même compte Google et choisissez le tableur existant dans la liste.

## 4. Déployer

Résumé de [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md) : dépôt public, **Settings > Pages > Source : GitHub Actions**, variable `GOOGLE_CLIENT_ID`, puis `git push` sur `main`.

## 5. Installer sur Android

1. Ouvrez l'adresse du site dans Chrome.
2. Menu **⋮ > Ajouter à l'écran d'accueil > Installer**.
3. Ouvrez l'application une fois avec Internet : elle est ensuite disponible hors connexion.

Un appui long sur l'icône propose « Nouvelle dépense » et « Nouveau revenu ».

## 6. Hors connexion

Après la première configuration, tout se consulte et se modifie sans Internet. Les changements attendent dans une file enregistrée sur l'appareil ; leur nombre est affiché en haut de l'écran. Ils survivent à la fermeture, au redémarrage, à l'expiration de la session et aux mises à jour.

L'envoi a lieu quand l'application est **ouverte**, avec Internet et une session Google valide. Rien ne se synchronise application fermée.

> Effacer les données du site dans le navigateur, ou désinstaller en cochant cette option, supprime aussi les changements pas encore envoyés.

## 7. Erreurs courantes

| Message ou symptôme | Que faire |
|---|---|
| « Enregistré sur l'appareil » | La saisie est en sécurité. L'envoi vers Sheets continue seul, inutile d'attendre. |
| « Votre tableur est visible par toute personne qui a son lien » | Dans Sheets, **Partager > Accès général > Limité**. L'application ne modifie jamais les droits d'accès. |
| « Google déconnecté » | Touchez **Se reconnecter**. C'est normal, rien n'est perdu. |
| `redirect_uri_mismatch`, `origin_mismatch` ou « origin not allowed » | L'origine déclarée doit être exactement `https://meiddiel.github.io`, sans `/tsinjo/`. La prise en compte peut demander du temps. |
| « Access blocked », `access_denied` | En mode test, ajoutez votre adresse dans **Audience > Test users**. |
| `invalid_client` | La variable `GOOGLE_CLIENT_ID` est erronée. Corrigez-la puis relancez le déploiement. |
| « La connexion Google n'est pas encore configurée » | La variable n'était pas définie lors de la compilation. |
| « … n'est pas activée » | Activez l'API nommée (Google Sheets API **et** Google Drive API sont nécessaires). |
| « Le tableur n'a pas pu être créé » ou « sa préparation a échoué » | Lisez la cause, ouvrez **Détails techniques**, puis suivez le [dépannage Google](docs/GOOGLE.md#dépannage). Réessayer ne crée pas de second tableur. |
| « Fenêtre bloquée » | Autorisez les fenêtres pop-up pour le site. |
| « Tableur introuvable » | Il est à la corbeille, ou n'est pas accessible à l'application avec ce compte. |
| « Tableur modifié d'une façon que l'application ne sait pas lire » | Un onglet ou un titre de colonne a changé. Le message dit lequel ; remettez le nom d'origine. |
| « Points à vérifier » | Conflit ou ligne invalide. L'écran propose les choix possibles. |
| L'ancienne version reste affichée | Touchez **Mettre à jour** dans le bandeau, ou fermez tous les onglets de l'application. |

## 8. Sauvegarder

**Synchroniser n'est pas sauvegarder** : une suppression ou une erreur est synchronisée elle aussi.

- **Réglages > Créer une copie de sauvegarde** duplique le tableur dans votre Drive, avec la date dans son nom. À faire par exemple chaque mois. La copie contient ce qui a déjà été synchronisé.
- **Google Sheets > Fichier > Historique des versions** permet de revenir en arrière.
- **Exports CSV** (Réglages ou Historique) : lisibles dans Excel. Ils servent d'archive, l'application ne les réimporte pas.

**Restaurer** : Réglages > Se déconnecter, reconnectez-vous, puis choisissez la copie dans la liste.

## Limites connues

- Google Sheets n'est pas une base de données transactionnelle. Voir les [cas limites](docs/SYNCHRONISATION.md#limites).
- La session Google est courte et son renouvellement demande un geste.
- Une adresse `pseudo.github.io` est une **origine unique** : tous vos sites GitHub Pages peuvent techniquement lire le stockage local de cette application. N'y publiez pas de code auquel vous ne faites pas confiance.
- Les données locales ne sont pas chiffrées par l'application : protégez votre téléphone par un code.
- Pas de notification d'échéance, ni de connexion à MVola, Orange Money, Airtel Money ou aux banques.
- L'application relit tout le tableur à chaque synchronisation. C'est adapté à un usage personnel, mais n'a pas été mesuré sur de très gros volumes.

## Organisation du code

```
src/domaine/   calculs purs : montants, dates, soldes, budgets, prévisions, CSV
src/stockage/  IndexedDB : données, file d'attente, conflits
src/google/    connexion, appels API, schéma et lecture du tableur
src/sync/      fusion à trois voies (plan.ts) et cycle de synchronisation (moteur.ts)
src/pwa/       service worker
src/ui/        écrans React
tests/         unitaires, navigateur, simulateur Google
```

Dépendances d'exécution : `react`, `react-dom`, `idb`.
