# VendiAI 1.2.1 — Recette avant lancement

**Validation locale.** Cette recette vérifie l’application sur une vraie pile Supabase locale, pas sur un projet hébergé. Elle ne nécessite ni compte cloud, ni agent d’envoi d’e-mails externe, ni clé OpenAI.

## Reproduire la recette

Prérequis : Node.js 22+, npm, un moteur Docker local et Playwright Chromium (Linux/macOS ; sous Windows, utiliser WSL avec Docker). Exécuter les commandes depuis la racine du projet, sur une machine de développement privée. Les ports `3210`, `55321`, `55322` et `55324` doivent être libres. Sur une machine peu dotée en mémoire, attendre la fin du build avant de lancer Chromium.

```sh
npm ci
npx playwright install --with-deps chromium
npm run supabase:local
npm run build                   # sans secrets de préproduction
npm run recette:locale
npm run supabase:stop           # conserve les volumes locaux
```

Pour tester le conteneur qui sera déployé, avec un moteur Docker Linux local :

```sh
docker build -t vendiai:1.2.1 .
npm run supabase:local
npm run recette:locale -- --docker
npm run supabase:stop
```

Le mode Docker de **recette** partage la boucle locale de l’hôte pour que l’application, le navigateur et les liens PKCE utilisent les mêmes origines ; il n’écoute que sur `127.0.0.1:3210`. Ne pas réutiliser ce mode de réseau pour le déploiement. Le [kit de préproduction](PREPRODUCTION.md) décrit aussi `npm run recette:https` pour vérifier le même parcours derrière Caddy avec un certificat local.

Pour une recette manuelle, remplacer `npm run recette:locale` par `npm run dev:local`. Ouvrir `http://127.0.0.1:3210` exactement, pas `localhost`, et lire le message de confirmation dans Mailpit (`http://127.0.0.1:55324`). Ouvrir le lien dans le navigateur qui a lancé l’inscription. Arrêter le serveur de développement avant de lancer la recette automatisée.

### Ce que les scripts font et ne font pas

- `supabase:local` prépare un pont Docker qui publie l’API, PostgreSQL et Mailpit sur `127.0.0.1`. `supabase/config.toml` définit le projet local `vendiai-recette`. Le démarrage applique les migrations locales en attente, même sur les volumes de recette conservés. La pile n’est pas liée à un projet hébergé. Ne jamais publier ces ports ni utiliser ses clés sur Internet.
- `recette:locale` lance une instance de production séparée et deux contextes Chromium. Elle utilise deux adresses jetables dans le collecteur local, puis supprime uniquement les comptes et messages créés pour le test. La clé privilégiée de la pile de recette (jamais une clé hébergée) sert au nettoyage et au limiteur Auth côté serveur. Le catalogue et les images utilisent uniquement la session utilisateur. Le plafond est testé sous concurrence avec des compteurs synthétiques ; aucun envoi massif de demandes Auth.
- Aucun appel IA réel, OAuth Google, SMS, paiement ou livraison d’e-mail externe n’est effectué. Aucune génération de démonstration ne remplace l’IA. Le test demande à l’API de génération de rester désactivée tant que la clé manque.

## Résultats locaux

La recette de VendiAI 1.2.1 a réussi avec l’image `vendiai:1.2.1` derrière Caddy en HTTPS (Supabase CLI 3.2.0, PostgreSQL 17.12). Après la recette, il ne restait **ni compte jetable, ni session, ni objet produit, ni message de test** dans cette pile dédiée.

| Parcours | Contrôle effectué |
|---|---|
| Accès et inscription | Redirection sans session ; pas d’accès privé après l’inscription et avant confirmation ; lien PKCE reçu par Mailpit ; session `HttpOnly` après confirmation. |
| Catalogue | Création, modification et rechargement d’un produit avec image ; WebP affiché via une route privée du site, sans lien signé ni cache ; reprise du nom/prix dans le studio ; suppression de la fiche et du fichier. |
| Cloisonnement | Second compte confirmé ; la fiche du premier est absente pour le second, qui ne peut ni la lire ni la supprimer. Vérification de la RLS directement via PostgREST et Storage. |
| Profil et récupération | Nom d’affichage persistant ; déconnexion et protection des pages privées ; récupération par e-mail et connexion avec le nouveau mot de passe. |
| Révocation et limites | Jeton rejeté par PostgREST et Storage après révocation ; déconnexion globale de deux sessions du même compte sans affecter l’autre compte ; budget partagé vérifié sous concurrence et réponse HTTP `429` avec `Retry-After`. |
| IA et historique | État vide de l’historique pour un compte neuf ; génération bloquée sans clé. Les quotas et la règle de sauvegarde après génération réussie sont couverts séparément par les tests PostgreSQL. |

L’image Linux tourne sans utilisateur root ni clé de service embarquée. Le build, TypeScript, les contrôles HTTP, **32 tests unitaires** et **38 tests Chromium** ont réussi. La recette propriétaire en HTTPS a vérifié le TOTP, le registre chiffré et le refus d’accès pour un autre compte. L’audit npm n’a signalé aucune vulnérabilité connue dans les dépendances d’exécution au moment du test ; ce résultat n’est pas un audit système ni une garantie.

**Toujours à valider sur le domaine HTTPS de préproduction :** Supabase hébergé, délivrabilité SMTP, Google et SMS avec les fournisseurs choisis, appels OpenAI à budget limité et sauvegarde d’une vraie génération en FR/EN/AR, installation PWA sur Android/iOS. Les paiements restent désactivés. Voir la [checklist d’ouverture](DEPLOIEMENT.md#validation-avant-ouverture).
