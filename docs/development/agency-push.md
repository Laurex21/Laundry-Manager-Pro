# Notifications de commandes en développement

`npm run dev:agency-push` démarre une agence Laurepressing fictive sur [cet ordinateur](http://127.0.0.1:5189/boutique?lng=fr). L’aperçu utilise une base en mémoire et une paire de clés de démonstration renouvelée au démarrage. Dans la cloche, activer cet appareil puis choisir **Tester la notification**. Pour un essai de commande, utiliser la [boutique de démonstration](http://127.0.0.1:5189/b/laurepressing) dans un autre onglet.

Pour une instance de développement partagée accessible depuis un téléphone, utiliser une origine HTTPS stable. Appliquer `migrations/20261201_agency_push.sql` à sa base de développement et configurer les variables serveur suivantes avant le démarrage.

| Variable | Valeur |
| --- | --- |
| XPRESSPRO_PUSH_PUBLIC_KEY | Clé publique VAPID de l’environnement |
| XPRESSPRO_PUSH_PRIVATE_KEY | Clé privée correspondante, conservée dans les secrets de l’environnement |
| XPRESSPRO_PUSH_SUBJECT | Adresse de contact au format mailto: ou URL HTTPS |

La commande locale `npx --no-install web-push generate-vapid-keys` génère la paire. Conserver la même paire pour les redémarrages de l’instance partagée. Le serveur traite les envois pendant son fonctionnement. Un nouveau test peut être demandé après 30 secondes.

L’activation associe ce navigateur à une agence et à la session qui l’a autorisée. Activer une autre agence sur le même navigateur transfère les notifications à cette agence. Après déconnexion ou expiration de la session, une nouvelle activation est nécessaire. Le mode « Compteur seul » et la sourdine demandent un envoi silencieux. L’appareil contrôle la présentation et le son des notifications système.

`npm run test:agency-push` vérifie la commande, la préparation chiffrée du message, la file d’envoi et le comportement du service worker avec des données fictives. Pour vérifier la livraison réelle, autoriser les notifications dans le navigateur, mettre l’application en arrière-plan, soumettre une nouvelle commande et ouvrir la bannière pour retrouver la demande.
