# Automatisations d’agence

Dans **Opérations → Automatisations**, le propriétaire et le responsable peuvent configurer une règle par type d’événement et par agence. La bibliothèque affiche uniquement les modèles compatibles avec la formule, les modules, les droits de l’utilisateur et l’activation de la boutique. Les autres employés consultent les règles de leurs modules et traitent les alertes selon leurs droits habituels.

## Mise en service

La migration additive `migrations/20261222_agency_automations.sql` dépend des agences existantes. Le centre de notifications et les relances doivent déjà disposer des migrations `20261103_customer_follow_ups`, `20261222_customer_reminder_time` et `20261222_notification_actions`. Appliquer la migration avant de publier la nouvelle version. Elle crée les paramètres et le journal sans modifier les commandes, les paiements ou les contacts. En son absence, les notifications habituelles restent disponibles et la nouvelle page indique que la mise à jour de la base est nécessaire.

## Fonctionnement

- Le centre et la cloche évaluent les règles quand ils actualisent les données. Un navigateur fermé ne déclenche aucun travail en arrière-plan. L’heure affichée dans l’historique correspond à la première détection de l’événement, qui peut être postérieure à l’échéance.
- Le premier paramétrage enregistre le fuseau du livre de trésorerie ou, à défaut, celui du navigateur. Vérifier le fuseau indiqué sous le déclencheur. Une heure facultative est interprétée dans ce fuseau.
- Les règles de retrait en attente, de solde impayé, d’abonnement, de retard, d’annulation et de reprise reprennent les alertes existantes lorsque les modules sont disponibles. Les nouveaux scénarios sont à activer dans la bibliothèque.
- Les tâches et les alertes restent internes. Un message client demande une validation dans Relations clients et un envoi manuel dans WhatsApp. Une ouverture de WhatsApp ou le classement d’une alerte ne constitue pas une preuve d’envoi.
- Une seule proposition de contact est présentée par client à la fois. Un refus bloque les relances. Un rappel programmé a priorité sur les propositions automatiques. Une mise en pause préserve les brouillons déjà détectés tant que le dossier reste éligible. Une réactivation réévalue les dossiers actuels.
- Le journal conserve les clés des événements, la version et le nom des règles. Les données de contact sont relues à partir des dossiers accessibles. La vue affiche les 200 exécutions les plus récentes ainsi que celles du jour et les dossiers en cours.

## Vérifications locales

Exécuter `npm run check`, `npm run test:automations`, `npm run test:notifications`, `npm run test:customer-follow-ups`, `npm run test:order-access-feedback` et `npm run build`. Les tests des règles utilisent PGlite et des agences fictives. Pour un contrôle visuel, vérifier la création en trois étapes, la pause, le filtrage du journal et la validation d’un brouillon sur ordinateur et mobile. Aucun envoi réel n’est nécessaire.
