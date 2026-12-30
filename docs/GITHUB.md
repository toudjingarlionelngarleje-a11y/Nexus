# Importer VendiAI sur GitHub

Pour **mettre à jour le dépôt `VendaIA-` existant** vers 1.2.1, utiliser `VendiAI-1.2.1-Securite.bundle`, vérifier la fusion rapide et suivre [l’activation de l’espace propriétaire](SECURITE.md). L’exemple d’import initial ci-dessous décrit la version 1.1 historique.

**Fichier recommandé : `VendiAI-1.1.bundle`.** C’est une copie transportable du dépôt Git, avec sa branche `main`, ses commits et le code complet. On l’ouvre avec Git puis on pousse les commits : GitHub ne décompresse pas les fichiers `.bundle` ou `.zip` déposés dans son interface Web. L’archive ZIP est une alternative si tu veux uniquement les sources.

## Importer le dépôt Git

1. Depuis ton compte, [crée un dépôt GitHub privé](https://github.com/new) nommé `VendiAI`. Garde-le **vide** : pas de README, de licence ni de `.gitignore` créés sur GitHub. Copie son URL HTTPS.
2. Installe [Git](https://git-scm.com/downloads) et, pour la connexion par navigateur, [GitHub CLI](https://cli.github.com/). Ouvre un terminal dans le dossier où tu as téléchargé le fichier `.bundle`. Le dossier `VendiAI` à créer doit être libre.
3. Clone le fichier, connecte-toi dans le navigateur et pousse vers ton dépôt :

   ```sh
   git clone --branch main ./VendiAI-1.1.bundle VendiAI
   cd VendiAI
   gh auth login --web --git-protocol https --scopes workflow
   gh auth setup-git --hostname github.com
   # Remplace cette URL par celle de TON dépôt vide.
   git remote set-url origin https://github.com/TON-COMPTE/VendiAI.git
   git push -u origin main
   ```

   Le droit `workflow` permet d’ajouter le fichier GitHub Actions. N’insère pas de jeton dans l’URL ou le chat. Si ton dépôt contient déjà du travail, **ne force pas** l’envoi : compare et intègre les changements dans une branche dédiée.
4. Dans **Actions → VendiAI — Tests et image Docker**, vérifie le résultat. Aucun secret Supabase/OpenAI n’est nécessaire aux tests. Les PR vers `main` sont également testées. Le premier push se fait sous ton compte ; le dépôt n’est pas déjà publié.

### Si tu pars de l’archive ZIP

Extrais-la et ouvre le terminal dans `VendiAI/` (au niveau de `package.json`). Ne copie pas de fichier `.env` rempli dans le projet. Utilise `git init -b main`, `git add --all`, `git diff --cached --name-only` pour vérifier la liste, puis `git commit -m "VendiAI 1.1"`. Configure ton identité Git locale si elle est demandée. Connecte GitHub CLI comme à l’étape 3 ; utilise `git remote add origin` au lieu de `git remote set-url origin`. Le `.bundle` est préférable pour garder l’historique.

## Héberger le serveur et activer l’Assistant IA

GitHub stocke le code et lance les tests. **GitHub Pages n’exécute pas Next.js ni ses API IA.** Pour un dépôt relié à Vercel, suis la [configuration Supabase et OpenAI sur Vercel](VERCEL.md). Pour une VM/Docker, suis le [guide de préproduction](PREPRODUCTION.md), puis [Assistant IA](IA.md) pour les migrations, modèles, quotas et tests. Renseigne les clés Supabase/OpenAI exclusivement dans le coffre du serveur. Une fois l’intégration configurée et testée, l’utilisateur voit les modes **Générer**, **Réfléchir** et **Rechercher** dans l’Assistant IA. Le fichier autonome `Ouvrir VendiAI.html` reste un aperçu sans exécution IA.

### Facultatif : stocker l’image Docker dans GitHub Container Registry

Dans le workflow, **Run workflow → `main` → `publier_image`** autorise le job de publication après les tests. L’image est construite sans secrets d’exécution, hors du site. Le workflow utilise le jeton automatique de GitHub Actions pour le registre et ne publie rien depuis une PR. Son résumé fournit une référence exacte `ghcr.io/proprietaire/vendiai@sha256:…`. Ne rends pas le package public par inadvertance.

Pour utiliser cette image à la place d’un build sur la VM, prends les fichiers Compose/Caddy du même commit. Mets la référence de l’image dans `VENDIAI_GHCR_IMAGE` dans `.env.preproduction`. Pour un package privé, connecte la VM à `ghcr.io` avec un accès en lecture au package (`read:packages`), via le gestionnaire d’identifiants ou l’invite de `docker login ghcr.io -u TON_COMPTE` ; ne saisis jamais un jeton en clair dans une ligne de commande.

```sh
docker compose -f compose.preproduction.yaml -f compose.ghcr.yaml --env-file .env.preproduction config -q
docker compose -f compose.preproduction.yaml -f compose.ghcr.yaml --env-file .env.preproduction pull app
docker compose -f compose.preproduction.yaml -f compose.ghcr.yaml --env-file .env.preproduction up -d --no-build --wait --wait-timeout 180
```

Le registre fournit une image, pas un site en ligne. Le démarrage HTTPS, les services hébergés et les appels IA se vérifient après le déploiement, indépendamment des tests GitHub.
