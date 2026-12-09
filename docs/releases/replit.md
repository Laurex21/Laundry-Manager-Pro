# Protections de publication sur Replit

Les téléchargements Android et le cadrage nom/logo ont été validés sur Tecno Spark 20 / Chrome et sur PC le 19 novembre 2026 (PR #89 et #90). Une publication provenant d'une ancienne branche les avait déjà remplacés. Le récapitulatif boutiques/personnel/coût et les attributions manuelles du superadmin (PR #88) sont également protégés.

## Protection permanente dans Replit

La variable **de production** `NODE_OPTIONS` doit conserver :

```
--require=./scripts/replit-release-anchor.cjs --require=./scripts/replit-superadmin-release-anchor.cjs --require=./scripts/replit-starter-release-anchor.cjs --require=./scripts/replit-team-invitation-anchor.cjs --require=./scripts/replit-phone-login-anchor.cjs --require=./scripts/replit-multicountry-payments-anchor.cjs --require=./scripts/replit-agency-receipt-anchor.cjs
```

Ce réglage vit dans Publishing → Adjust settings → Production app secrets, hors du dépôt. Préserver les autres options Node existantes. Une ancienne version sans l’un de ces fichiers échoue avant de démarrer, même si elle possède d'anciens scripts de compilation. Ne pas retirer cette option pour contourner un échec de publication. Les ancres ne font aucun accès Git ou réseau au démarrage du serveur.

Première installation : publier le code de protection, puis ajouter l'option et republier. Ainsi la version déjà en service contient le fichier lorsque le réglage est activé.

## Chaque publication

**Storefront :** une nouvelle validation explicite du propriétaire est requise
avant toute migration de production. Contrôler les trois verrous PostgreSQL et
le SQL réellement proposé par Replit selon
[`storefront-approval.md`](storefront-approval.md). Une ancienne autorisation de
publication, une fusion Git ou un test réussi ne vaut pas validation. Annuler
la publication si elle propose une migration storefront non validée.

1. Partir d'une révision revue et fusionnée de `origin/main`, avec l'historique Git complet (`git fetch --unshallow origin` si nécessaire). Préserver séparément le travail de développement non publié.
2. Lancer `npm run test:receipt-release`, `npm run test:superadmin-release`, `npm run test:starter-release` et `npm run build`. La compilation vérifie l'ascendance de PR #90, les empreintes des fichiers des reçus, les limites de résolution et les délais réseau. Elle s'arrête avant de remplacer `dist` si un contrôle échoue.
3. Publier cette révision précise. Ne jamais utiliser un ancien dossier de publication comme source sans le mettre à jour.
4. Vérifier `/build-manifest.json` en production : `commit` doit correspondre à la révision prévue et les versions de `receiptReleaseGuard`, `superadminReleaseGuard`, `starterBrandingReleaseGuard`, `teamInvitationReleaseGuard`, `phoneLoginReleaseGuard` et `multiCountryPaymentsReleaseGuard` doivent valoir `1`. Les journaux `Receipt release anchor active`, `Superadmin release anchor active` et `Starter branding release anchor active` confirment le chargement des protections au démarrage. Vérifier un PDF, l'arrêt de l'icône, le nom et le logo.

Le contrôle accepte aussi les branches récentes qui contiennent les correctifs. Il ne valide pas automatiquement leurs autres changements. Pour revenir sur un autre problème, faire un nouveau commit de revert au-dessus de la version protégée ; ne pas republier un ancien instantané.

## Protection de la facture par agence

Le contrôle de compilation exige le commit fusionné `94fc29194616d4ee71bc56cee2a64920156b3e4f` (PR #136). Le test des invitations d’équipe exécuté par la compilation couvre la facture au premier essai et le retrait d’accès. Le manifeste doit déclarer `agencyReceiptReleaseGuard` en version 1 pour ce même seuil et pour le commit compilé. Le préchargement de production refuse un manifeste sans ce contrôle et journalise `Agency receipt release anchor active` au démarrage.

Avant d’activer le réglage en production, exécuter `node --test scripts/agency-receipt-release.test.mjs`. Il utilise le vrai parent de la PR #136 dans un dossier temporaire et vérifie que Node bloque son démarrage avec la configuration de préchargement. Conserver ce réglage pour les futures publications.

## Faire évoluer les reçus

`scripts/receipt-release-lock.json` protège quatre fichiers de téléchargement. Une modification, même légitime, bloque la compilation jusqu'à sa validation. Après les tests automatisés et les essais PDF sur mobile et PC (reçu normal, abonné, avec logo et archive avec barre d'outils), mettre à jour **uniquement les empreintes concernées** dans une demande de revue. Le scénario visuel est dans `client/src/lib/receipt-export.browser-test.ts`. Ne pas régénérer les empreintes automatiquement pendant la compilation.

Cette protection vise les remplacements accidentels. Un administrateur peut volontairement la supprimer en changeant les réglages Replit ; les restaurations d'images déjà publiées doivent donc aussi respecter la version minimale protégée.

## Faire évoluer le superadmin

`scripts/superadmin-release-lock.json` protège le composant de récapitulatif/activation, le service d’attribution et le calcul partagé des capacités/coûts. Toute modification nécessite une validation explicite des empreintes en revue, après `npm run test:admin-capacity` et vérification visuelle. Les autres parties de la grande page superadmin restent modifiables ; le contrôle analyse son JSX pour empêcher la suppression ou la mise en commentaire du panneau de l’onglet Abonnement. La compilation vérifie aussi sa présence dans le bundle client et les routes/audits dans le serveur.

Les tests d’activation complète utilisent uniquement une base PGlite fictive, sans paiement ni compte réel. En production, vérifier le récapitulatif et une prévisualisation, puis annuler. Ne pas attribuer des droits supplémentaires à un client pour tester une publication.


## Vérifier le nom XpressPro sur Starter

Chaque compilation doit inclure la révision de la PR #102. Elle lance les tests sur la page Paramètres, les routes de lecture et de modification du nom, et les reçus de dépôt et de paiement aux formats A4 et thermique. Les scénarios couvrent aussi un ancien compte Starter, la première impression pendant le chargement et le retour de Pro à Starter avec un nom personnalisé déjà en cache. Les tests de Pro et Business vérifient que la personnalisation fonctionne toujours.

Après publication, vérifier que le manifeste et le journal de démarrage indiquent la même révision. Sur un compte Starter, ouvrir Paramètres et générer un reçu à partir d’une commande de test existante. Le nom affiché dans les deux cas doit être XpressPro, en lecture seule dans Paramètres.

## Vérifier les invitations d’équipe

La compilation exige la révision fusionnée de la PR #108, qui contient aussi la PR #107. Elle teste le formulaire des paramètres, le partage depuis la fenêtre de création et la liste des invitations en attente, l’acceptation en base de test et le parcours de démonstration. Le test compare le lien émis, le lien copié et les liens contenus dans les deux messages. Les contrôles utilisent des coordonnées fictives.

La commande `npm run test:team-invitation-release` vérifie qu’une ancienne branche, un formulaire qui impose le téléphone, un lien WhatsApp différent et un manifeste périmé bloquent la publication. Après publication, vérifier la version `1` et le commit de `teamInvitationReleaseGuard` dans `/build-manifest.json`, puis la ligne `Team invitation release anchor active` pour ce commit dans les journaux de démarrage. Pour l’essai manuel, ouvrir `/settings?demo=1`, sélectionner **Équipe** et comparer les deux aperçus avec le lien créé.

## Vérifier la connexion des comptes créés par téléphone

Avant chaque compilation, les tests ouvrent les formulaires propriétaire et personnel avec un numéro et avec un e-mail. Les routes de connexion ouvrent des sessions sur une base PostgreSQL isolée contenant des comptes historiques sans e-mail. Les scénarios couvrent le numéro camerounais local, les indicatifs internationaux, les anciens formats stockés, le mot de passe existant et les numéros ambigus.

La commande `npm run test:phone-login-release` vérifie le rejet d’une version antérieure à la PR #101 et de régressions sur les formulaires et la recherche de compte. Après publication, vérifier que `phoneLoginReleaseGuard` porte le commit publié et que le journal de démarrage contient `Phone login release anchor active` pour ce même commit. Sur `/auth` et `/staff-login`, vérifier que le champ accepte un numéro. Pour une connexion complète, utiliser un compte de test dédié.

## Paiements multi-pays des abonnements et formations

La compilation teste les deux parcours avec une configuration pawaPay fictive, plusieurs devises et des confirmations de paiement simulées. Les pays proposés aux clients dépendent toujours de la configuration du prestataire, des taux disponibles et des limites pour le montant choisi. Le contrôle utilise la révision fusionnée de la PR nº 123 comme référence. Le manifeste lie le résultat des tests à la révision Git et à l’empreinte SHA-256 du serveur compilé.

Conserver l’option de préchargement multi-pays dans les paramètres de production Replit. Au démarrage, vérifier la ligne `Multi-country payments release anchor active` et la correspondance de la révision avec le manifeste public. Le test `npm run test:multicountry-payments-release` reproduit une restriction au Cameroun sur chacun des parcours et un démarrage avec une ancienne version.
