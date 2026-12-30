# Nexus — bot VendiAI

Ce dépôt **Nexus** héberge le bot **VendiAI 1.2.1** (studio marketing et assistant IA) récupéré depuis l’autre chat (archive `VendiAI-1.2.1-QR.bundle`, commit `cbc234d` du dépôt `VendaIA-`) et déployé sur Vercel via le projet `nexus` (production : branche `main`).

## VendiAI 1.2.1 — Studio marketing, assistant IA et registre privé

**Your Business. Your Voice. Your Growth.**

VendiAI transforme un brief produit en trois versions publicitaires adaptées à une plateforme (Facebook, Instagram, TikTok, WhatsApp ou LinkedIn). Le studio, le catalogue et l’historique fonctionnent ensemble avec une session Supabase et une intégration OpenAI côté serveur. L’[Assistant IA](docs/IA.md) propose aussi un plan marketing à partir d’une question et une recherche web avec citations. L’interface est disponible en français, anglais et arabe, avec mise en page RTL en arabe.

**Deux modes, sans simulation :** sans identifiants configurés, VendiAI ouvre un aperçu public. On peut parcourir l’interface, préparer un brief dans un onglet, changer de langue et prévisualiser une image, mais on ne peut ni ouvrir un compte, ni générer avec l’IA, ni enregistrer en base. Avec Supabase configuré, le studio et les bibliothèques nécessitent un compte vérifié. Avec OpenAI configuré également, le studio envoie de vraies demandes au modèle, dans les limites définies. Les paiements restent désactivés dans les deux modes.

## Lancer

Prérequis : **Node.js 22+** et npm. `nvm use` sélectionne la version recommandée si nvm est installé.

```sh
npm ci
npm run dev
# http://localhost:3000
```

Pour activer les services, suivre [le guide de déploiement et de validation](docs/DEPLOIEMENT.md), puis renseigner une copie de `.env.example` dans `.env.local` ou dans le coffre de variables de l’hébergeur. Ne pas committer ni transmettre ce fichier. Aucune clé n’est nécessaire pour ouvrir l’aperçu.

```sh
npm run build
npm start
```

Pour régénérer le fichier d’aperçu sans réseau, exécuter `npm run apercu:fichier` après la compilation. Ouvrir `VendiAI/Ouvrir VendiAI.html` dans le navigateur : le brief et les langues sont interactifs, mais aucun compte, stockage serveur ou appel IA n’est activé dans ce fichier.

La PWA, son service worker et le contrôle CSP par nonce se testent en production, sur HTTPS ou sur `localhost`. Le service worker ne met en cache que la page publique hors ligne ; les données de compte, images privées et réponses API ne sont pas mises en cache par le service worker. Le brouillon reste dans `sessionStorage` sur l’onglet, avec une clé distincte par identité et une action d’effacement. Il n’est pas synchronisé entre appareils.

### Valider Supabase sans compte cloud

Avec Docker local et Chromium installés :

```sh
npm run supabase:local   # vraie pile isolée, migration et collecteur e-mail
npm run build
npm run recette:locale   # deux comptes jetables, données privées, récupération
npm run supabase:stop
```

Pour une recette manuelle, `npm run dev:local` ouvre `http://127.0.0.1:3210` après démarrage de Supabase. Les e-mails arrivent dans Mailpit à `http://127.0.0.1:55324`, sans envoi externe. [Procédure et résultats de recette](docs/RECETTE.md).

### Construire l’image de déploiement

```sh
docker build -t vendiai:1.2.1 .
```

