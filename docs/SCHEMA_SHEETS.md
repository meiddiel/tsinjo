# Structure du tableur (schéma version 1)

Sept onglets. Leurs **noms** et les **titres de colonnes** ne doivent pas changer. Vous pouvez trier et déplacer les lignes, déplacer les colonnes, ou en ajouter à vous : elles sont ignorées et préservées.

Les colonnes grisées sont **techniques** : ne les modifiez pas. Sheets affiche un avertissement si vous essayez.

| Onglet | Colonnes modifiables | Colonnes techniques |
|---|---|---|
| **Opérations** | Date, Type, Montant (Ar), Catégorie, Compte, Compte destination, Note, Supprimé | Identifiant, Réf. catégorie, Réf. compte, Réf. destination, Lié au transfert, Réf. prévision, Créé le, Modifié le |
| **Prévisions** | Échéance, Libellé, Type, Montant estimé (Ar), Catégorie, Compte envisagé, Provision (Ar), État, Note, Articles | Identifiant, Réf. catégorie, Réf. compte, Réf. récurrence, Mois d'occurrence, Créé le, Modifié le |
| **Récurrences** | Libellé, Type, Montant habituel (Ar), Catégorie, Compte par défaut, Fréquence, Jour d'échéance, Date de début, Date de fin, État | Identifiant, Réf. catégorie, Réf. compte, Créé le, Modifié le |
| **Comptes** | Nom, Type, Solde initial (Ar), Date du solde initial, Archivé | Identifiant, Créé le, Modifié le |
| **Catégories** | Nom, Type, Archivé | Identifiant, Créé le, Modifié le |
| **Budgets** | Catégorie, À partir du mois, Budget mensuel (Ar) | Identifiant, Réf. catégorie, Créé le, Modifié le |
| **Paramètres** | aucune | application, version_schema, devise, fuseau, regle_solde_initial |

## Valeurs acceptées

- **Montants** : entiers sans décimales. `12000` et `12 000` sont acceptés ; `12,5` est signalé.
- **Dates** : dates Sheets, `AAAA-MM-JJ` ou `JJ/MM/AAAA`. **Mois** : `AAAA-MM`.
- **Type** : Dépense, Revenu, et Transfert pour les opérations.
- **Oui/non** : OUI ou NON ; vide vaut NON.
- **État d'une prévision** : Planifiée (ou vide), Brouillon, Soldée, Annulée, Ignorée.
- **État d'une récurrence** : Actif (ou vide), Suspendu, Archivé.
- **Articles** : un par ligne dans la cellule, `Riz : 90000`. Le montant est facultatif.

Accents et majuscules ne comptent pas pour les types, états, comptes et catégories.

## Modifier directement dans Sheets

| Geste | Effet à la synchronisation suivante |
|---|---|
| Changer une valeur | Importée. L'application compare le **contenu** : inutile de toucher à « Modifié le ». |
| Ajouter une ligne | Laissez les colonnes techniques vides : l'application attribue un identifiant puis importe la ligne. |
| Écrire OUI dans « Supprimé » | L'opération est supprimée partout. Videz la cellule pour la restaurer. |
| **Supprimer une ligne** | **Jamais appliqué automatiquement.** L'application demande : restaurer la ligne, ou confirmer sa disparition. |
| Copier-coller une ligne | La copie a le même identifiant : elle est ignorée et signalée. Effacez son « Identifiant » pour en faire une nouvelle ligne. |
| Renommer un compte ou une catégorie | Faites-le dans son onglet. Les libellés des autres onglets sont ensuite réécrits. |
| Saisir une valeur invalide | La ligne est signalée avec son numéro ; les autres sont importées. |

Pour un transfert avec frais, préférez l'application : ce sont deux lignes liées. Dans Sheets, supprimez ou modifiez les deux.

## Références

Chaque lien existe deux fois : un **nom** lisible, qui fait foi quand vous le modifiez, et un **identifiant** stable, qui permet de suivre les renommages. Aucun lien ne dépend d'un numéro de ligne.

Les paiements d'une prévision sont des lignes normales de l'onglet Opérations, avec « Réf. prévision ». Les occurrences récurrentes à venir n'apparaissent dans Prévisions qu'une fois confirmées, modifiées, ignorées ou figées par un changement du modèle.

## Suppressions

Les opérations supprimées restent dans le tableur, barrées et marquées OUI. C'est nécessaire pour prévenir les autres appareils. Vous pouvez effacer ces lignes de temps en temps, **après** avoir synchronisé tous vos appareils.

## Évolutions du schéma

`version_schema` protège vos données : une application plus ancienne que le tableur refuse de le modifier et demande une mise à jour.
