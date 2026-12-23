# Configurer Google

Durée : environ 10 minutes. Aucun moyen de paiement n'est nécessaire.

## Le parcours choisi

| Besoin | Choix |
|---|---|
| Connexion depuis un site statique | Google Identity Services, **modèle jeton** : une fenêtre Google renvoie un jeton d'accès au navigateur. Pas de serveur ni de secret. |
| Autorisation demandée | `https://www.googleapis.com/auth/drive.file` **uniquement** : les fichiers créés par l'application ou que vous lui ouvrez. Google la classe *non sensible*. |
| Données | API Google Sheets v4 |
| Création du tableur | API Google Drive v3 (`files.create`), puis onglets et en-têtes par Sheets |
| Liste, copie du tableur, identité du compte | API Google Drive v3, avec la même autorisation |

L'autre flux de Google (« code ») fournit un jeton de rafraîchissement mais suppose un serveur capable de garder un secret : il est écarté.

## Étapes

1. **Projet** — Sur <https://console.cloud.google.com/>, créez un projet, par exemple « Tsinjo ».
2. **API** — Dans *API et services > Bibliothèque*, activez **Google Sheets API** et **Google Drive API**.
3. **Écran de consentement** — Dans *Google Auth Platform* :
   - *Branding* : nom de l'application (Tsinjo) et votre adresse de contact ;
   - *Audience* : type **External** ;
   - *Data Access* : ajoutez la portée `…/auth/drive.file`, et aucune autre.
4. **Utilisateur de test** — *Audience > Test users* : ajoutez votre adresse Gmail.
5. **Identifiant client** — *Clients > Create client > Web application* :

   | Champ | Valeur |
   |---|---|
   | Authorized JavaScript origins | `https://meiddiel.github.io` |
   | | `http://localhost:5173` et `http://localhost` pour le développement |
   | Authorized redirect URIs | **laisser vide** (ce flux par fenêtre n'en utilise pas) |

   Une origine ne contient **ni chemin ni `/` final** : `https://meiddiel.github.io`, pas `https://meiddiel.github.io/tsinjo/`.
6. **Copier l'identifiant client** (`….apps.googleusercontent.com`) dans `.env.local` (`VITE_GOOGLE_CLIENT_ID`) et dans la variable GitHub `GOOGLE_CLIENT_ID`.

Les intitulés de la console peuvent évoluer.

## Public ou secret ?

| Élément | Statut |
|---|---|
| Identifiant client OAuth web | **Public.** Il finit dans le site ; Google le protège par la liste des origines autorisées. |
| Clé d'API navigateur (Picker, facultatif) | Publique, à restreindre à votre domaine et à l'API Picker. |
| *Client secret* `GOCSPX-…` | **Secret, inutile ici.** Ne le copiez nulle part. |
| Clé de compte de service | **Secrète, inutile ici.** N'en créez pas. |
| Jeton d'accès | **Secret, temporaire.** Il reste en mémoire et disparaît avec la page. |

## Durée de connexion

- Le jeton est de courte durée (Google indique sa durée à chaque connexion, habituellement une heure). Il n'est jamais enregistré : fermer ou recharger l'application oblige aussi à se reconnecter.
- Google exige un geste pour en obtenir un nouveau : touchez **Se reconnecter**. Une fois l'autorisation donnée, la fenêtre se referme en général rapidement.
- **Cela ne bloque jamais la saisie.**

## Mode test ou production

- **Testing** : 100 utilisateurs de test au maximum, et les autorisations expirent **au bout de 7 jours**. Il faudra alors accepter de nouveau l'écran complet. Les données ne sont pas concernées.
- **In production** : supprime cette limite de 7 jours. `drive.file` étant non sensible, la vérification réservée aux portées sensibles ou restreintes n'est normalement pas requise. La console peut demander des informations complémentaires (page d'accueil, marque) et a le dernier mot.

Conseil : commencez en *Testing*, puis utilisez *Audience > Publish app* une fois l'essai concluant. Publier l'application OAuth **ne rend pas vos données publiques** : chacun n'accède qu'à ses propres fichiers.

## Facultatif : ouvrir un tableur que l'application n'a pas créé

Inutile pour les tableurs créés par l'application et ses copies de sauvegarde. Pour une copie faite à la main dans Drive :

1. activez **Google Picker API** ;
2. créez une clé d'API, restreinte au référent `https://meiddiel.github.io/*` et à Google Picker API ;
3. définissez les variables `GOOGLE_API_KEY` et `GOOGLE_PROJECT_NUMBER` (numéro du projet, pas son nom).

## Retirer l'accès

**Réglages > Retirer l'accès Google**, ou <https://myaccount.google.com/connections>. Le tableur reste dans votre Drive.

## Dépannage

Sous un message d'erreur Google, touchez **Détails techniques** : opération, code HTTP, statut et raison donnés par Google. Le bouton **Copier** ne reprend ni jeton, ni adresse, ni donnée financière.

| Message | Code et raison habituels | Que faire |
|---|---|---|
| API « pas activée » | 403 `SERVICE_DISABLED`, `accessNotConfigured` | Activez l'API nommée dans le projet de l'identifiant client, puis patientez quelques minutes. |
| Autorisation insuffisante | 403 `ACCESS_TOKEN_SCOPE_INSUFFICIENT`, `insufficientPermissions` | Reconnectez-vous en cochant l'accès aux fichiers. Vérifiez la portée `drive.file` dans *Data Access*. |
| Session expirée ou révoquée | 401 `UNAUTHENTICATED` | Reconnectez-vous. |
| Stockage plein | 403 `storageQuotaExceeded`, ou 403 sans raison avec le constat « espace de stockage plein » | Libérez de la place : <https://one.google.com/storage>. |
| Google refuse cette action | 403 `PERMISSION_DENIED` sans raison | Vérifiez le compte utilisé. Si le constat indique « espace de stockage disponible », gardez les détails techniques. |
| Tableur introuvable | 404 `notFound` | Il est supprimé, ou n'a pas été ouvert avec cette application. |
| Quota atteint | 429, ou 403 `rateLimitExceeded` | Attendez une minute. |
| Connexion à Google impossible | aucun code HTTP | Réseau coupé, bloqueur de publicités ou pare-feu. |

**Création interrompue.** L'application note une clé aléatoire avant de créer le fichier, et l'inscrit dans ses propriétés privées. **Reprendre la création du tableur** retrouve ce fichier au lieu d'en créer un second. Si vous effacez les données du site entre-temps, cette clé est perdue : supprimez alors à la main le tableur « Tsinjo » vide.

## Quotas

Les limites actuelles de l'API Sheets sont de 300 lectures et 300 écritures par minute et par projet, dont 60 par minute et par utilisateur. Une synchronisation avec changements utilise 4 lectures et 1 écriture. En cas de dépassement, l'application attend de plus en plus longtemps puis réessaie.

## Sources

Consultées en décembre 2026, en partie par résumé de recherche car les sites Google étaient inaccessibles depuis l'environnement de développement :
[modèle jeton](https://developers.google.com/identity/oauth2/web/guides/use-token-model),
[choix du modèle](https://developers.google.com/identity/oauth2/web/guides/choose-authorization-model),
[portées Sheets](https://developers.google.com/workspace/sheets/api/scopes),
[limites Sheets](https://developers.google.com/workspace/sheets/api/limits),
[audience OAuth](https://support.google.com/cloud/answer/15549945),
[Picker](https://developers.google.com/workspace/drive/picker/guides/web-picker).
Les portées acceptées et le format des requêtes ont été vérifiés dans les documents de découverte officiels de Sheets v4 et Drive v3.
