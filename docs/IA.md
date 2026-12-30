# VendiAI 1.1 — Assistant IA

Ouvrir **Assistant IA** dans le menu VendiAI. Les trois modes partagent le compte vérifié et ses crédits, mais n’envoient pas les mêmes données. Aucun mode ne publie, n’achète ou ne modifie les données d’un compte de lui-même.

| Mode | Ce qu’il fait | Modèle par défaut | Limites par demande |
| --- | --- | --- | --- |
| **Générer** | Crée trois variantes adaptées au réseau choisi à partir d’un brief. L’utilisateur relit, modifie et enregistre les variantes voulues. | `gpt-6-luna` (`OPENAI_MODEL`) | 3 000 jetons de sortie, 30 s côté fournisseur, pas de web |
| **Réfléchir** | Propose un diagnostic, des actions prioritaires, leurs indicateurs et les vérifications avant d’agir. Le contexte ou le brief repris est facultatif. | `gpt-6.2-sol` (`OPENAI_REASONING_MODEL`) | Effort `medium`, 4 000 jetons de sortie, 38 s côté fournisseur, pas de web |
| **Rechercher** | Interroge le web public pour le sujet et le marché saisis. Produit une note datée avec des liens sources à côté des constats. | `gpt-6-luna` (`OPENAI_SEARCH_MODEL`) | Effort `low`, 3 600 jetons de sortie, 42 s côté fournisseur, au plus 3 appels d’outils web |

Les modèles ont été choisis pour utiliser un modèle plus léger sur les tâches fréquentes et un modèle plus puissant pour le plan d’action ; voir le catalogue OpenAI [1](https://developers.openai.com/api/docs/models). La recherche passe par l’outil `web_search` de la Responses API [3](https://developers.openai.com/api/docs/guides/tools-web-search). Les plafonds de jetons incluent ceux que le fournisseur consomme pour le raisonnement. Le plan montre une justification pratique, pas le raisonnement interne brut. Les temps ci-dessus sont des **délais d’abandon**, pas des performances mesurées. Prévoir un hébergement qui accepte jusqu’à 75 s côté route Next.js ; Caddy attend jusqu’à 80 s pour les en-têtes.

## Activer sur le serveur

1. Appliquer les migrations listées dans [Déploiement : Supabase](DEPLOIEMENT.md#2-supabase--données-et-comptes). Si VendiAI 1.0 est déjà installé, appliquer la **seconde migration** avant de démarrer la 1.1. Elle préserve les comptes, les annonces, les crédits passés et l’ancienne fonction de réservation des annonces. Elle n’a pas besoin de réinitialiser la base.
2. Dans le coffre du serveur (ou `.env.preproduction` protégé sur la VM), configurer l’origine, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` et `OPENAI_API_KEY`. Ne placer aucune clé dans GitHub, un fichier HTML ou un message. Les modèles sont interchangeables via les trois variables du tableau. Vérifier que le projet OpenAI de test a bien accès aux modèles et outils choisis. On peut tester `gpt-5.4-mini` comme alternative compatible ou choisir un modèle de réflexion plus puissant après mesure et validation du budget. Aucun changement de modèle ni nouvel appel automatique n’est déclenché en cas d’erreur.
3. Laisser `VENDIAI_AI_WEB_SEARCH=true` pour activer la recherche web. Régler `false` pour la bloquer côté serveur, sans couper les deux autres modes. L’application l’exige explicitement même si les secrets OpenAI sont présents. Redémarrer selon [Préproduction](PREPRODUCTION.md).
4. Confirmer un compte de test. Vérifier les trois modes et relire les résultats avant d’ouvrir à d’autres utilisateurs. Sans configuration, le bouton d’appel reste désactivé et l’aperçu ne produit aucun faux contenu IA.

## Contrôles et coûts

- **Un crédit IA par demande acceptée pour traitement**, quel que soit le mode. Le compteur est commun à l’assistant et au studio. La réservation est transactionnelle entre plusieurs instances : plafonds par mois et par jour (UTC), une demande active par compte, trois tentatives par minute au plus et plafond global de concurrence. Les limites du gabarit de préproduction sont de 12 demandes/jour et 1 appel parallèle. Les échecs après réservation restent comptés ; le prix dépend du modèle, des jetons et des appels web, dont la facturation est distincte. Fixer un budget et surveiller l’usage du projet OpenAI. Le quota VendiAI n’est pas un plafond monétaire garanti.
- **Confidentialité.** Le brief publicitaire ou le contexte de réflexion est transmis au modèle lorsque l’utilisateur le demande, sans recherche web. Le mode Recherche n’accepte que le sujet, le marché facultatif et la langue, avec confirmation d’envoi : il n’ajoute ni catalogue, ni contenu d’une autre demande, ni identité. Il écarte certains formats évidents de coordonnées/secrets, sans garantie d’anonymat. Ne jamais y saisir de données privées. Le fournisseur reçoit les entrées utiles avec `store:false`, ce qui ne remplace pas sa politique de traitement des données. VendiAI ne persiste aucun prompt, plan d’action ni résultat de recherche ; l’utilisateur peut copier son résultat et les sources. Pour les demandes IA, seuls les compteurs techniques et les publicités enregistrées volontairement restent dans la base.
- **Sources et exactitude.** Un résultat de recherche exige une consultation achevée et au moins une annotation de citation HTTPS fournie par l’API. Les liens sont filtrés et associés aux paragraphes, pas déduits du texte du modèle ; VendiAI ne charge pas ces liens. Les paragraphes sans citation directe sont signalés. Une citation facilite la vérification mais ne garantit ni la justesse d’une conclusion ni la représentativité locale. Les constats web ne sont pas incorporés automatiquement à une annonce. Les variantes publicitaires restent soumises aux contrôles de langue, de répétition et d’allégations du studio.
- **Interface.** Les trois modes et les réponses sont utilisables en FR, EN, AR ; le choix de langue de la réponse peut différer de celui de l’interface. Le brief repris dans Réflexion peut être relu/édité. Le résultat ne remplace pas un conseil professionnel ni la décision de l’utilisateur.

## Recette réelle, une demande à la fois

Depuis un poste autorisé avec Node 22 et les dépendances, créer un fichier local `.env.recette-ia.local` à partir de `.env.recette-ia.example` (permissions privées). Configurer l’**origine de test** HTTPS et les identifiants d’un compte jetable confirmé. Ce fichier et les clés fournisseur restent hors du dépôt. L’outil ne tourne pas en CI.

```sh
# Chaque commande autorise un appel distinct ; au plus trois appels d’outil pour la recherche.
npm run recette:ia -- --autoriser-1-appel --mode=publicite
npm run recette:ia -- --autoriser-1-appel --mode=reflexion
npm run recette:ia -- --autoriser-1-appel --mode=recherche
```

L’outil mesure le délai de réponse vu par le client et vérifie la structure renvoyée. En mode Publicité il enregistre, retrouve et supprime une annonce de test ; en Réflexion ou Recherche il ne sauvegarde rien dans l’historique. Il essaie toujours de se déconnecter après une connexion réussie. Pas de relance automatique ; le crédit éventuel reste consommé. Testez `--langue=en` ou `--langue=ar` pour une demande séparée. Vérifiez ensuite manuellement la pertinence de quelques plans et ouvrez les sources de recherche pour vérifier leur date et le marché. Pour mesurer latence et taux de résultat valide, utiliser des briefs représentatifs et un budget autorisé ; les tests sans clés ne mesurent ni la qualité réelle des modèles ni le coût.
