# VendiAI 1.2.1 — Sécurité et publication

## Défenses supplémentaires

- **Sessions révoquées.** Les politiques d’accès PostgreSQL vérifient que la session du jeton existe encore et que son compte est confirmé et non banni. Cela protège les profils, abonnements, produits, annonces, générations et les objets du bucket privé, même avant la fin de validité du jeton. Le registre garde son propre contrôle propriétaire et TOTP. Les nouveaux jetons expirent en **15 minutes** dans Supabase ; la rotation les renouvelle tant que la session est valable. Ce n’est pas une déconnexion automatique toutes les 15 minutes.
- **Révoquer ses appareils.** Dans **Paramètres → Session → Déconnecter tous mes appareils**, confirme l’action. Elle met fin aux sessions de ton compte uniquement. Lors de la prochaine demande au serveur, les autres appareils doivent se reconnecter. Cela n’efface pas les données qu’un appareil a déjà affichées ou enregistrées.
- **Limites partagées dans Supabase.** Le serveur vérifie le budget avant de passer la demande à Auth : 50 requêtes/minute par origine réseau, 14 connexions/5 minutes par identifiant et 4 inscriptions ou récupérations cumulées/5 minutes par identifiant. Pour un compte connecté, jusqu’à 12 opérations TOTP et 5 changements de mot de passe par fenêtre de 5 minutes. Des limites locales plus courtes peuvent s’appliquer avant ces plafonds. Une limite atteinte donne `429` et `Retry-After`. Aucun e-mail ni IP n’est stocké en clair dans les compteurs ; les empreintes utilisent un HMAC secret (hors UUID de compte aléatoires, hachés séparément). Les compteurs expirés depuis plus de 15 minutes sont purgés par lots au fil de l’usage.
- **Images privées.** L’application ne distribue plus de liens signés : `/api/products/<id>/image` contrôle la session et le propriétaire et ne permet pas la mise en cache. PostgreSQL et Storage continuent de cloisonner les comptes. Les liens signés émis par l’ancienne version gardent leur propre expiration ; cette évolution ne retire pas une copie déjà téléchargée. Le limiteur applicatif ne remplace ni les limites de l’API Supabase Auth directe ni le pare-feu Vercel.
- **Dépendances.** Le workflow GitHub vérifie les dépendances d’exécution sur les changements et chaque semaine. Dependabot propose des mises à jour npm et GitHub Actions pour revue, sans fusion automatique. Ces contrôles ne sont actifs sur GitHub qu’après la publication des sources.

## Registre et accès propriétaire

- **Registre privé**, sans formulaire public : nom, e-mail, téléphone facultatif et statut. Ajout, consultation par pages, modification et suppression. Ne pas y stocker de mot de passe, moyens de paiement, pièces d’identité ni données sensibles non nécessaires.
- Le serveur chiffre toute la fiche avec **AES-256-GCM**, un nonce neuf par écriture et une vérification d’intégrité liée à l’identifiant de la fiche et à la version de clé. Supabase stocke l’enveloppe et des métadonnées techniques, pas les coordonnées en clair. La clé est **séparée de la base**. Les données du registre ne sont pas transmises à OpenAI.
- Schéma PostgreSQL `vendiai_owner` non exposé par l’API, tables sans droits directs pour `anon`, `authenticated` ou `service_role`, RLS forcée. Le code serveur utilise la session utilisateur et la clé publiable, jamais le secret Supabase pour ce registre. Chaque opération est recontrôlée en base : compte unique désigné, e-mail confirmé, session encore présente, connexion par mot de passe et code TOTP du facteur associé datant de moins de 10 minutes.
- Jusqu’à **40 opérations propriétaire par minute**, limite partagée entre répliques. Journal des consultations et des changements sans coordonnées, OTP ni clés. Les entrées de plus de 90 jours sont purgées lors d’un accès ; si l’espace reste inutilisé, programmer une purge de ce journal via l’exploitation. Le registre n’est ni mis en cache par le service worker ni conservé dans le stockage du navigateur par VendiAI.
- Protection des écritures par origine exacte, validation et taille bornée des requêtes, cookies `__Host-` Secure/HttpOnly/SameSite en HTTPS, CSP avec nonce, blocage d’encadrement de l’espace propriétaire et du MFA, HSTS en production HTTPS. Après ce changement de nom de cookie, reconnecte-toi. Les nouveaux mots de passe de l’application doivent faire au moins 12 caractères. Le MFA décrit ici est **obligatoire pour l’espace propriétaire**, pas pour les autres écrans des utilisateurs ordinaires.
- **Réglages** : annonce d’accueil en texte simple (brouillon ou publiée) et affichage du guide de démarrage. Ne mets pas de données clients dans l’annonce, visible par les autres comptes connectés. Aucun éditeur de code, de HTML, de SQL, de secrets ou de permissions dans l’application.

