# Lien

[Appli Quarto modèle Insee](https://inseefrlab.github.io/appli-quarto-modele-insee/)

# Atelier Quarto pour le modèle Insee, 

## Résumé

Éditeur en ligne pour rédiger des présentations avec l'extension
[InseeFrLab/quarto-insee-extension](https://github.com/InseeFrLab/quarto-insee-extension)
(format `insee-clair-revealjs`), avec aperçu fidèle en direct, puis export du code Quarto
pour faire le rendu vous-même. 

Une fonction d'export permet directement de lancer un pull request sur un de vos dépôts personnels.
Si votre dépôt est public, alors l'acceptation de ce pull request déclenchera automatiquement
un déploiement vers votre Github Pages en créant un répertoire de vos présentations et leur hébergement.
Exemple : https://leonlevon0.github.io/presentations/ 

Outil non officiel. Se met à jour tous les lundi matin à 6h00 à partir des modifications de l'extension sur la branche main.

## Principe : branché sur le dépôt du modèle

- Le dépôt du modèle est un **sous-module git** monté dans `upstream/`. Aucun de ses fichiers n'est modifié.
- L'atelier lit à l'exécution, dans `upstream/` :
  - les feuilles `css/insee_clair.css`, `default.css`, `stylePerso.css` et les fonds SVG ;
  - `_extensions/insee-clair/_extension.yml` (logo, numérotation, fond de la page de titre, options reveal.js) ;
  - `toc-slide.html` et `toc-style.html` pour le sommaire (même logique que `toc-filter.lua`) ;
  - `modulesCompl/footer.html` pour le pied de page, `_variables.yml` pour `{{< var >}}` ;
  - les logos régionaux, logos SSM et pictogrammes de `img/`, insérables avec leur chemin d'origine.
- `scripts/build.mjs` lance un vrai `quarto render` du format sur un document de référence,
  dans un dossier temporaire, et récupère les CSS produites (thème SCSS compilé, reveal.js, styles du gabarit)
  dans `generated/quarto/`. L'aperçu utilise donc exactement les styles d'un rendu Quarto.
- Le workflow GitHub Actions refait tout cela à chaque publication, et chaque lundi avec la dernière
  version du modèle.

## Ce que l'on récupère

- **Copier le code .qmd** ou **Télécharger le .qmd** : à déposer dans un clone du dépôt du modèle
  (`quarto render ma-presentation.qmd`), pour profiter aussi de ses plugins.
- **Projet Quarto complet (.zip)** : `index.qmd`, `_quarto.yml`, les fichiers nécessaires du modèle
  (copiés tels quels) et vos images. `quarto render index.qmd` produit `_output/index.html`.
- **Proposer sur GitHub** : la présentation et ses images sont enregistrées, en un commit, dans une branche
  `atelier/<nom>` d'un dépôt de présentations, et une pull request est ouverte. Voir ci-dessous.

## Publier par pull request dans un dépôt de présentations

Le dossier `modele-depot/` décrit un dépôt de publication, distinct de l'atelier :

```
presentations/<nom>/index.qmd + img/   une présentation par dossier
outils/rendre.sh, outils/_quarto.yml   rendu avec le modèle, récupéré au moment du rendu
.github/workflows/presentations.yml    PR : rendu des présentations modifiées, support joint à la PR
                                       main : rendu de toutes les présentations, GitHub Pages
```

Cycle de travail :

1. **Exporter > Proposer sur GitHub**, avec le dépôt (`compte/depot`) et un jeton GitHub.
   À la première publication, les fichiers de `modele-depot/` qui manquent sont ajoutés dans la même PR.
   Sans droit d'écriture sur le dépôt, la branche est créée dans votre copie (fork).
2. Le workflow rend le support et dépose un lien de téléchargement dans la PR.
3. Tant que la PR est ouverte, une nouvelle publication l'enrichit d'un commit. Si la branche a reçu
   d'autres commits entre-temps (relecture), l'atelier le signale avant d'écrire.
4. **Mes présentations > Importer depuis GitHub** rouvre une présentation de la branche principale
   ou de la branche d'une PR ouverte (réintégration des relectures). Une présentation locale déjà liée
   est mise à jour sur place si elle n'a pas de modification non publiée ; sinon la version GitHub arrive à côté.
5. Fusion dans `main` : publication sur `https://<compte>.github.io/<depot>/<nom>/`.

Le jeton (à granularité fine, limité au dépôt : Contents et Pull requests en écriture, Workflows en
écriture pour la première publication) est conservé dans la session du navigateur, ou dans le navigateur
si l'on coche « mémoriser », et n'est envoyé qu'à `api.github.com`. Les appels partent directement du
navigateur : aucun serveur intermédiaire. L'atelier ne supprime jamais de fichier dans le dépôt.

## Publier sur GitHub Pages

```sh
sh scripts/init-repo.sh          # git init + sous-module upstream + premier commit
git remote add origin git@github.com:<compte>/atelier-quarto-insee.git
git push -u origin main
```

Puis, dans le dépôt GitHub : Settings > Pages > Source : **GitHub Actions**.
Le site est publié à `https://<compte>.github.io/atelier-quarto-insee/`.

## Travailler en local

```sh
git clone --recurse-submodules <votre dépôt>
cd atelier-quarto-insee
node scripts/build.mjs           # nécessite Quarto (quarto --version)
python3 -m http.server 8000      # puis http://localhost:8000
```

`node scripts/build.mjs --core` ne référence que les fichiers indispensables (sans les ~2 000 pictogrammes).

## Organisation

```
index.html, preview.html      éditeur et cadre d'aperçu (reveal.js 5.1.0)
app/qmd.js                    conversion .qmd -> diapositives, au format HTML de Quarto
app/app.js, app/app.css       interface de l'éditeur
app/github.js                 publication en pull request et réimport (API GitHub)
app/preview.js, preview.css   pilotage de l'aperçu
scripts/build.mjs             manifeste + CSS issues d'un rendu Quarto réel
generated/                    produit par build.mjs (versionné pour un usage hors CI)
modele-depot/                 fichiers du dépôt de présentations (workflow de rendu et de publication)
upstream/                     sous-module : InseeFrLab/quarto-insee-extension
```

## Limites de l'aperçu

- Les blocs de code exécutables (`{r}`, `{python}`) et les `{{< include >}}` sont signalés
  à leur place : leur résultat n'existe qu'au rendu Quarto. Donc pas visible depuis l'atelier directement, vous ne verrez qu'un placeholder.
- Les plugins du modèle (pointeur, confettis, fenêtres modales, verticator) ne sont pas simulés.
- Les présentations sont enregistrées dans le navigateur (localStorage) : exportez-les pour les conserver.

Licence : CC0 - Domaine public. Ne vaut **que pour ce repo** et pas les autres repo auxquels il fait référence.


_Vibe-codé par Opus 5_
# presentations
