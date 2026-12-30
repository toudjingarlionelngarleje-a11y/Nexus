# Activer Supabase et OpenAI sur Vercel

**Site :** [VendiAI](https://vendaia-inky.vercel.app) · **Projet Vercel :** `vendaia` · **Branche de production :** `main` du dépôt [`VendaIA-`](https://github.com/toudjingarlionelngarleje-a11y/VendaIA-).

Le studio, l’authentification Supabase et les trois modes OpenAI sont déjà implémentés. GitHub doit contenir les sources, les migrations et les **noms** des variables, jamais leurs valeurs secrètes. Une fois Supabase activé, le tableau de bord ne sera plus un aperçu public : un compte confirmé sera requis.

## 1. Préparer Supabase avant de brancher la production

1. Ouvrir un [projet Supabase dédié à VendiAI](https://supabase.com/dashboard/projects). Dans **SQL Editor**, lancer [la vérification en lecture seule](../supabase/checks/vercel-readiness.sql). Elle ne lit aucune donnée de compte.
2. **Base dédiée vierge (`tables_vendiai = 0`) :** ouvrir et exécuter [la migration principale](../supabase/migrations/20261118000100_vendiai.sql), puis [la migration Assistant](../supabase/migrations/20261118000200_vendiai_assistant.sql) dans une nouvelle requête. **VendiAI 1.0 déjà installé** (six tables, RLS et images privées actives, `migration_assistant = false`) : sauvegarder puis appliquer uniquement la seconde si elle manque. Si l’état est intermédiaire ou si le schéma est partagé avec un autre projet, ne rien écraser : faire vérifier le schéma et son historique. Ne pas réinitialiser la base. Ne pas appliquer les mêmes migrations deux fois si elles sont déjà enregistrées par la CLI.
3. Relancer la vérification : elle doit afficher **6** et **quatre valeurs `true`**. Garder RLS et le bucket `product-images` privé. Ce contrôle de structure ne remplace pas l’essai avec deux comptes.
4. Dans [Auth → URL Configuration](https://supabase.com/dashboard/project/_/auth/url-configuration), sélectionner le projet dédié, régler **Site URL** sur `https://vendaia-inky.vercel.app` et ajouter ces deux **Redirect URLs** exactes :

   ```text
   https://vendaia-inky.vercel.app/auth/callback
   https://vendaia-inky.vercel.app/auth/callback?flow=recovery
   ```

5. Activer le fournisseur e-mail et sa confirmation. Pour ouvrir les inscriptions à des adresses externes, configurer un [SMTP de production dans Supabase](https://supabase.com/docs/guides/auth/auth-smtp) et tester la livraison. Laisser Google et SMS désactivés tant que leurs fournisseurs ne sont pas configurés. Le fichier `supabase/config.toml` sert uniquement aux tests locaux.

## 2. Enregistrer les variables du projet Vercel

Ouvrir [Vercel → `vendaia` → Environment Variables](https://vercel.com/toudjingarlionelngarleje-a11y/vendaia/settings/environment-variables). Choisir **Production** seulement et vérifier cette liste sans supprimer les variables existantes. Le modèle [`.env.vercel.example`](../.env.vercel.example) ne contient aucune clé et n’est pas chargé automatiquement.

| Nom | Valeur ou origine | Type Vercel |
|---|---|---|
| `VENDIAI_SITE_URL` | `https://vendaia-inky.vercel.app` exactement | Config |
| `SUPABASE_URL` | **Project URL** HTTPS indiquée dans **Connect** sur Supabase (sans `/rest/v1`) | Config |
| `SUPABASE_PUBLISHABLE_KEY` | Clé **Publishable** `sb_publishable_…` du même projet, dans [Settings → API Keys](https://supabase.com/dashboard/project/_/settings/api-keys) | Config |
| `SUPABASE_SECRET_KEY` | Clé **Secret** `sb_secret_…` du même projet, réservée au serveur pour le limiteur Auth et les quotas IA | **Secret** |
| `VENDIAI_AUTH_RATE_REQUIRED` | `true` pour production, après la migration `vendiai_defense` | Config |
| `OPENAI_API_KEY` | Facultative. Clé d’un [projet OpenAI dédié](https://platform.openai.com/api-keys) ayant accès à l’API Responses et aux modèles voulus | **Secret** |
| `VENDIAI_AI_WEB_SEARCH` | `true` pour autoriser **Rechercher** après confirmation, `false` pour les deux modes sans web | Config |
| `VENDIAI_AI_DAILY_LIMIT` | `12` demandes/jour UTC pour tout le projet au démarrage | Config |
| `VENDIAI_AI_MAX_PARALLEL` | `1` demande à la fois pour tout le projet au démarrage | Config |

Sur le projet `vendaia`, si la clé a déjà été enregistrée comme `Open_Key` en variable **Sensitive** de Production, VendiAI 1.2.1 peut la lire côté serveur sans la déplacer ni la déchiffrer dans le tableau de bord. `OPENAI_API_KEY` reste le nom recommandé et est prioritaire. Aucune des deux valeurs n’est exposée au navigateur.

Ne pas transmettre les clés dans un message ou capter les valeurs dans une capture d’écran. Ne pas utiliser de préfixe `NEXT_PUBLIC_` pour les secrets. Ne jamais mettre la clé Supabase `Secret` dans le champ `SUPABASE_PUBLISHABLE_KEY`. Dans l’idéal, garder des clés et une base séparées des environnements Preview et Development.

L’accès à l’API OpenAI et sa facturation se gèrent dans le projet OpenAI ; un abonnement ChatGPT ne remplace pas une clé API. Les réglages de modèle `OPENAI_MODEL`, `OPENAI_REASONING_MODEL` et `OPENAI_SEARCH_MODEL` sont facultatifs (voir [Assistant IA](IA.md)). La recherche web peut être facturée en plus des jetons. Les plafonds de VendiAI limitent les demandes, pas directement les dépenses.

## 3. Publier et vérifier

1. Pour mettre à jour les sources, ajouter les fichiers du projet **à la racine du dépôt**, au niveau de `package.json` et `package-lock.json`, avec Git et sans écraser l’historique distant. Sur un dépôt qui ne contient que `VendiAI-1.1.bundle`, ne pas remplacer cette archive seule : l’installation Vercel actuelle en vérifie l’empreinte. Elle utilisera les sources directement dès que `package-lock.json` est présent à la racine. Ne pas ajouter de `.env` rempli, de `.next` ou de `node_modules`. Pour 1.2.1, suis également la [configuration sécurité](SECURITE.md) pour la migration de défense et le registre. Ces protections ne requièrent pas OpenAI.
2. Une fois la base et les variables prêtes, [déployer à nouveau en Production](https://vercel.com/toudjingarlionelngarleje-a11y/vendaia/deployments) depuis le commit `main` voulu. Enregistrer des variables ne modifie pas un déploiement déjà en ligne ; un nouveau déploiement est nécessaire. Contrôler le statut **Ready** et ouvrir le domaine stable ci-dessus, pas l’URL générée du déploiement.
3. Sans session, `https://vendaia-inky.vercel.app/` doit rediriger vers `/connexion`. Tester l’inscription et la confirmation, puis créer et supprimer un produit de test. Pour éviter la limite de taille des requêtes Vercel Function, utiliser une image de **4 Mio maximum** (même si l’interface générique indique 5 Mo). Tester l’isolement avec un second compte.
4. Avec un compte de test confirmé et un budget autorisé, tester [un appel réel à la fois](IA.md#recette-réelle-une-demande-à-la-fois) : Générer, puis Réfléchir, puis Rechercher. Vérifier les sources et le compteur. Si l’IA ne répond pas, vérifier le statut du projet OpenAI et ses droits/facturation ; ne pas imprimer les clés ou les prompts. En laissant `OPENAI_API_KEY` hors de Vercel, comptes et stockage peuvent être validés sans consommer d’API OpenAI.