## Déployer et activer

1. **Base** : ajouter `supabase/migrations/20261118000300_vendiai_owner.sql` une seule fois, après les deux migrations précédentes. Si le connecteur Supabase l’a déjà appliquée sous le nom `vendiai_owner`, ne pas la rejouer. Exécuter `supabase/checks/owner-readiness.sql` dans le SQL Editor : `tables_privees = 5`, `rls_forcee`, `schema_ferme`, `tables_fermees`, `rpc_authentifiees` doivent être vrais ; une installation neuve a `proprietaires = 0` et `fiches = 0`. Ne jamais ajouter `vendiai_owner` aux schémas exposés dans les paramètres Data API. Pour la production déjà installée par le connecteur, les versions de l’historique cloud sont attribuées par Supabase ; ne pas lancer `db reset` ni rejouer l’historique local pour les aligner.
2. **Clé des données** : dans ton propre terminal, sans partage d’écran, génère une valeur JSON aléatoire. Enregistre-la dans un coffre de mots de passe avant de la copier directement dans **Vercel → `vendaia` → Settings → Environment Variables → Secret → Production** sous le nom `VENDIAI_CLIENT_VAULT_KEYS`. Ne la mets ni dans le chat, ni dans Git, ni dans une variable `NEXT_PUBLIC_*`. Elle n’est **pas** ton mot de passe de connexion. Sans clé valide, le registre reste fermé ; les réglages d’affichage peuvent rester disponibles pour le propriétaire.

   ```sh
   node -e 'console.log(JSON.stringify({current:"v1",keys:{v1:require("node:crypto").randomBytes(32).toString("base64")}}))'
   ```

