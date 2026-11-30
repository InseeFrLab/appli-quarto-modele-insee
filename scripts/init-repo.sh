#!/bin/sh
# Initialise le dépôt de l'atelier avec le modèle Insee en sous-module (non modifié).
set -e
cd "$(dirname "$0")/.."
[ -d .git ] || git init -b main
if [ ! -f upstream/_extensions/insee-clair/_extension.yml ]; then
  rm -rf upstream
  git submodule add -b main https://github.com/InseeFrLab/quarto-insee-extension.git upstream
fi
git add -A
git commit -m "Atelier Quarto pour le modèle Insee" || true
echo "Prêt. Ajoutez un remote GitHub puis : git push -u origin main"
