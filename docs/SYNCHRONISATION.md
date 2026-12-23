# Synchronisation

## Principe

L'appareil enregistre d'abord localement, puis synchronise. Pour chaque élément, l'application compare trois versions : la **base** (dernière version commune connue), la version **locale** et celle de **Sheets**.

| Modifié ici | Modifié dans Sheets | Résultat |
|---|---|---|
| non | oui | import |
| oui | non | envoi |
| oui | oui, à l'identique | confirmé |
| oui | oui, différemment | **conflit : vous choisissez** |
| peu importe | ligne disparue | **question : restaurer ou confirmer** |
| peu importe | ligne invalide | signalée ; la version locale est gardée |

La comparaison porte sur le contenu, jamais sur les horodatages.

## Déroulement

1. **Lire** en même temps la structure et toutes les données. Une lecture en échec, incomplète ou incompatible arrête tout, sans rien modifier.
2. **Fusionner** dans une seule transaction IndexedDB.
3. **Écrire** en un seul `spreadsheets.batchUpdate`, que Google applique entièrement ou pas du tout. Un transfert et ses frais sont toujours dans le même appel.
4. **Relire**. Un changement ne quitte la file que lorsque la relecture le montre dans Sheets.

La saisie est enregistrée sur l'appareil avant tout cela : il n'est pas nécessaire d'attendre la fin de l'envoi. Avec un changement à envoyer, une synchronisation demande trois allers-retours vers Google.

Elle se lance à la connexion, après une saisie, au retour d'Internet ou au premier plan, toutes les 5 minutes, et avec le bouton **Synchroniser**.

## Pas de doublons

- L'identifiant est créé avec le formulaire : valider deux fois donne une seule opération.
- Si la réponse de Google se perd, l'application **relit avant de réécrire**. Elle retrouve sa ligne et ne l'ajoute pas une seconde fois.
- Une occurrence récurrente a pour identifiant `occ-<modèle>-<mois>` et son premier paiement `pay-<prévision>-1`, identiques sur tous les appareils. La même échéance confirmée deux fois donne une seule dépense, ou un conflit si les montants diffèrent.

## Erreurs

| Situation | Comportement |
|---|---|
| Réseau, quota (429), panne Google (5xx) | Nouveaux essais espacés de 1, 2, 4… secondes plus une part aléatoire, en respectant `Retry-After`. Puis reprise automatique plus tard. |
| Session expirée ou accès révoqué | Arrêt, bouton **Se reconnecter**, file conservée. |
| Autre compte Google choisi | Refusé. Chaque couple compte + tableur a sa propre base locale. |

## Création du tableur

1. Une clé aléatoire est enregistrée sur l'appareil.
2. `files.create` (Drive) crée un tableur vide et privé portant cette clé dans `appProperties`.
3. Un seul `spreadsheets.batchUpdate` ajoute les sept onglets et leurs en-têtes : tout ou rien.
4. La mise en forme est facultative : son échec ne bloque rien.

Après une réponse perdue, une fermeture ou une session expirée, l'application cherche la clé avant de créer quoi que ce soit, puis reprend à l'étape manquante. Un tableur partagé est refusé.

Limite : si la recherche de Drive ne voit pas encore un fichier créé quelques secondes plus tôt, un second tableur vide reste possible.

## Conflits

L'écran **À vérifier** montre les deux versions et leurs différences. En attendant votre choix, rien n'est écrasé et l'application utilise sa version. Si Sheets change encore après votre choix, un nouveau conflit est signalé.

Un transfert et ses frais se résolvent ensemble. Un compte ou une catégorie encore utilisé ne peut pas disparaître : il se restaure, puis s'archive.

## Limites

Google Sheets ne propose ni verrou ni écriture conditionnelle. L'application ne garantit donc pas une cohérence parfaite en cas d'actions simultanées :

- **Téléphone et ordinateur au même instant.** Entre la lecture et l'écriture, un court intervalle existe. Si l'autre appareil modifie la **même ligne** pendant ce temps, la dernière écriture l'emporte dans Sheets. L'autre appareil verra ensuite un changement à importer.
- **Tri ou insertion de lignes pendant une synchronisation.** L'API écrit par numéro de ligne : une ligne peut alors être écrite au mauvais endroit et en recouvrir une autre. La relecture le détecte dans la plupart des cas (ligne disparue ou en double) et propose de restaurer depuis l'appareil. Une ligne tout juste ajoutée dans Sheets et jamais synchronisée ne pourrait être retrouvée que par l'historique des versions. **Évitez de trier le tableur pendant que l'application synchronise.**
- **Deux paiements partiels différents** saisis hors connexion sur deux appareils pour la même prévision prennent le même numéro : un conflit vous est présenté. Gardez l'un, puis ressaisissez l'autre.
- **Réponse très tardive de Google** : une ligne identique pourrait être ajoutée deux fois. Elle n'est comptée qu'une fois et signalée.
- **Application fermée** : aucune synchronisation.

En pratique : synchronisez un appareil avant de passer à l'autre.
