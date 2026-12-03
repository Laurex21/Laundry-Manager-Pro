# Codes promo Xpress Consulting

Le superadmin dispose d’un onglet **Codes promo formations** pour créer, activer
ou désactiver des codes. Les offres peuvent être sélectionnées séparément :
formation, accompagnement standard, consultation, plan de lancement.

Un code propose une réduction entière de 1 à 99 % ou un montant entier en FCFA,
strictement inférieur au prix de chacune des offres choisies. La réduction en
pourcentage est arrondie au FCFA inférieur. Les codes sont normalisés en
majuscules, limités à 3–32 caractères et uniques par environnement. Le tarif et
les offres d’un code sont immuables après création ; créer un autre code pour
changer ces paramètres. Il n’y a ni cumul, ni achat gratuit, ni expiration
automatique dans cette version.

L’acheteur saisit et applique le code dans le récapitulatif avant Mobile Money.
Le serveur recalcule le prix, vérifie l’offre et l’activation, puis réserve le
montant avant l’appel pawaPay. Les conversions internationales partent du prix
réduit. Le navigateur ne fournit jamais le prix faisant foi. Son montant attendu
sert uniquement à refuser une différence avec le récapitulatif déjà affiché.

La désactivation empêche de nouvelles réservations avec le code. Les liens
déjà créés restent valables au tarif annoncé jusqu’à leur expiration côté
pawaPay (durée demandée : 15 minutes). Un paiement en attente ne change pas de
code ; il est repris avec son identifiant et ses montants sauvegardés. Une réponse
réseau incertaine ne crée pas un second achat. Seule une confirmation pawaPay
correspondant au pays, à la devise et au montant sauvegardés ouvre l’accès.

Les achats affichent le code, le tarif initial, la réduction et le montant payé.
Les créations et activations sont enregistrées dans `consulting_promo_events`
avec auteur et version, atomiquement avec la modification. Les modifications
concurrentes depuis un ancien écran sont refusées. Les routes d’administration
utilisent l’authentification MFA du superadmin, la protection d’origine et une
limitation de requêtes. Les codes ne sont pas ceux des abonnements SaaS.

## Migration et publication

Appliquer uniquement `migrations/20261203_consulting_promos.sql`, après sauvegarde
et revue de la cible, avant la nouvelle application. Aucune migration automatique
au démarrage, aucun `db:push`. Le SQL crée les tables des codes et de leur journal,
et complète les tables d’achat Consulting présentes dans la base. Il ne modifie
ni les achats/accès existants, ni les abonnements, ni les boutiques Storefront.
Il ne crée aucun code de démonstration.

Les anciens montants sont conservés et recopiés comme tarifs initiaux. La
colonne du tarif initial reste nullable pour que l’ancienne application puisse
terminer ses écritures pendant la bascule. Le nouveau code sauvegarde toujours
le détail complet ; les lectures utilisent le montant historique en repli. Les
contraintes imposent un paiement positif et un total cohérent avec la réduction.
La migration peut être rejouée, notamment après la création de tables sandbox.

Préserver toutes les protections de publication décrites dans
`docs/releases/replit.md`. Vérifier les différences de schéma réelles entre
développement et production. Ne pas profiter de cette publication pour migrer
d’autres fonctionnalités. En cas de retour au code précédent, conserver les
colonnes et les tarifs réduits déjà réservés ; ne pas réinstaller les anciennes
contraintes de prix fixe sur ces achats.

## Vérifications

`npm run test:consulting-promos` utilise PostgreSQL PGlite, des utilisateurs fictifs
et un prestataire simulé. Il couvre création/activation, autorisations/origine,
isolation sandbox/live, prix falsifié, désactivation entre devis et réservation,
achats concurrents, réponses perdues, confirmation dans une autre devise, refus
des montants erronés, historique, échec atomique du journal et anciens achats.

Compléter avec les tests Consulting existants, `npm run check` et `npm run build`.
Vérifier sur mobile et ordinateur le code appliqué, le total réduit, un code
refusé, la suppression du code et le bouton de reprise d’un paiement en attente.
