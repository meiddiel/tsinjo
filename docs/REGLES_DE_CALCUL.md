# Règles de calcul

Tous les montants sont des entiers en ariary. Les dates sont celles d'Antananarivo, même si l'appareil est réglé sur un autre fuseau.

## Solde d'un compte

> solde initial + revenus − dépenses + transferts reçus − transferts émis

- **Le solde initial est l'argent présent au moment du relevé.** Les opérations **antérieures** à sa date sont déjà comprises dedans : elles ne changent pas le solde, mais comptent dans les totaux de leur mois.
- Les opérations **du jour du relevé et après** sont comptées. Ce jour-là, ne saisissez donc que ce qui s'est passé après le relevé.
- Une opération datée dans le futur n'entre dans le solde qu'à sa date.
- Le solde initial n'est jamais un revenu.
- Un compte archivé reste compté dans le total détenu.

## Mois

Revenus et dépenses dont la date tombe dans le mois. Transferts et soldes initiaux sont exclus ; les frais de transfert sont des dépenses.

## Prévisions

Une prévision ne modifie **aucun** solde. Seule la confirmation crée une opération réelle, reliée à la prévision.

- **Reste prévu** = estimation − paiements. Il vaut 0 si la prévision est soldée, annulée, ignorée ou en brouillon.
- **Soldée** : vous l'avez demandé et il existe au moins un paiement, ou les paiements atteignent l'estimation.
- **Écart** = payé − estimation. L'estimation n'est pas modifiée par le paiement.
- Supprimer un paiement rouvre la prévision. Modifier son montant recalcule le reste et l'écart.
- Les articles d'une liste de courses sont indicatifs et jamais comptés.

## Provisions

- **Provision active** = provision de départ − paiements, sans dépasser le reste prévu. Elle est libérée quand la prévision est soldée, annulée ou ignorée.
- Elle est affectée au compte envisagé, s'il est choisi.
- **Disponible non réservé** = solde réel − provisions actives. Les revenus attendus n'y entrent pas.

Exemple : 500 000 Ar détenus, 150 000 réservés pour des courses, donc 350 000 disponibles. Paiement final de 142 000 : solde 358 000, provision close, disponible 358 000.

## Solde prévisionnel

> solde réel + revenus attendus − dépenses restantes, jusqu'à la date choisie

Les échéances dépassées non confirmées sont incluses. Les provisions ne sont pas soustraites en plus : elles couvrent des dépenses déjà déduites.

## Récurrences

- Un jour 29, 30 ou 31 devient le dernier jour des mois plus courts.
- **Cette occurrence** : seule celle-ci change. **Toutes les suivantes** : le modèle change à partir de ce mois. Les échéances antérieures, payées, ou déjà modifiées une à une sont conservées.
- **Suspendre** : les échéances déjà dépassées restent à confirmer. **Reprendre** ne crée pas celles de la période de suspension.
- Modifier un modèle **directement dans Sheets** change aussi ses échéances passées jamais confirmées. Pour les préserver, passez par l'application.

## Budgets

Un budget s'applique à partir du mois choisi, jusqu'au suivant. Un montant de 0 l'arrête.

- **Reste** = budget − dépenses réalisées.
- **Reste après prévisions** = reste − dépenses encore prévues ce mois-ci. Les provisions ne sont pas comptées en plus.
