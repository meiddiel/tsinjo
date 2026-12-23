# Bilan des tests

État au 23 décembre 2026, version 1.0.0.

## Exécutés et réussis

### Unitaires et intégration — 93 tests (`npm test`)

Vitest, IndexedDB en mémoire et **simulateur** des API Google. L'horloge système est réglée sur Los Angeles pour vérifier que les dates suivent bien Antananarivo.

- montants, soldes, soldes initiaux, totaux mensuels, limites de mois ;
- transferts avec frais, modification, suppression ;
- budgets, budgets avec dépenses encore prévues ;
- prévisions sans effet sur les soldes, confirmation sans double comptage, écarts, provisions, paiements partiels, annulation, suppression d'un paiement ;
- fins de mois, fréquences, modification des occurrences suivantes, suspension et reprise ;
- persistance, migration IndexedDB, réponse perdue, quotas, coupures, saisie pendant l'envoi ;
- modifications directes dans Sheets : tri, ajout, lignes invalides, copiées ou disparues, colonnes déplacées ;
- conflits, deux appareils, renommages, échéance confirmée deux fois ;
- création du tableur : réussite, onglets, erreurs 400, 401, 403, 404, 429 et 5xx, réponse perdue, préparation interrompue, jeton expiré, reprise sans doublon, tableur partagé ;
- CSV : accents, guillemets, formules neutralisées.

### Navigateur — 16 tests (`npm run test:e2e`)

Chromium émulant un Pixel 7, sur le site **compilé** et servi comme GitHub Pages (sous-dossier, vrais 404). Google y est **simulé**.

- première utilisation, second appareil, saisie hors connexion, fermeture, réouverture, envoi ;
- exemples chiffrés du cahier des charges (transfert ; provision, avec un solde de départ différent) ;
- conflit, autorisation refusée, fenêtre fermée, session expirée, mauvais compte, changement de compte ;
- création refusée puis interrompue, détails techniques, reprise après rechargement ; synchronisation refusée sans perte ;
- aucun jeton dans le stockage, aucune réponse Google en cache ;
- rechargement de chaque écran, absence de débordement horizontal, manifeste, icônes, critères d'installation de Chromium ;
- mise à jour du service worker sans perte de données.

### Contrôles ponctuels, non automatisés

- **Vraie bibliothèque de connexion Google** : elle se charge avec la politique de sécurité du site, ouvre la vraie fenêtre, et sa fermeture est gérée. L'essai s'arrête là, faute d'identifiant client réel.
- **Format des requêtes Sheets** : conforme au document de découverte officiel de l'API v4 (noms et types des champs, valeurs énumérées).
- **Solidité des tests** : six règles sabotées une à une, toutes détectées.
- **Volume** : 20 000 opérations traitées sur la machine de développement. La mesure n'a pas été faite sur un téléphone.

## Restant à faire avec un vrai compte Google

Ces points ne sont **pas vérifiés**. Un simulateur ne prouve pas le comportement du vrai service.

- [x] Connexion réelle depuis `https://meiddiel.github.io` (constatée par l'utilisateur)
- [ ] Création du tableur (échouait avec un 403 dans la version 1.0.0 ; correction à valider) : sept onglets, listes déroulantes, colonnes grisées
- [ ] Une dépense apparaît dans Sheets ; un montant modifié dans Sheets revient dans l'application
- [ ] Ligne ajoutée à la main ; ligne supprimée ; « Supprimé = OUI »
- [ ] Reconnexion après expiration du jeton (environ une heure)
- [ ] Le second appareil voit le tableur existant dans la liste
- [ ] Copie de sauvegarde, puis réouverture de cette copie
- [ ] Google Picker, si vous l'activez

## Restant à faire sur GitHub et Android

- [x] Exécution des workflows et publication sur GitHub Pages
- [ ] Installation depuis Chrome sur un téléphone Android
- [ ] Mode avion sur l'application installée
- [ ] Ouverture d'un export CSV dans Excel
- [ ] Utilisation avec un lecteur d'écran (TalkBack)

Faites ces essais avec un tableur de test avant d'y mettre vos données réelles.