L’image exécute le serveur Next.js standalone sans droits root. La configuration de préproduction s’injecte à l’exécution, jamais pendant le build. Le [kit de préproduction HTTPS](docs/PREPRODUCTION.md) ajoute Docker Compose, Caddy et un contrôle de configuration au démarrage. Voir aussi [le guide de déploiement](docs/DEPLOIEMENT.md#1-domaine-et-serveur).

### Publier depuis GitHub et activer l’IA

Le [guide GitHub](docs/GITHUB.md) montre comment importer le **fichier Git `.bundle`** avec son historique et publier vers un dépôt privé, ou partir du ZIP des sources. Pour Vercel, le [guide d’activation Supabase et OpenAI](docs/VERCEL.md) précise les migrations, les URL de retour et les variables à saisir dans le coffre de production. Une fois le serveur et un compte de test configurés, la [recette IA](docs/IA.md#recette-réelle-une-demande-à-la-fois) vérifie chacun des trois modes et mesure le délai d’une demande. **GitHub Pages et le fichier hors ligne n’exécutent pas les API IA.**

## Ce qui est livré

| Phase | Résultat |
|---|---|
| 1 · Interface | Marque VendiAI, studio et espace de travail responsive, dont l’Assistant IA, formulaires et états vides |
| 2 · Parcours | Brouillon conservé pendant la navigation et le changement de langue, validation, retours d’action, guide et menu mobile |
| 3 · Comptes | E-mail et mot de passe, inscription avec confirmation, réinitialisation, Google et SMS à activer dans Supabase, déconnexion et profil |
| 4 · Données | Migration PostgreSQL, catalogue CRUD, images privées, réutilisation d’un produit, historique paginé et filtrable, copie, partage et suppression |
| 5 · IA | Trois variantes publicitaires avec garde-fous, plan d’action structuré et recherche citée via OpenAI Responses ; modèle configurable pour chaque mode et quotas partagés |
| 6 · Langues | FR, EN et AR (RTL) pour l’interface ; choix de langue séparé pour la publicité |
| 7 · Qualité et sécurité | Contrôles de schéma et de taille, session vérifiée, RLS, CSRF par origine, CSP, tests et politique de quotas |
| 8 · PWA | Manifeste, icônes, installation selon le navigateur et état hors ligne ; procédure de préparation Android, sans APK ni publication |

## Organisation

- `src/app/(workspace)/` : tableau de bord et écrans privés, rendus côté serveur ; `src/app/connexion/` : parcours d’accès ; `src/app/auth/` : retours de confirmation, récupération et OAuth.
- `src/app/api/` : mutateurs authentifiés et génération. Les erreurs ne renvoient pas les secrets ni les messages bruts des services.
- `src/lib/server/` : configuration, sessions, validation HTTP, accès aux données. Le rôle élevé n’est utilisé que pour réserver et clôturer une génération.
- `src/lib/ai/` : contrat `AdProvider`, adaptateur OpenAI et contrôles déterministes. Les règles du studio n’accèdent pas à un SDK fournisseur dans le navigateur.
- `src/lib/messages/` : dictionnaires typés. Pour ajouter une langue, étendre les codes du catalogue, les traductions, la direction, le contrat de génération et la contrainte de la base.
- `supabase/migrations/` : politiques RLS, plafonds par offre, historique d’usage et bucket privé. L’historique publicitaire et le catalogue restent associés à leur propriétaire.
- `public/` : illustration locale, ressources d’installation et service worker.

## Tarifs à tester · XAF

| Offre | Prix par mois | Crédits IA / mois | Annonces enregistrées | Produits |
|---|---:|---:|---:|---:|
| Gratuit | 0 FCFA | 10 | 20 | 8 |
| Premium | 2 000 FCFA | 100 | 250 | 100 |
| Business | 5 000 FCFA | 300 | 1 500 | 350 |

Une demande de génération, de réflexion ou de recherche réserve un crédit, même en cas de réponse rejetée ou de panne après réservation. La consommation mensuelle et le plafond quotidien de projet sont calculés en UTC. Un changement d’offre ne supprime pas les données existantes ; l’ajout est bloqué si les nouvelles limites sont dépassées. Aucun paiement, renouvellement ou changement d’offre en libre-service n’est activé. Voir le guide pour l’attribution manuelle et le contrat de future intégration.

## Tests

```sh
npm run typecheck
npm run test:unit
npx playwright install --with-deps chromium
npm run test:e2e
npm audit
```

Les tests de base utilisent un moteur PostgreSQL local (PGlite) avec les rôles et schémas minimaux de test, la vraie migration, et des identités isolées. Le contrat OpenAI et l’outil de recette sont testés avec des réponses **réservées aux tests**, jamais proposées comme moteur de l’application. Les tests Chromium couvrent les trois langues, la navigation, le brief local, les formulaires, le statut des services, la PWA et l’accessibilité automatisée. Le serveur de test local démarre sans services externes.

Pour reproduire l’étape navigateur du workflow GitHub, sans clés :

```sh
npm run build
npm run apercu:fichier
PLAYWRIGHT_PRODUCTION=1 npm run test:e2e
```

Cela utilise le build de production sur `127.0.0.1:3100` et vérifie aussi l’aperçu autonome hors ligne dans un iframe sandboxé. `npm run test:protection` vérifie séparément les refus de requêtes et la protection des routes (préalable : `npm run build`).

**VendiAI 1.2.1 — Sécurité.** Vérification des sessions en base, déconnexion globale, limiteur Auth et images privées sans lien signé côté application. Registre chiffré, compte propriétaire unique avec TOTP et réglages d’affichage. [Installation, activation et récupération](docs/SECURITE.md). Le registre reste verrouillé sans attribution manuelle et sans clé des données.

**Vérification locale de VendiAI 1.1.** Installation depuis une copie vierge, compilation, TypeScript, protection HTTP, 38 tests Chromium et tests unitaires de la base et du fournisseur sur des données de test. Le workflow a été vérifié avec `actionlint`. L’image Docker fonctionne sans utilisateur root ni secrets dans l’image. Cette recette locale n’utilise ni projet Supabase hébergé ni clé OpenAI réelle. Voir le [guide Vercel](docs/VERCEL.md) pour la vérification sur le site hébergé.

En aperçu local, le chargement à froid du tableau de bord a transféré environ 304 Ko (FR, bureau) et 450 Ko (AR, mobile), sans requête externe. Ces mesures ne remplacent pas une mesure sur le déploiement configuré.

Les comptes et le stockage ont été testés sur [Supabase local](docs/RECETTE.md), derrière [Caddy en HTTPS local](docs/PREPRODUCTION.md#4-reproduire-la-recette-https-sans-domaine-public). La migration de défense est installée sur le Supabase hébergé ; la version 1.2.1 et la recette avec comptes réels sur Vercel, le SMTP, Google/SMS et OpenAI restent à valider en ligne. [Checklist de mise en service](docs/DEPLOIEMENT.md#validation-avant-ouverture).
