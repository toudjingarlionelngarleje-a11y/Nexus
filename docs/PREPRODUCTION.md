# VendiAI — Préproduction HTTPS

Ce kit prépare un déploiement réel sur une VM Linux avec **Docker Compose et Caddy**, mais ne crée ni serveur, ni DNS, ni compte hébergé. Utiliser un sous-domaine et un projet Supabase réservés aux tests. Ne pas réutiliser la base de production ni y importer des données de clients.

## 1. Ce qu’il faut préparer

- Un sous-domaine de test dont tu contrôles la zone DNS, et une VM avec une adresse publique stable, Docker récent et le plugin Compose v2. Le sous-domaine doit pointer vers la VM ; n’ajouter un enregistrement AAAA que si l’IPv6 est correctement routée. Laisser les ports TCP **80 et 443** disponibles et accessibles pour l’émission du certificat et le trafic web. Cette configuration suppose que Caddy reçoit directement les connexions. S’il y a un CDN ou un autre proxy en amont, revoir la chaîne d’adresses de confiance et les limites de requêtes avant d’ouvrir l’accès.
- Un [projet Supabase hébergé séparé](DEPLOIEMENT.md#2-supabase--données-et-comptes), avec les migrations VendiAI appliquées dans l’ordre et la confirmation e-mail activée. Renseigner la Site URL et les deux retours exacts : `https://<sous-domaine>/auth/callback` et `https://<sous-domaine>/auth/callback?flow=recovery`. Préparer le SMTP avec un domaine d’envoi vérifié. Google et téléphone restent désactivés au premier démarrage.
- Un accès limité aux testeurs. Le `noindex` ne protège pas les pages : si le site ne doit pas être accessible à tous, filtrer l’accès au niveau de l’infrastructure ou limiter les inscriptions dans Supabase. Le kit n’ajoute pas de passerelle d’accès privée.

## 2. Démarrage sur la VM

Depuis le dossier `VendiAI` extrait, créer le fichier de configuration serveur. Ne jamais versionner ni envoyer ce fichier. L’image est construite sans lui ; seuls les services qui en ont besoin reçoivent leurs variables à l’exécution.

```sh
umask 077
[ -f .env.preproduction ] || cp .env.preproduction.example .env.preproduction
chmod 600 .env.preproduction
# Éditer ce fichier sur la VM : VENDIAI_HOST, SUPABASE_URL et SUPABASE_PUBLISHABLE_KEY.
```

`VENDIAI_HOST` ne contient ni `https://`, ni port, ni chemin. `SUPABASE_URL` est l’origine HTTPS du projet hébergé. Saisir la clé **publishable** (ou `anon`) dans `SUPABASE_PUBLISHABLE_KEY`, pas la clé privilégiée. Laisser `OPENAI_API_KEY` et `SUPABASE_SECRET_KEY` vides pour la première validation.

```sh
# Optionnel si Node 22 est installé sur l’hôte : vérification hors ligne, sans afficher les valeurs.
node --env-file=.env.preproduction deploy/preflight.mjs

# Docker est suffisant pour la suite. Utiliser -q pour ne pas imprimer les variables résolues.
docker compose -f compose.preproduction.yaml --env-file .env.preproduction config -q
docker compose -f compose.preproduction.yaml --env-file .env.preproduction up -d --build --wait --wait-timeout 180
docker compose -f compose.preproduction.yaml --env-file .env.preproduction ps
```

Le conteneur Next.js **refuse de démarrer** si la configuration de préproduction est absente, incohérente ou contient une clé Supabase du mauvais type. Il ne revient pas silencieusement au mode aperçu. Caddy démarre après le contrôle de disponibilité du serveur Next et demande son certificat public si le DNS et le réseau le permettent. Seuls les ports de Caddy sont publiés ; le serveur applicatif est joignable sur le réseau interne de Compose. Le proxy redirige HTTP vers HTTPS et laisse passer les images jusqu’à la limite de l’application (5 Mio par image). Les logs fournis ne doivent pas être remplacés par des logs d’accès bruts qui incluraient les liens de connexion ou de récupération.

**Contrôle au démarrage ≠ validation des fournisseurs.** Il contrôle le format et la cohérence des variables, puis le healthcheck vérifie que Next sert son manifeste. Cela ne prouve pas que les clés sont valides, que la migration a été appliquée ou que le certificat public a été émis. Un opérateur ayant accès à Docker peut lire les variables de conteneur ; limiter cet accès et ne jamais publier la sortie de `docker compose config` sans `-q`. Les variables déjà exportées dans le shell peuvent prendre le pas sur le fichier : lancer depuis un environnement dédié, sans variables de production. Le `Caddyfile`, qui ne contient pas de secret, doit rester lisible par le conteneur ; seuls les fichiers de secrets doivent être privés.

## 3. Vérifier avant d’inviter les utilisateurs

1. Ouvrir le domaine HTTPS directement : certificat public valide, redirection HTTP → HTTPS, formulaire de connexion et ressources PWA chargées. La racine doit rediriger un visiteur non connecté, pas afficher l’aperçu.
2. Confirmer deux comptes jetables via **le vrai SMTP** ; tester récupération, déconnexion, profil, produit et image privée, réutilisation dans le studio et séparation des deux comptes. Ensuite seulement activer et vérifier Google ou téléphone si ces canaux sont retenus. Vérifier délais, coûts et destinations SMS, dont `+235` si nécessaire.
3. Pour vérifier l’IA, configurer un projet OpenAI de test et un budget approuvé, renseigner les **deux** clés `OPENAI_API_KEY` et `SUPABASE_SECRET_KEY`, garder d’abord les plafonds modestes du fichier exemple (12 tentatives/jour, 1 appel parallèle). Relancer Compose et suivre la [recette des trois modes](IA.md#recette-réelle-une-demande-à-la-fois) : génération, réflexion et recherche web sourcée. Tester aussi les langues (FR, EN, AR) et l’historique publicitaire. Le plafond d’appels n’est pas un plafond de facturation. Ne pas activer les paiements pour cette recette.
4. Tester l’installation PWA sur un téléphone Android et un iPhone, le RTL, le retour en ligne et l’absence de données privées dans les caches. Voir aussi la [checklist d’ouverture](DEPLOIEMENT.md#validation-avant-ouverture).

Pour arrêter, utiliser `docker compose -f compose.preproduction.yaml --env-file .env.preproduction down` **sans** `-v` : les volumes Caddy (dont les certificats) sont conservés, les données sont chez Supabase. Conserver l’image précédemment validée et un point de restauration de la base avant de pousser une nouvelle version. Un retour d’image n’annule pas une migration PostgreSQL.

## 4. Reproduire la recette HTTPS sans domaine public

Sur **Linux** : Docker local, Node 22, Playwright Chromium et `certutil` (paquet `libnss3-tools` sur Debian/Ubuntu). Télécharger l’image Caddy épinglée utilisée par le kit, construire VendiAI et lancer la pile locale. Conserver les ports de recette sur `127.0.0.1` : `3210`, `3380`, `3443`, `55321`, `55322`, `55324`.

```sh
npm ci
npx playwright install --with-deps chromium
docker pull caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
docker build -t vendiai:1.2.1 .
npm run supabase:local
npm run recette:https
npm run supabase:stop
```

Si une pile locale d’une version précédente tourne déjà, l’arrêter avant de la redémarrer pour charger les nouveaux retours HTTPS. La recette utilise Caddy et son autorité locale jetable ; le certificat est ajouté uniquement à un profil Chromium temporaire et au processus Node de test, sans désactiver les contrôles TLS. L’application est testée en HTTPS ; Supabase et Mailpit restent sur leurs ports HTTP de boucle locale. Aucun appel à OpenAI, SMS, e-mail externe ni paiement n’a été déclenché.

### Vérification locale de la version 1.1

La seconde migration a été appliquée à une pile Supabase/PostgreSQL locale existante, sans réinitialiser la base. L’image `vendiai:1.1.0` a passé `npm run recette:https` derrière Caddy et son certificat local : compte confirmé, catalogue privé, accès à l’Assistant IA pour le compte connecté, refus des appels IA non configurés, récupération et nettoyage. Les 38 tests Chromium, 24 tests unitaires et les contrôles de protection HTTP sont passés localement. Ce n’est pas une recette fournisseur : aucune recherche réelle, génération OpenAI, mise en ligne ou mesure de performance OpenAI n’a été effectuée.

### Résultats historiques de la version 1.0 — 18 novembre 2026

- **Caddy et Supabase local :** redirection HTTP → HTTPS, certificat contrôlé, HSTS, CSP, pas de cache privé ; confirmation et récupération PKCE avec les cookies de session `Secure`, `HttpOnly`, `SameSite=Lax`. Deux comptes testés (cloisonnement PostgREST/Storage). Un PNG de **4,7 Mio** a traversé le proxy, puis a été converti et servi en WebP par URL signée. Comptes, fichiers et e-mails de recette supprimés.
- **Compose (certificat local uniquement) :** rejet d’une clé mal formée avant le lancement de Next, sans afficher sa valeur ; démarrage non-root avec healthcheck positif et sans port Next publié ; accès via Caddy sur le réseau interne. En provoquant une erreur proxy locale, le paramètre de callback utilisé comme marqueur n’est pas apparu dans les logs.
- **Non-régression :** 35/35 tests Chromium sur l’image en mode aperçu, 12/12 tests unitaires (dont 5 pour le contrôle de configuration), compilation, protection HTTP et contrôle TypeScript réussis. `npm audit` ne signalait aucune vulnérabilité connue des dépendances npm lors de la recette.

**Pas de déploiement hébergé validé.** L’émission d’un certificat public, le projet Supabase hébergé, le SMTP, Google, SMS et OpenAI restent à tester sur le domaine retenu.
