# Contrôle et clôture de caisse

## Configuration

La migration `migrations/20270101_daily_cash_controls.sql` dépend des comptes Trésorerie. Les requêtes utilisent aussi les tables des prêts. Elle crée un journal par agence, sans recalculer les rapports précédents ni toucher aux soldes. Elle est indépendante du rapprochement mensuel expérimental.

Utiliser une agence active avec accès aux rapports et initialiser ses comptes dans Trésorerie. Le propriétaire peut ensuite attribuer le droit **Contrôle de caisse** à un profil personnalisé de cette agence. Les anciens profils ne le reçoivent pas automatiquement.

| Profil | Opérations accessibles |
| --- | --- |
| Opérateur ou profil sans le droit | Aucun relevé de caisse, même si le profil peut encaisser ou lire un rapport journalier |
| Consultation personnalisée | Soldes et flux groupés Espèces et Mobile Money de la journée, historique de ses propres relevés |
| Comptage personnalisé | Consultation, ouverture, saisie et transmission de ses propres comptages |
| Responsable | Accès de l’agence, attribution via Trésorerie, reprise d’un comptage, contrôle et renvoi motivé |
| Propriétaire | Droits du responsable et confirmation de la régularisation sur justificatif |

Une personne ne peut ni valider ni se renvoyer son comptage. Prévoir un second compte habilité pour le contrôle, y compris lorsque le propriétaire effectue le comptage.

## Procédure

1. Ouvrir **Pilotage → Trésorerie → Caisse** ou utiliser le raccourci du journal des paiements. Vérifier l’agence. Le bouton d’ouverture enregistre les soldes calculés à partir du journal existant. Il ne crée aucun apport.
2. Affecter les mouvements sans compte dans **Mouvements → À attribuer**. Les anciennes opérations non attribuées affectent aussi le fonds d’ouverture. Vérifier séparément les versements sur commandes annulées dans le journal des paiements.
3. Compter les espèces, saisir le solde Mobile Money et renseigner la référence du relevé en cas de solde ou d’activité. Le comptage par coupures est proposé pour XAF et XOF. Un brouillon explicite est conservé dans la session de l’onglet, pour l’agence, l’auteur et la version du relevé.
4. Expliquer tout écart sur chaque compte concerné et transmettre. Une seconde personne contrôle le relevé et peut demander un recomptage motivé. Toute décision conserve les versions précédentes.
5. Un écart accepté reste **À régulariser**. Après vérification de la correction dans les comptes, le propriétaire indique la référence de la pièce et confirme. Ce contrôle est manuel. L’application ne vérifie pas le justificatif auprès de la banque ou de l’opérateur Mobile Money et ne génère aucune écriture.
6. Le rapport journalier et le relevé sont reliés par agence et date. L’état du contrôle est affiché séparément de l’accusé de lecture. Les indicateurs historiques du rapport restent inchangés.

## Règles techniques

Le serveur utilise le fuseau du livre de trésorerie et le même ensemble de mouvements que le calcul des soldes. Chaque date locale correspond à une caisse par agence, toutes équipes confondues. Les transferts entre deux comptes contrôlés ont deux effets opposés. Les utilisations du crédit client ne sont pas de nouveaux encaissements.

Le serveur recalcule les montants à chaque action. La révision et l’empreinte des mouvements empêchent une validation sur des données périmées ou une double transmission. Un nouveau paiement après validation permet de soumettre un relevé complémentaire motivé. La clôture ne bloque pas les paiements ultérieurs. Les rapports d’une journée et leurs relevés peuvent donc évoluer séparément.

## Vérifications isolées

- `npm run test:site-treasury` vérifie le calcul, les autorisations, les révisions, les nouvelles opérations après clôture et les doubles envois dans PGlite.
- `npm run check` et `npm run build` contrôlent les types, la compilation et les vérifications de publication.
- Pour l’essai d’interface, utiliser une agence fictive, un employé personnalisé, un responsable et un propriétaire. Tester un écart, un renvoi, une seconde transmission, la validation puis la régularisation. Vérifier le retour depuis le rapport et l’absence de données de caisse pour le profil opérateur.
