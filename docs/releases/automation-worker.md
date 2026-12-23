# Contrôles des automatisations en arrière-plan

Les contrôles utilisent le même calcul que la vue Automatisations. Le traitement inscrit les événements dans le journal existant. Il ne marque aucune relance comme effectuée. La fiche et le message sont recalculés à partir des données actuelles lors de la consultation. Le personnel disposant du droit de contact valide chaque message WhatsApp dans XpressPro.

## Publication

1. Suivre [les protections de publication](replit.md). Vérifier le schéma réel et les trois protections de la boutique. Tester puis appliquer uniquement [la migration additive](../../migrations/20261223_automation_checks.sql) dans une transaction. Elle ajoute une table de suivi et son index sans recopier les données clients. Les migrations des notifications et des règles sont des prérequis.
2. Publier le serveur et l’interface avec leurs contrôles habituels. La route de contrôle est enregistrée uniquement dans le serveur de production. La tâche [GitHub Actions](../../.github/workflows/automation-check.yml) entre en service dès sa présence sur la branche principale si Actions est activé. Entre la fusion et la publication, les appels vers l’ancienne version peuvent échouer. Vérifier le manifeste avant le premier test manuel.
3. Dans GitHub Actions, lancer « XpressPro automation checks » sur main, puis attendre un passage programmé sans ouvrir XpressPro. Le dernier succès affiché dans la vue d’ensemble doit progresser, y compris en l’absence d’événement. Un rafraîchissement de l’interface ne change jamais cet horodatage. Comparer deux passages et vérifier l’absence de doublons dans le journal.
4. Vérifier les droits avec un responsable et un opérateur. Seuls les profils qui peuvent gérer les règles voient l’état du traitement. Vérifier qu'un brouillon exige une validation et qu'un numéro invalide bloque WhatsApp. Ne pas envoyer de message de test à un vrai client.

## Exploitation

Le serveur vérifie [l’identité OIDC](https://docs.github.com/en/actions/reference/security/oidc) signée par GitHub pour le dépôt et son propriétaire, la branche main, le chemin du workflow, l’audience et le type de déclenchement. La tâche peut uniquement demander un contrôle global. Elle ne reçoit ni données clients, ni accès à PostgreSQL. Un déplacement du dépôt, un changement de domaine ou un renommage du workflow nécessite de revoir ces paramètres.

Le [mode Autoscale](https://docs.replit.com/features/publishing/deployment-types) peut arrêter le serveur entre les visites. Chaque requête effectue le travail avant de répondre. La [planification GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) vise un passage toutes les cinq minutes. Des retards sont possibles. Sur un dépôt public, GitHub désactive la planification après 60 jours sans activité du dépôt. Dans ce cas, réactiver le workflow dans Actions. Configurer les alertes d’échec du dépôt et surveiller le dernier succès. Après 20 minutes, le tableau de bord signale un retard.

Chaque transaction verrouille une agence et traite les plus anciennes échéances en premier. Le délai minimal entre deux tentatives est de quatre minutes. Les contrôles reprennent les situations encore éligibles au moment du passage. Ils ne reconstituent pas les événements disparus entre deux passages. La clé unique par agence et événement empêche une seconde inscription quand le navigateur et le serveur détectent le même rappel. Le fuseau d’une règle enregistrée prévaut, suivi du livre de trésorerie, du compte SaaS, puis d’Africa/Douala. Les essais SaaS ne sont jamais ouverts par la tâche.

Le code HTTP 204 indique un passage terminé et 202 demande le traitement du lot suivant. Un échec renvoie 503 et apparaît dans Actions. Consulter les journaux Replit filtrés sur [automations]. La requête suivante permet un diagnostic sans données clients.

```sql
SELECT site_id, attempted_at, succeeded_at, outcome
FROM public.agency_automation_checks
ORDER BY attempted_at NULLS FIRST, site_id;
```

Pour arrêter les contrôles, désactiver le workflow et, si nécessaire, définir XPRESSPRO_AUTOMATIONS_PAUSED=true côté serveur. Lorsque la maintenance générale est suspendue, les contrôles sont arrêtés par défaut. Pour activer uniquement les contrôles des agences, définir `XPRESSPRO_AGENCY_CHECKS_ENABLED=true` dans les paramètres de production Replit. Les demandes signées restent obligatoires. Le réglage `XPRESSPRO_AUTOMATIONS_PAUSED=true` reste prioritaire. Conserver la suspension des autres tâches, y compris facturation et fidélité. L’interface conserve le calcul à la demande. Pour reprendre, retirer la suspension et réactiver la planification. Conserver le journal et la table de suivi en cas de retour à la version précédente.
