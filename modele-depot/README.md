# Dépôt de présentations (modèle Insee)

Dépôt de publication pour les supports rédigés dans l'atelier Quarto du modèle Insee
(ou à la main). Chaque présentation vit dans son dossier ; le modèle
[InseeFrLab/quarto-insee-extension](https://github.com/InseeFrLab/quarto-insee-extension)
n'est pas copié ici : il est récupéré au moment du rendu.

```
presentations/<nom>/index.qmd     la présentation
presentations/<nom>/img/          ses images
outils/_quarto.yml                configuration commune (format insee-clair-revealjs)
outils/rendre.sh                  rendu d'une ou plusieurs présentations
.github/workflows/presentations.yml
```

## Cycle de travail

1. Dans l'atelier : menu **Exporter > Proposer sur GitHub**. L'atelier crée une branche
   `atelier/<nom>`, y enregistre `index.qmd` et les images, et ouvre une pull request.
2. Le workflow rend la présentation et dépose dans la PR un lien vers le support HTML.
3. Relecture : commentaires ou commits dans la PR. Dans l'atelier,
   **Mes présentations > Importer depuis GitHub** récupère la version de la branche.
   Une nouvelle publication depuis l'atelier complète la même PR.
4. Fusion dans `main` : toutes les présentations sont rendues et publiées sur GitHub Pages,
   à l'adresse `https://<compte>.github.io/<dépôt>/<nom>/`.

## Mise en place

- Settings > Pages > Source : **GitHub Actions**.
- Version du modèle : variable `MODELE_REF` du workflow (branche, étiquette ou commit).
- Présentations avec des blocs `{r}` : R, rmarkdown et knitr sont installés automatiquement ;
  ajoutez au workflow les autres paquets nécessaires.

## Rendu en local

```sh
git clone https://github.com/InseeFrLab/quarto-insee-extension.git /tmp/modele
bash outils/rendre.sh /tmp/modele _site presentations/ma-presentation
```

## Jeton pour l'atelier

L'atelier écrit dans ce dépôt avec un jeton personnel GitHub à granularité fine
(Settings > Developer settings > Personal access tokens > Fine-grained tokens),
limité à ce dépôt, avec les droits :

- Contents : Read and write
- Pull requests : Read and write
- Workflows : Read and write (seulement pour la première publication, qui ajoute ce workflow)

Le jeton reste dans le navigateur (session en cours, ou ce navigateur si vous cochez
« mémoriser ») et n'est envoyé qu'à api.github.com.
