# Déployer et valider VendiAI

## 1. Domaine et serveur

Pour publier le code, lancer les tests GitHub Actions et préparer une image GHCR, suivre [le guide GitHub](GITHUB.md). Ni le dépôt ni le registre de conteneurs ne font tourner le site.

Pour un sous-domaine de test sur une VM Linux, commencer par le [kit de préproduction Docker Compose et Caddy](PREPRODUCTION.md), qui assure le HTTPS. Pour un hébergement qui le gère déjà :

- **Node :** installer Node 22+, exécuter `npm ci`, `npm run build`, puis `npm start`.
- **Conteneur :** `docker build -t vendiai:1.1.0 .`, puis démarrer l’image non-root avec le coffre de variables de l’hébergeur. Sur une VM avec un proxy installé sur l’hôte, publier uniquement `127.0.0.1:3000:3000`, pas un port public pour l’application. Sans Compose, utiliser aussi la [vérification de configuration](PREPRODUCTION.md#2-démarrage-sur-la-vm) avant le démarrage pour éviter de servir un aperçu non configuré.

Le proxy doit réécrire les en-têtes d’adresse client (et limiter les requêtes d’authentification) et permettre l’envoi multipart de 5 Mio plus une petite enveloppe. Si l’hébergeur limite ses fonctions à 4,5 Mo, choisir un serveur Node dont la limite est suffisante. Prévoir jusqu’à 75 secondes côté route et un timeout HTTP d’au moins 80 secondes côté proxy pour l’assistant. Le dossier `.next` est une sortie de build, pas une partie de l’archive source.

Configurer `VENDIAI_SITE_URL` avec **l’origine exacte de l’application**, p. ex. `https://studio.votre-domaine.tld`, sans chemin. En local, `http://localhost:3000` est autorisé ; accéder au site avec le même nom et port. Toute requête d’écriture depuis une autre origine reçoit 403. Les sessions utilisent des cookies `HttpOnly`, `SameSite=Lax` et `Secure` en HTTPS ; ouvrez l’application directement, pas dans une iframe tierce, pour la connexion. `VENDIAI_ALLOW_EMBED` n’est à utiliser que pour un aperçu de confiance. Le mode production avec clés refuse par défaut l’intégration par des sites tiers.

## 2. Supabase : données et comptes

`supabase/config.toml` sert seulement à la recette locale. Ne jamais utiliser Mailpit, les clés locales ou les URL de boucle locale sur le site de préproduction.

1. Créer un projet Supabase de **préproduction**. Sur une base vierge, appliquer dans l’ordre `supabase/migrations/20261118000100_vendiai.sql` puis `supabase/migrations/20261118000200_vendiai_assistant.sql`. Sur une base VendiAI 1.0, sauvegarder la base et appliquer **seulement la seconde migration** si elle manque. Utiliser l’éditeur SQL en tant que propriétaire, ou `supabase db push` sur un projet explicitement lié et dont l’historique de migrations est suivi par la CLI. Ne jamais réexécuter une migration déjà appliquée ni réinitialiser la base hébergée. Conserver RLS active et le bucket `product-images` privé.
2. Fournir `SUPABASE_URL` et `SUPABASE_PUBLISHABLE_KEY` (clé `sb_publishable_…` ou ancienne `anon`, jamais `service_role` dans ce champ). Ne pas exposer de secret avec un préfixe `NEXT_PUBLIC_`.
3. Dans Auth → URL Configuration, régler **Site URL** sur `VENDIAI_SITE_URL`. Ajouter les URL de retour exactes `https://studio.votre-domaine.tld/auth/callback` et `https://studio.votre-domaine.tld/auth/callback?flow=recovery`. Ajouter leurs équivalents locaux seulement au projet de test. Le retour OAuth/PKCE ou e-mail échange le code contre une session et ne suit pas de redirection arbitraire.
4. Vérifier que la confirmation e-mail et le fournisseur e-mail sont activés. Régler la longueur minimale de mot de passe à au moins 10 caractères dans Supabase et configurer un SMTP de production, son domaine d’envoi et ses limites. Avec les liens PKCE par défaut, ouvrir le lien dans le navigateur où le parcours a été commencé. Pour une confirmation inter-navigateurs, configurer les modèles Supabase pour pointer vers `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (inscription) ou `…&type=recovery` (réinitialisation). Ne pas journaliser les query strings des liens jetables.
5. **Google** : enregistrer le callback OAuth indiqué par Supabase (généralement `https://<ref>.supabase.co/auth/v1/callback`) dans le client Google, régler l’écran de consentement et renseigner le client ID/secret dans Supabase. Ensuite seulement, `VENDIAI_AUTH_GOOGLE=true`.
6. **Téléphone** : configurer un prestataire SMS compatible, vérifier les destinations (y compris `+235` si besoin), la longueur OTP de six chiffres, l’anti-abus et les limites natives Supabase. Ensuite seulement, `VENDIAI_AUTH_PHONE=true`. Les limites Auth de Supabase restent à activer : la limite locale de VendiAI est complémentaire et n’est pas distribuée entre réplicas.

Les produits, l’historique et le nom affiché sont lus/écrits avec la session de l’utilisateur ; la clé privilégiée n’intervient pas dans ces opérations. Changer d’adresse e-mail ou de numéro n’est pas une édition de profil : ce sont des opérations de sécurité Supabase à traiter séparément. Une image est vérifiée et convertie en WebP (jusqu’à 1 024 px sur le plus grand côté), puis consultée avec une URL signée de 15 minutes. Les téléversements sont limités au plafond de produits de l’offre, plus trois emplacements transitoires pour les remplacements. Après suppression ou remplacement, le nettoyage du fichier est tenté ; une procédure d’exploitation peut rapprocher les objets orphelins en cas d’échec réseau.

## 3. Assistant IA, recherche et coûts

Suivre [Assistant IA](IA.md) pour activer les modes **Générer**, **Réfléchir** et **Rechercher**. Les clés `OPENAI_API_KEY` et `SUPABASE_SECRET_KEY` restent uniquement sur le serveur. Activer la recherche explicitement avec `VENDIAI_AI_WEB_SEARCH=true`, ou garder `false` pour les deux modes sans web. Vérifier l’accès aux modèles du projet OpenAI et surveiller le coût de la recherche, en plus des jetons. Les limites mensuelles, journalières et de concurrence sont communes à tous les modes. Une mauvaise clé ou une réponse rejetée provoque une erreur, jamais un texte de démonstration.


## 4. Abonnements et paiements futurs

La source des droits est `public.subscriptions` et `public.plan_limits`, pas le navigateur. Tant qu’aucun paiement n’est intégré, un administrateur de préproduction peut attribuer une offre après décision explicite, par exemple depuis l’éditeur SQL, avec l’UUID du compte réellement créé :

```sql
insert into public.subscriptions(user_id, plan, status, provider)
values ('<UUID du compte>'::uuid, 'premium', 'active', 'manual')
on conflict (user_id) do update set plan = excluded.plan,
  status = excluded.status, provider = excluded.provider,
  provider_reference = null, active_until = null;
```

Pour l’intégration future, utiliser un adaptateur serveur par moyen de paiement avec montant/devise issus du plan côté serveur (p. ex. paiement international et mobile money adaptés aux pays ouverts). L’événement de paiement devra être authentifié par signature, daté, journalisé de façon idempotente et rattaché à un compte et un produit tarifaire connu avant de modifier l’offre dans une transaction. Ne jamais activer des droits depuis un simple retour de navigateur. Prévoir événements d’expiration et remboursement, validation des tarifs et essais en bac à sable avant toute facturation. Aucun endpoint de checkout public n’est exposé actuellement.

## Validation avant ouverture

La [recette locale](RECETTE.md) ne remplace pas les vérifications suivantes sur le domaine et les fournisseurs de préproduction :

- Tester avec **deux comptes réels de préproduction** : inscription/confirmation e-mail, connexion, réinitialisation, déconnexion, changement du nom, OAuth Google et SMS si activés. Vérifier qu’un visiteur sans session est redirigé.
- Ajouter et modifier un produit avec une image réelle, vérifier un rechargement et l’isolement entre les deux comptes, utiliser la fiche comme brief, supprimer la fiche, puis vérifier que l’annonce sauvegardée reste dans l’historique.
- Avec un petit plafond de test et une vraie clé OpenAI, générer en FR, EN et AR pour plusieurs réseaux, vérifier les trois versions et la sauvegarde, le filtre, la copie, le partage et la suppression. Tester les erreurs fournisseur et un dépassement de quota dans un environnement dédié. Vérifier aussi les plans d’action et l’ouverture des sources du mode Recherche. Contrôler les affirmations commerciales avant de publier.
- Tester depuis un téléphone Android et iOS sur HTTPS : lecture RTL, boutons, presse-papiers, installation, retour en ligne et absence de pages privées dans les caches du service worker. Les tests automatisés axe aident, sans remplacer l’examen sur appareils et lecteurs d’écran.
- Vérifier e-mails/SMS et coûts, redirections, secrets, limites du proxy, sauvegarde/restauration, rétention des données, politique de confidentialité et conditions pour les marchés ouverts. Surveiller erreurs, quotas et latence sans journaliser les prompts et identifiants.

## Préparation Android

La PWA s’installe dans les navigateurs compatibles après hébergement HTTPS. Depuis Chrome Android, utiliser le menu « Installer » ou l’action visible dans VendiAI → Paramètres. Pour une distribution Play Store, préparer une Trusted Web Activity avec Bubblewrap à partir de `https://<domaine>/manifest.webmanifest`. Choisir un identifiant de package pérenne, signer l’application, publier `/.well-known/assetlinks.json` avec l’empreinte SHA-256 du certificat prévu par la distribution, tester la validation du domaine et l’authentification, puis compléter les fiches confidentialité et sécurité des données. Aucun APK ni compte développeur n’est créé dans cette livraison.
