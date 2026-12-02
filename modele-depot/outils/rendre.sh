#!/usr/bin/env bash
# Rend une ou plusieurs présentations du dossier presentations/ avec le modèle Insee.
#
# Usage : outils/rendre.sh <clone du modèle> <dossier de sortie> [presentations/<nom> ...]
#   Sans liste, toutes les présentations sont rendues.
#
# Chaque présentation est rendue dans un dossier temporaire qui reprend le dépôt du modèle
# (InseeFrLab/quarto-insee-extension, non modifié), auquel on ajoute son index.qmd et ses images.
# Le support produit (un seul fichier HTML, embed-resources) est écrit dans <sortie>/<nom>/index.html.
set -euo pipefail

MODELE=$(cd "${1:?Indiquez le clone du modèle}" && pwd)
SORTIE=${2:?Indiquez le dossier de sortie}
shift 2
RACINE=$(pwd)
mkdir -p "$SORTIE"
SORTIE=$(cd "$SORTIE" && pwd)

if [ $# -eq 0 ]; then
  set --
  for d in presentations/*/; do [ -f "$d/index.qmd" ] && set -- "$@" "${d%/}"; done
fi

echoue=()
for dossier in "$@"; do
  dossier=${dossier%/}
  nom=$(basename "$dossier")
  if [ ! -f "$dossier/index.qmd" ]; then
    echo "::notice::$dossier ne contient pas d'index.qmd (supprimée ?), ignorée"
    continue
  fi
  echo "::group::Rendu de $nom"
  travail=$(mktemp -d)
  # 1. le modèle, sans ses exemples, ses données ni sa configuration de projet
  rsync -a \
    --exclude '.git' --exclude 'videos' --exclude 'data' --exclude 'R' \
    --exclude '/*.qmd' --exclude '/_quarto.yml' --exclude '/_brand.yml' \
    --exclude '/dev.R' --exclude '/*.Rproj' --exclude '/_output' \
    "$MODELE/" "$travail/"
  # 2. la configuration commune (sauf si la présentation fournit la sienne)
  cp "$RACINE/outils/_quarto.yml" "$travail/_quarto.yml"
  # 3. la présentation et ses images, par-dessus
  rsync -a "$dossier/" "$travail/"
  if (cd "$travail" && quarto render index.qmd); then
    mkdir -p "$SORTIE/$nom"
    cp "$travail/_output/index.html" "$SORTIE/$nom/index.html"
    titre=$(grep -m1 '^title:' "$dossier/index.qmd" | sed -e 's/^title:[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^["'\'']//' -e 's/["'\'']$//' || true)
    printf '%s\t%s\n' "$nom" "${titre:-$nom}" >> "$SORTIE/.liste"
  else
    echo "::error file=$dossier/index.qmd::Le rendu de $nom a échoué"
    echoue+=("$nom")
  fi
  rm -rf "$travail"
  echo "::endgroup::"
done

# Page d'accueil listant les supports rendus
{
  echo '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
  echo '<title>Présentations</title><style>body{font:16px/1.5 "Open Sans",Arial,sans-serif;max-width:46rem;margin:3rem auto;padding:0 1rem;color:#0d1b33}a{color:#0f417a}li{margin:.3rem 0}</style></head><body>'
  echo '<h1>Présentations</h1><ul>'
  if [ -f "$SORTIE/.liste" ]; then
    sort -f -t $'\t' -k2 "$SORTIE/.liste" | while IFS=$'\t' read -r n t; do
      t=$(printf '%s' "$t" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g')
      echo "<li><a href=\"$n/\">$t</a></li>"
    done
  fi
  echo '</ul><p><small>Supports produits avec l’extension InseeFrLab/quarto-insee-extension.</small></p></body></html>'
} > "$SORTIE/index.html"
rm -f "$SORTIE/.liste"
touch "$SORTIE/.nojekyll"

if [ ${#echoue[@]} -gt 0 ]; then
  echo "Rendu en échec : ${echoue[*]}" >&2
  exit 1
fi