3. **Défenses en base puis code** : appliquer une seule fois `supabase/migrations/20261118000400_vendiai_defense.sql` si la migration `vendiai_defense` est absente. Dans le projet Supabase `VendaIA` déjà configuré, **elle est appliquée** ; ne pas la rejouer. Vérifier [le contrôle en lecture seule](../supabase/checks/defense-readiness.sql) : six politiques, table des budgets fermée et deux RPC aux rôles prévus. Côté Auth, maintenir la confirmation e-mail, la rotation des jetons et la Site URL sur le domaine stable ; n’autoriser que les deux retours exacts décrits dans [le guide Vercel](VERCEL.md). Le projet hébergé utilise un JWT de 900 secondes et une tolérance de réutilisation du jeton de renouvellement de 10 secondes.
4. **Publication** : mettre les sources 1.2.1 à la racine de `VendaIA-`, puis déployer sur Vercel **`vendaia`** depuis `main` (`npm ci --include=dev` puis `npm run build`). L’installation actuelle bascule sur les sources quand `package-lock.json` est à la racine. Le secret Supabase serveur de l’intégration existante est utilisé pour les budgets ; **ne pas le dupliquer** dans une variable publique et ne pas activer OpenAI. `VENDIAI_AUTH_RATE_REQUIRED=true` est configurée en production pour le prochain build ; sur un autre hébergeur, la définir pour exiger le limiteur distribué. Si la migration ou le secret manque, les demandes concernées échouent en `503` plutôt que de passer sans protection. Ne régler `VENDIAI_TRUST_CADDY=true` que lorsque Caddy est le point d’entrée direct et que Next ne reçoit pas de trafic public hors proxy. Le dépôt et le site doivent servir le **nouveau commit** ; une migration ou une variable seule ne remplace pas le déploiement.
5. **Vérification sur ton site** : depuis le domaine stable, vérifie la confirmation et la récupération e-mail avec deux comptes jetables contrôlés, l’affichage d’une image et son refus hors session. Vérifie la déconnexion globale avec deux sessions du même compte, puis `/securite` et `/proprietaire`. Le SMTP de production n’a pas été testé. En cas de blocage après publication, vérifie d’abord le secret et les RPC avant tout nouveau déploiement ; un retour temporaire à l’ancien déploiement ne requiert ni suppression des données ni réinitialisation de la base.
6. **Ton mot de passe** : crée et confirme ton propre compte sur [VendiAI](https://vendaia-inky.vercel.app/connexion). Utilise un mot de passe long et unique, idéalement généré dans ton gestionnaire (16 caractères ou plus). Si l’e-mail n’arrive pas, vérifie le fournisseur d’envoi Supabase ; ne désactive pas la confirmation. Connecte-toi avec ton mot de passe et configure l’application d’authentification dans **Paramètres → Sécurité du compte** (`/securite`). Si tu es sur le même téléphone ou ne peux pas scanner le QR, ouvre **Afficher le secret pour une saisie manuelle** et ajoute dans l’authentificateur une clé basée sur l’heure. Vérifie un premier code. Conserve une sauvegarde sécurisée de ton authentificateur, à part de ton mot de passe. Le QR, la clé TOTP et les codes ne se partagent jamais.
7. **Association du propriétaire** : en utilisant une session de gestion Supabase protégée par MFA, vérifie que l’UUID affiché dans `/securite` correspond bien à **ton** compte confirmé dans Authentication → Users. Ouvre le SQL Editor et exécute uniquement ceci après avoir remplacé le texte par cet UUID (ce n’est pas un secret). La fonction refuse les inscriptions non confirmées, les comptes sans facteur TOTP vérifié et toute seconde attribution. Elle n’est pas accessible aux utilisateurs de l’application.

   ```sql
   select vendiai_owner.bind_owner('TON_UUID_SUPABASE_VERIFIE'::uuid);
   ```

8. Ouvre **Paramètres → Espace propriétaire** (`/proprietaire`). Si l’accès est verrouillé, clique sur **Vérifier mon identité** et utilise le code actuel de ton application. Pour vérifier sans données réelles : crée une fiche fictive `contact@example.test`, modifie-la, supprime-la et vérifie le journal. Avec un compte ordinaire, même doté d’un TOTP, le registre et les réglages doivent être inaccessibles.

## Mettre à jour ton dépôt GitHub existant

Télécharge `VendiAI-1.2.1-Securite.bundle`. Il inclut les deux historiques et conserve le `LICENSE` et l’ancien bundle du dépôt. Sur un ordinateur où tu es connecté à GitHub **avec ton propre compte**, lance les commandes suivantes en adaptant le chemin du fichier téléchargé :

```sh
bundle="$HOME/Downloads/VendiAI-1.2.1-Securite.bundle"
git clone https://github.com/toudjingarlionelngarleje-a11y/VendaIA-.git VendiAI
cd VendiAI
git bundle verify "$bundle"
git fetch "$bundle" refs/heads/main
git merge --ff-only FETCH_HEAD
git push origin HEAD:main # ta session GitHub doit autoriser la mise à jour des workflows
```

Si tu utilises GitHub CLI, connecte-toi depuis ton propre ordinateur avec `gh auth login --web --git-protocol https --scopes workflow`, puis `gh auth setup-git`, **avant** le push. Ne partage pas de code de connexion.

Arrête-toi si la fusion rapide ou un contrôle GitHub refuse le changement. Prépare alors une branche de mise à jour et vérifie les nouveaux changements du dépôt avant de fusionner. **Pas de force-push.** Utilise le gestionnaire d’identifiants officiel GitHub pour te connecter ; ne donne pas d’identifiant à un tiers. Une fois le push passé, vérifie le build de ce commit dans Vercel → `vendaia` → Deployments. N’abaisse pas la protection du projet si le déploiement automatique demande une autorisation ; vérifie la liaison Git et déclenche le déploiement depuis `main` avec ton compte de gestion.

## Code, déploiements et exploitation

- **GitHub** : active une passkey ou la double authentification, mets les codes de récupération hors ligne, contrôle collaborateurs et Deploy keys (supprime celles qui ne servent plus). Pour protéger `main`, interdis les force-push et exige les contrôles CI avant les changements. N’accorde pas de permissions d’écriture à de nouveaux comptes pour activer le coffre.
- **Vercel** et **Supabase** : protège aussi tes comptes de gestion par MFA et vérifie les membres, intégrations et secrets de chacun. Préserve les limites de l’IA et le cloisonnement des environnements. Aucun projet de prévisualisation ne doit recevoir la clé du registre ni accéder au registre de production. N’active pas la capture des corps HTTP dans les outils de logs et enregistrements de sessions. Les contrôles applicatifs ne protègent pas contre la prise de contrôle de l’infrastructure, de tes deux facteurs ou de ton navigateur.
- **Anti-abus** : conserve les limites de Supabase Auth et la confirmation e-mail. Dans Supabase, règle la longueur minimale des **nouveaux** mots de passe à 12 ou plus (le formulaire l’exige déjà), puis vérifie les notifications de sécurité après avoir configuré le SMTP. Le réglage minimum côté API Auth hébergée n’a pas été modifié par cette livraison. Selon le plan, utilise le pare-feu Vercel pour limiter `/api/auth` et `/api/securite` par IP, par exemple en observant la règle sans blocage avant de l’activer. Tenir compte des réseaux partagés et des limites de ton plan ; ce pare-feu optionnel n’a pas été configuré. Pas de CAPTCHA global sans mettre à jour et tester le parcours Auth.
- **Incident ou changement de facteur** : depuis le SQL Editor authentifié en tant qu’opérateur, retire l’attribution (`delete from vendiai_owner.operator where singleton=true;`). La base refuse alors toute nouvelle opération privée, même avec un ancien JWT. Révoque aussi les sessions/facteurs compromis via Authentication et sécurise le compte. Réassocie seulement un compte confirmé que tu as vérifié et qui a un seul facteur TOTP de confiance. Aucun mot de passe de secours dans le code.
- **Rotation et sauvegardes** : garde l’ancienne clé dans `keys`, ajoute un second identifiant avec une nouvelle clé et rends-le `current`. Les nouvelles écritures utilisent la nouvelle clé ; une resauvegarde de fiche la rechiffre. Vérifie `select key_id, count(*) from vendiai_owner.contacts group by key_id;` avant de retirer une clé active. Conserve les anciennes clés requises pour les sauvegardes à restaurer. Si tu perds une clé, les fiches qui en dépendent ne peuvent pas être récupérées. Vérifie les sauvegardes disponibles et restaure un jeu fictif avant d’enregistrer des données réelles. Définis une durée de conservation des fiches et retire celles qui ne sont plus nécessaires (les sauvegardes ont leur propre rétention).

## Recette dans un environnement isolé

```sh
npm ci
npm run build
npm run test:unit
npm run test:protection
npm run supabase:local
npm run recette:locale
npm run recette:proprietaire
npm run supabase:stop
```

La recette propriétaire nécessite Docker local, Chromium Playwright et Caddy/certutil comme dans [la recette HTTPS](PREPRODUCTION.md). Elle ne contacte que la pile locale de VendiAI, exige un coffre local vierge, crée deux comptes jetables avec de vrais TOTP locaux, utilise une clé éphémère et nettoie les données. Ne pas pointer ce test vers la production.
