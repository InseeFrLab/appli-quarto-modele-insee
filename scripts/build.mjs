#!/usr/bin/env node
/*
 * Prépare les fichiers générés de l'atelier à partir du dépôt amont (upstream/),
 * sans jamais le modifier :
 *   1. generated/manifest.json : liste des fichiers du dépôt, version (commit), fichiers du .zip
 *   2. generated/quarto/*.css   : feuilles produites par un vrai `quarto render` du format
 *      insee-clair-revealjs (thème SCSS compilé, reveal.css…), dans un dossier temporaire.
 *
 * Usage : node scripts/build.mjs [--upstream upstream] [--core] [--skip-render]
 *   --core         ne liste que les fichiers nécessaires (sans les pictogrammes)
 *   --skip-render  garde les CSS déjà présentes dans generated/quarto
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const up = path.resolve(site, opt('--upstream', 'upstream'));
const core = args.includes('--core');
const skipRender = args.includes('--skip-render');
const out = path.join(site, 'generated');
fs.mkdirSync(path.join(out, 'quarto'), { recursive: true });

if (!fs.existsSync(path.join(up, '_extensions', 'insee-clair', '_extension.yml'))) {
  console.error(`Dépôt amont introuvable dans ${up}. Lancez : git submodule update --init`);
  process.exit(1);
}

/* ---------- version du dépôt amont ---------- */
const git = (...a) => { try { return execFileSync('git', ['-C', up, ...a], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const upstream = {
  repo: 'InseeFrLab/quarto-insee-extension',
  commit: git('rev-parse', 'HEAD'),
  date: git('log', '-1', '--format=%cI'),
};

/* ---------- inventaire ---------- */
const SKIP_DIRS = new Set(['.git', '_output', '.quarto', 'videos', 'data', 'R', 'node_modules']);
function walk(dir, rel = '') {
  const res = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') && e.name !== '.gitignore') continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) res.push(...walk(path.join(dir, e.name), r)); }
    else if (e.isFile()) res.push(r);
  }
  return res;
}
const all = walk(up).sort();

/* Fichiers nécessaires au rendu du format insee-clair-revealjs (le .zip exporté). */
const ZIP_RULES = [
  /^_extensions\/insee-clair\/(_extension\.yml|toc-filter\.lua|toc-slide\.html|toc-style\.html)$/,
  /^_extensions\/insee-clair\/ressources\/revealJs\//,
  /^_extensions\/insee-clair\/ressources\/logos\/(svg\/1_inseeFR_Noir\.svg|png\/(flux_rss|logoLinkedIn_rond|logoYoutube_rond|logo_X|logo_blog|logo_bluesky)\.png|png\/logo_instagram\.jpg)$/,
  /^css\/(Insee_Commun\.scss|insee_clair\.css|default\.css|stylePerso\.css)$/,
  /^js\/miseEnPage\.js$/,
  /^modulesCompl\/(footer|customMenu)\.html$/,
  /^img\/licences\/cc\/png\/by-sa\.png$/,
  /^img\/icones\/play\.svg$/,
];
const zip = all.filter((f) => ZIP_RULES.some((r) => r.test(f)));
/* Bibliothèque d'images proposée dans l'atelier : logos régionaux et SSM, licences ; pictogrammes hors --core. */
const LIB = core
  ? [/^img\/logo_Regions\/[^/]+_RVB\.png$/, /^img\/logo_SSM\/[^/]+\/[^/]+\/Ecrans_\(RVB\)\/[^/]+\.svg$/, /^img\/licences\/cc\/svg\//]
  : [/^img\//];
const extra = ['_variables.yml'];
const files = core ? all.filter((f) => zip.includes(f) || extra.includes(f) || LIB.some((r) => r.test(f))) : all;

/* ---------- rendu Quarto de référence ---------- */
if (!skipRender) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qie-'));
  for (const f of zip) {
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.copyFileSync(path.join(up, f), path.join(tmp, f));
  }
  fs.writeFileSync(path.join(tmp, '_quarto.yml'), 'project:\n  type: default\n  output-dir: _output\nformat:\n  insee-clair-revealjs:\n    embed-resources: false\nlang: "fr"\n');
  fs.writeFileSync(path.join(tmp, 'index.qmd'), '---\ntitle: "Référence"\n---\n\n# Chapitre {#chapters_0 .backgroundTitre_bleu}\n\n## Diapo {#section_0_1 .backgroundStandard}\n\nTexte.\n\n```r\nx <- 1\n```\n\n## {#pageDeFin .unnumbered .backgroundPageFinale}\n');
  execFileSync('quarto', ['render', 'index.qmd', '--quiet'], { cwd: tmp, stdio: 'inherit' });
  const libs = path.join(tmp, '_output', 'index_files', 'libs');
  const find = (dir, re) => { const f = fs.readdirSync(dir).find((n) => re.test(n)); if (!f) throw new Error(`${re} introuvable dans ${dir}`); return path.join(dir, f); };
  const copies = {
    'reset.css': path.join(libs, 'revealjs', 'dist', 'reset.css'),
    'reveal.css': path.join(libs, 'revealjs', 'dist', 'reveal.css'),
    'theme.css': find(path.join(libs, 'revealjs', 'dist', 'theme'), /^quarto-.*\.css$/),
    'syntax.css': find(path.join(libs, 'quarto-html'), /^quarto-syntax-highlighting.*\.css$/),
    'footer.css': path.join(libs, 'revealjs', 'plugin', 'quarto-support', 'footer.css'),
  };
  for (const [name, src] of Object.entries(copies)) fs.copyFileSync(src, path.join(out, 'quarto', name));
  // styles écrits en ligne par le gabarit Quarto/Pandoc (hors sommaire, inséré par l'atelier lui-même)
  const html = fs.readFileSync(path.join(tmp, '_output', 'index.html'), 'utf8');
  const inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).filter((c) => !c.includes('#custom-toc-slide'));
  // le premier bloc précède le thème dans la page Quarto, les suivants viennent après les feuilles de l'extension
  const head = '/* Styles en ligne du gabarit revealjs de Quarto, extraits du rendu de référence. */\n';
  fs.writeFileSync(path.join(out, 'quarto', 'inline-pre.css'), head + (inline[0] || ''));
  fs.writeFileSync(path.join(out, 'quarto', 'inline-post.css'), head + inline.slice(1).join('\n'));
  fs.rmSync(path.join(out, 'quarto', 'inline.css'), { force: true });
  upstream.quarto = execFileSync('quarto', ['--version'], { encoding: 'utf8' }).trim();
  fs.rmSync(tmp, { recursive: true, force: true });
} else {
  try { upstream.quarto = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')).upstream.quarto; } catch { /* inconnu */ }
}

const manifest = { generated: new Date().toISOString(), upstream, core, zip, files };
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`manifest : ${files.length} fichiers du dépôt (${zip.length} dans l'export .zip), commit ${upstream.commit.slice(0, 7) || 'inconnu'}`);
