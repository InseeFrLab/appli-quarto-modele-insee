/*
 * app.js : éditeur de l'atelier Quarto Insee.
 * Le modèle (CSS, fonds, sommaire, pied de page, options de l'extension) est lu
 * à l'exécution dans upstream/, copie non modifiée du dépôt InseeFrLab/quarto-insee-extension.
 */
(function () {
  'use strict';

  const UP = 'upstream/';
  const EXT_YML = '_extensions/insee-clair/_extension.yml';
  const JSZIP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
  const inArtifact = !!(window.claude && typeof window.claude.use === 'function');

  /* ------------------------------------------------------------------ */
  /* Exemples                                                            */
  /* ------------------------------------------------------------------ */
  const END_SLIDE = `## {#pageDeFin data-menu-title="Page finale" .unnumbered .backgroundPageFinale}

:::: {.columns .coordonneesFinales}

::: {.column .gauche .coordonnees width=30%}
- Prénom Nom
- fonction
- [Service]{.ligneBlancheApres}
- [Direction]{.ligneBlancheApres}
- prenom.nom@insee.fr
- T: 00 00 00 00 00  M: 00 00 00 00 00
:::

::: {.column .coordonnees .milieu width=30%}

:::

::: {.column .coordonnees  .droite width=30%}

:::

::::
`;

  const SAMPLE = `---
title: "Les équipements de proximité dans les territoires"
subtitle: "Exemple de support rédigé avec l'atelier Quarto Insee"
author: "Prénom Nom"
date: today
date-format: "DD/MM/YYYY"
custom-toc: true
---

# Contexte {#chapters_0 .backgroundTitre_bleu}

## Pourquoi mesurer l'accès aux équipements {#section_0_1 .backgroundStandard_bleu}

:::{.enteteAvecTitre}
Contexte
:::

- La Base permanente des équipements recense commerces, services et équipements publics
  - de la boulangerie au lycée, en passant par les médecins
  - la plupart sont géolocalisés
- L'accessibilité se mesure en temps de trajet depuis le domicile

::: {.notes}
Préciser que tous les chiffres de cet exemple sont fictifs.
:::

## Deux colonnes et des encadrés {#section_0_2 .backgroundStandard}

:::{.enteteAvecTitre}
Contexte
:::

:::: columns
::: {.column width="50%"}
[Définition]{.bold .bleu_insee}

Un équipement est dit **de proximité** lorsqu'il est présent dans la plupart des communes.

[À retenir : temps par la route, aux heures creuses]{.content-box-yellow}
:::

::: {.column width="50%"}
:::{.callout-note}
## Source
Insee, Base permanente des équipements (BPE).
:::
:::
::::

# Résultats {#chapters_1 .backgroundTitre_violet}

## Un tableau {#section_1_1 .backgroundStandard_violet}

:::{.enteteAvecTitre}
Résultats
:::

| Gamme d'équipements | Temps médian (min) | Part à plus de 15 min |
|:--------------------|-------------------:|----------------------:|
| Proximité           | 4                  | 2 %                   |
| Intermédiaire       | 9                  | 11 %                  |
| Supérieure          | 18                 | 38 %                  |

[Données fictives, pour l'exemple.]{.tiny .gray}

## Une équation et du code R {#section_1_2 .backgroundStandard}

:::{.enteteAvecTitre}
Résultats
:::

Taux de croissance annuel moyen :

$$
TCAM = \\sqrt[n]{\\frac{V_{fin}}{V_{début}}} - 1
$$

\`\`\`{r}
#| label: carte-acces
#| fig-cap: "Temps d'accès par commune"
library(sf)
communes <- st_read("communes.gpkg")
\`\`\`

${END_SLIDE}`;

  const BLANK = `---
title: "Titre de la présentation"
subtitle: "Sous-titre"
author: "Prénom Nom"
date: today
date-format: "DD/MM/YYYY"
custom-toc: true
---

# Premier chapitre {#chapters_0 .backgroundTitre_bleu}

## Première diapo {#section_0_1 .backgroundStandard_bleu}

:::{.enteteAvecTitre}
Premier chapitre
:::

- Premier point

${END_SLIDE}`;

  /* ------------------------------------------------------------------ */
  /* État                                                                */
  /* ------------------------------------------------------------------ */
  const state = {
    ext: {}, manifest: { files: [], zip: [], upstream: {} }, fileSet: new Set(),
    tocTemplate: '', tocStyle: '', footer: '', vars: {},
    deck: null, parsed: null, frameReady: false, frameBooted: false,
    current: { h: 0, v: 0 }, total: 1, presenting: false, follow: true, lastGoto: '',
  };

  const ta = $('#src');
  const hl = $('#hl');
  const frame = $('#preview');
  const frameWrap = $('#frame-wrap');

  /* ------------------------------------------------------------------ */
  /* Petites aides d'interface                                           */
  /* ------------------------------------------------------------------ */
  let toastTimer = null;
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }
  function setChip(stateName, text) { const c = $('#save-chip'); c.dataset.state = stateName; c.textContent = text; }
  function loadScript(src) {
    return new Promise((res, rej) => {
      if ($$('script').some((s) => s.src === src)) return res();
      const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Chargement impossible : ' + src));
      document.head.appendChild(s);
    });
  }
  function slugify(s) {
    return String(s || 'presentation').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'presentation';
  }
  function ask(title, label, value) {
    const d = $('#dlg-ask');
    $('#ask-title').textContent = title; $('#ask-label').textContent = label; $('#ask-input').value = value || '';
    return new Promise((res) => {
      d.onclose = () => res(d.returnValue === 'ok' ? $('#ask-input').value : null);
      d.returnValue = ''; d.showModal(); $('#ask-input').select();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Stockage : navigateur (localStorage) + base de l'artefact si dispo  */
  /* ------------------------------------------------------------------ */
  const Local = (() => {
    let ok = false; const mem = {};
    try { localStorage.setItem('qie:t', '1'); localStorage.removeItem('qie:t'); ok = true; } catch (e) { ok = false; }
    const g = (k) => { try { return ok ? localStorage.getItem(k) : (mem[k] || null); } catch (e) { return mem[k] || null; } };
    const s = (k, v) => { try { if (ok) localStorage.setItem(k, v); else mem[k] = v; return true; } catch (e) { mem[k] = v; return false; } };
    const r = (k) => { try { if (ok) localStorage.removeItem(k); delete mem[k]; } catch (e) { delete mem[k]; } };
    return {
      persistent: ok,
      list() { try { return JSON.parse(g('qie:index') || '[]'); } catch (e) { return []; } },
      get(id) { try { return JSON.parse(g('qie:deck:' + id) || 'null'); } catch (e) { return null; } },
      put(deck) {
        const okPut = s('qie:deck:' + deck.id, JSON.stringify(deck));
        const idx = this.list().filter((d) => d.id !== deck.id);
        idx.unshift({ id: deck.id, title: deck.title, updated: deck.updated });
        s('qie:index', JSON.stringify(idx));
        return okPut;
      },
      del(id) { r('qie:deck:' + id); s('qie:index', JSON.stringify(this.list().filter((d) => d.id !== id))); },
      getPref(k, d) { const v = g('qie:pref:' + k); return v == null ? d : v; },
      setPref(k, v) { s('qie:pref:' + k, String(v)); },
    };
  })();

  const Cloud = { col: null, ready: false, queue: Promise.resolve() };
  async function initCloud() {
    if (!inArtifact) return;
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!db || !user) return;
      const uid = await user.id();
      if (!uid) return;
      Cloud.col = db.collection('data/users/' + uid);
      Cloud.ready = true;
    } catch (e) { Cloud.ready = false; }
  }
  function withTimeout(p, ms) { return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('délai dépassé')), ms))]); }
  async function cloudList() {
    if (!Cloud.ready) return [];
    const snap = await withTimeout(Cloud.col.get(), 10000);
    return snap.docs.filter((d) => d.id.startsWith('d-')).map((d) => Object.assign({ id: d.id.slice(2) }, d.data()));
  }
  async function cloudAssets(deckId) {
    if (!Cloud.ready) return {};
    const snap = await withTimeout(Cloud.col.where('deck', '==', deckId).get(), 10000);
    const out = {};
    snap.docs.forEach((d) => { const x = d.data(); if (x && x.path) out[x.path] = x.data; });
    return out;
  }
  function cloudSave(deck) {
    if (!Cloud.ready) return Promise.resolve(false);
    const body = { title: deck.title, qmd: deck.qmd, created: deck.created, updated: deck.updated, assets: Object.keys(deck.assets || {}), github: deck.github || null };
    Cloud.queue = Cloud.queue.then(async () => {
      await Cloud.col.doc('d-' + deck.id).set(body);
      for (const [path, data] of Object.entries(deck.assets || {})) {
        const key = 'a-' + deck.id + '-' + slugify(path);
        if (deck._syncedAssets && deck._syncedAssets[key]) continue;
        if (data.length > 240000) continue; // trop gros pour un document : reste dans ce navigateur
        await Cloud.col.doc(key).set({ deck: deck.id, path, data });
        deck._syncedAssets = deck._syncedAssets || {}; deck._syncedAssets[key] = true;
      }
      return true;
    }).catch(() => false);
    return Cloud.queue;
  }
  async function cloudDelete(deck) {
    if (!Cloud.ready) return;
    try {
      await Cloud.col.doc('d-' + deck.id).delete();
      for (const path of Object.keys(deck.assets || {})) await Cloud.col.doc('a-' + deck.id + '-' + slugify(path)).delete();
    } catch (e) { /* sans gravité */ }
  }

  function newDeck(qmd) {
    const now = Date.now();
    return { id: now.toString(36) + Math.random().toString(36).slice(2, 7), title: '', qmd, assets: {}, created: now, updated: now };
  }
  function deckTitle(qmd) {
    try { const fm = QMD.splitFrontMatter(qmd); const m = jsyaml.load(fm.yaml) || {}; if (m.title) return String(m.title); } catch (e) { /* entête invalide */ }
    const h = /^#\s+(.+?)\s*(\{.*\})?\s*$/m.exec(qmd); return h ? h[1] : 'Sans titre';
  }

  let saveTimer = null; let cloudTimer = null;
  function scheduleSave() {
    setChip('saving', 'Modifications en cours');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 700);
  }
  function saveNow() {
    const d = state.deck; if (!d) return;
    d.qmd = ta.value; d.title = deckTitle(d.qmd); d.updated = Date.now();
    $('#deck-title').textContent = d.title;
    const ok = Local.put(d);
    Local.setPref('last', d.id);
    if (Cloud.ready) {
      clearTimeout(cloudTimer);
      cloudTimer = setTimeout(() => cloudSave(d).then((r) => setChip(r ? 'saved' : 'error', r ? 'Enregistré dans votre espace' : 'Synchronisation impossible, copie locale conservée')), 1200);
      setChip('saving', 'Synchronisation…');
    } else if (ok && Local.persistent) setChip('saved', 'Enregistré dans ce navigateur');
    else setChip('error', 'Non enregistré : exportez avant de fermer');
  }

  async function openDeck(deck) {
    state.deck = deck;
    deck.assets = deck.assets || {};
    if (Cloud.ready && deck.assetsMissing) {
      try { Object.assign(deck.assets, await cloudAssets(deck.id)); } catch (e) { /* hors ligne */ }
      delete deck.assetsMissing;
    }
    ta.value = deck.qmd;
    ta.setSelectionRange(0, 0);
    ta.scrollTop = 0;
    $('#deck-title').textContent = deck.title || deckTitle(deck.qmd);
    Local.setPref('last', deck.id);
    state.lastGoto = '';
    updateHighlight(); refresh(true);
  }

  async function loadDecks() {
    let list = Local.list().map((x) => Local.get(x.id)).filter(Boolean);
    if (Cloud.ready) {
      try {
        const remote = await cloudList();
        for (const r of remote) {
          const l = list.find((x) => x.id === r.id);
          if (!l || (r.updated || 0) > (l.updated || 0)) {
            const merged = Object.assign({}, l || {}, { id: r.id, title: r.title, qmd: r.qmd, created: r.created, updated: r.updated, github: r.github || (l && l.github) || null });
            merged.assets = (l && l.assets) || {};
            if ((r.assets || []).some((p) => !merged.assets[p])) merged.assetsMissing = true;
            list = list.filter((x) => x.id !== r.id).concat([merged]);
            Local.put(merged);
          }
        }
        for (const l of list) if (!remote.some((r) => r.id === l.id)) cloudSave(l);
      } catch (e) { setChip('error', 'Espace en ligne injoignable, copie locale utilisée'); }
    }
    list.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    return list;
  }

  /* ------------------------------------------------------------------ */
  /* Ressources du dépôt amont                                           */
  /* ------------------------------------------------------------------ */
  // Certains hébergeurs ne servent pas .yml, .lua ou .scss : le manifeste peut alors indiquer
  // sous quel nom (contenu identique) le fichier du dépôt est disponible.
  const served = (path) => UP + encodePath(((state.manifest || {}).served || {})[path] || path);
  async function fetchText(path) { const r = await fetch(served(path)); if (!r.ok) throw new Error(path + ' : ' + r.status); return r.text(); }

  async function loadUpstream() {
    try { const r = await fetch('generated/manifest.json'); if (r.ok) state.manifest = await r.json(); } catch (e) { /* manifeste absent */ }
    state.fileSet = new Set(state.manifest.files || []);
    const jobs = [
      fetchText(EXT_YML).then((t) => { const y = jsyaml.load(t); state.ext = (((y || {}).contributes || {}).formats || {}).revealjs || {}; }),
      fetchText('_extensions/insee-clair/toc-slide.html').then((t) => { state.tocTemplate = t.replace(/<!--[\s\S]*?-->/g, '').trim(); }),
      fetchText('_extensions/insee-clair/toc-style.html').then((t) => { state.tocStyle = t.replace(/<!--[\s\S]*?-->/g, '').trim(); }),
      fetchText('modulesCompl/footer.html').then((t) => {
        const doc = new DOMParser().parseFromString(t, 'text/html');
        const f = doc.getElementById('footerPersonnalise');
        if (f) { f.querySelectorAll('img').forEach((im) => { const s = im.getAttribute('src'); if (s && !/^(https?:|data:)/.test(s)) im.setAttribute('src', UP + encodePath(s)); }); state.footer = f.outerHTML; }
      }),
      fetchText('_variables.yml').then((t) => { state.vars = jsyaml.load(t) || {}; }).catch(() => {}),
    ];
    const res = await Promise.allSettled(jobs);
    const failed = res.filter((r) => r.status === 'rejected');
    const up = state.manifest.upstream || {};
    const ref = up.commit ? `@ ${up.commit.slice(0, 7)}` : '';
    const link = $('#st-upstream');
    link.textContent = `Modèle : InseeFrLab/quarto-insee-extension ${ref}`.trim();
    if (up.commit) link.href = `https://github.com/InseeFrLab/quarto-insee-extension/tree/${up.commit}`;
    link.title = up.date ? `Version du dépôt utilisée : ${new Date(up.date).toLocaleDateString('fr-FR')}, fichiers lus sans modification` : 'Fichiers du dépôt lus sans modification';
    $('#help-upstream').textContent = up.commit
      ? `Aperçu construit avec le dépôt InseeFrLab/quarto-insee-extension, commit ${up.commit.slice(0, 7)}${up.date ? ' du ' + new Date(up.date).toLocaleDateString('fr-FR') : ''}. Ses fichiers sont utilisés tels quels.`
      : 'Aperçu construit avec les fichiers du dépôt InseeFrLab/quarto-insee-extension, utilisés tels quels.';
    if (failed.length) toast('Certains fichiers du modèle Insee n\'ont pas pu être lus : l\'aperçu peut être incomplet.', 5000);
  }

  function resolve(path) {
    if (!path) return null;
    let p = path.replace(/^\.\//, '');
    const d = state.deck;
    if (d && d.assets && d.assets[p]) return d.assets[p];
    if (state.fileSet.has(p)) return UP + encodePath(p);
    try { const dec = decodeURI(p); if (state.fileSet.has(dec)) return UP + encodePath(dec); if (d && d.assets && d.assets[dec]) return d.assets[dec]; } catch (e) { /* URI invalide */ }
    if (!state.manifest.files || !state.manifest.files.length) return UP + encodePath(p); // pas de manifeste : on tente
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Conversion et aperçu                                                */
  /* ------------------------------------------------------------------ */
  function revealConfig(meta) {
    const keys = ['slide-number', 'progress', 'controls', 'controls-layout', 'controls-tutorial', 'controls-back-arrows', 'navigation-mode',
      'transition', 'transition-speed', 'background-transition', 'width', 'height', 'margin', 'loop', 'rtl', 'show-slide-number'];
    const cfg = { controls: true, width: 1920, height: 1080, margin: 0.1, slideNumber: 'c/t', navigationMode: 'linear' };
    for (const k of keys) {
      const v = meta[k] !== undefined ? meta[k] : state.ext[k];
      if (v !== undefined) cfg[k.replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = v;
    }
    if (cfg.slideNumber === true) cfg.slideNumber = 'c/t';
    return cfg;
  }

  function parseNow() {
    const p = QMD.parse(ta.value, { ext: state.ext, resolve, tocTemplate: state.tocTemplate, tocStyle: state.tocStyle, vars: state.vars, projectEcho: false });
    state.parsed = p;
    return p;
  }

  function sendFrame(msg) { try { frame.contentWindow.postMessage(Object.assign({ source: 'qie-editor' }, msg), '*'); } catch (e) { /* cadre absent */ } }

  function slideAtCursor() {
    const p = state.parsed; if (!p) return null;
    const line = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
    let best = p.slides[0] || null;
    for (const s of p.slides) {
      if (s.kind === 'title' || s.kind === 'toc') { if (line < p.bodyStart) return p.slides[0]; continue; }
      if (s.line <= line) best = s;
    }
    return best;
  }

  function refresh(force) {
    const p = parseNow();
    const target = (state.follow && slideAtCursor()) || state.current;
    const meta = p.meta || {};
    const logo = meta.logo !== undefined ? meta.logo : state.ext.logo;
    if (state.frameBooted) {
      sendFrame({ type: 'render', html: p.html, config: revealConfig(meta), hasMath: p.hasMath, footer: state.footer, logo: logo ? resolve(String(logo)) : '', target: target ? { h: target.h, v: target.v } : null });
    }
    renderOutline(); renderChecks(); renderNotes();
    $('#st-slide').textContent = `${p.slides.length} diapositive${p.slides.length > 1 ? 's' : ''}`;
    if (force) state.lastGoto = '';
  }

  let refreshTimer = null;
  function onInput() {
    updateHighlight();
    clearTimeout(refreshTimer); refreshTimer = setTimeout(() => refresh(false), 220);
    scheduleSave();
  }

  function followCursor() {
    updatePos();
    if (!state.follow || !state.parsed) return;
    const s = slideAtCursor(); if (!s) return;
    const key = s.h + ':' + s.v;
    if (key === state.lastGoto) return;
    state.lastGoto = key;
    sendFrame({ type: 'goto', h: s.h, v: s.v });
  }

  function updatePos() {
    const before = ta.value.slice(0, ta.selectionStart);
    const line = before.split('\n').length;
    const col = ta.selectionStart - before.lastIndexOf('\n');
    $('#st-pos').textContent = `Ligne ${line}, col. ${col}`;
  }

  window.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'qie-preview' || e.source !== frame.contentWindow) return;
    if (m.type === 'boot') { state.frameBooted = true; if (state.deck) refresh(true); }
    else if (m.type === 'ready') { state.frameReady = true; }
    else if (m.type === 'slide') {
      state.current = { h: m.h, v: m.v }; state.total = m.total;
      $('#counter').textContent = `${m.index + 1} / ${m.total}`;
      renderOutline(); renderNotes();
    } else if (m.type === 'escape') stopPresent();
  });

  /* ------------------------------------------------------------------ */
  /* Panneaux : plan, notes, vérifications                               */
  /* ------------------------------------------------------------------ */
  const BG_THUMB = {
    backgroundTitre_bleu: '2_Template-INSEE-Clair_Intercalaire1.svg', backgroundTitre_violet: '2_Template-INSEE-Clair_Intercalaire2.svg',
    backgroundTitre_jaune: '2_Template-INSEE-Clair_Intercalaire3.svg', backgroundTitre_vert: '2_Template-INSEE-Clair_Intercalaire4.svg',
    backgroundStandard: '3_Template-INSEE-Clair_Page-blanche.svg', backgroundStandard_bleu: '3_Template-INSEE-Clair_Page-blanche-cercle1.svg',
    backgroundStandard_violet: '3_Template-INSEE-Clair_Page-blanche-cercle2.svg', backgroundStandard_jaune: '3_Template-INSEE-Clair_Page-blanche-cercle3.svg',
    backgroundStandard_vert: '3_Template-INSEE-Clair_Page-blanche-cercle4.svg', backgroundStandard_multi: '3_Template-INSEE-Clair_Page-blanche-cercle5.svg',
    backgroundPageFinale: '6_Template-INSEE-Clair_Diapo-finale.svg', title: '1_Template-INSEE-Clair_premiere-page.svg', toc: '3_Template-INSEE-Clair_Page-blanche.svg',
  };
  const bgUrl = (file) => UP + '_extensions/insee-clair/ressources/revealJs/' + file;

  function renderOutline() {
    const p = state.parsed; if (!p) return;
    const ol = $('#outline');
    let n = 0;
    const html = p.slides.map((s, i) => {
      n++;
      const isCur = s.h === state.current.h && (s.v || 0) === (state.current.v || 0);
      const bgKey = s.kind === 'title' ? 'title' : s.kind === 'toc' ? 'toc' : (s.classes || []).find((c) => BG_THUMB[c]);
      const bg = bgKey ? `style="background-image:url('${bgUrl(BG_THUMB[bgKey])}')"` : '';
      let label = s.title;
      if (s.kind === 'title') label = `<em>Titre</em> ${esc(s.title)}`;
      else if (s.kind === 'toc') label = `<em>Sommaire</em>`;
      else if (s.id === 'pageDeFin') label = '<em>Page de fin</em>';
      else label = s.title ? esc((s.number ? s.number + '  ' : '') + s.title) : '<em>Sans titre</em>';
      const cls = [s.kind === 'chapter' ? 'chapter' : '', s.kind === 'slide' && s.v > 0 ? 'sub' : '', isCur ? 'current' : ''].join(' ').trim();
      return `<li class="${cls}" data-i="${i}" tabindex="0"><span class="n">${n}</span><span class="t">${label}</span><span class="bg" ${bg}></span></li>`;
    }).join('');
    if (ol.innerHTML !== html) ol.innerHTML = html;
    const cur = ol.querySelector('.current'); if (cur && cur.scrollIntoViewIfNeeded) cur.scrollIntoViewIfNeeded(false);
  }

  function gotoSlide(s) {
    const lines = ta.value.split('\n');
    let pos = 0; for (let i = 0; i < s.line && i < lines.length; i++) pos += lines[i].length + 1;
    ta.focus(); ta.setSelectionRange(pos, pos);
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 22;
    ta.scrollTop = Math.max(0, s.line * lh - 60);
    syncScroll();
    state.lastGoto = '';
    sendFrame({ type: 'goto', h: s.h, v: s.v || 0 });
    updatePos();
  }

  $('#outline').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]'); if (!li) return;
    gotoSlide(state.parsed.slides[Number(li.dataset.i)]);
  });
  $('#outline').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const li = e.target.closest('li[data-i]'); if (li) gotoSlide(state.parsed.slides[Number(li.dataset.i)]); } });

  function renderNotes() {
    const p = state.parsed; if (!p) return;
    const s = p.slides.find((x) => x.h === state.current.h && (x.v || 0) === (state.current.v || 0));
    const box = $('#notes');
    box.innerHTML = s && s.notes ? esc(s.notes) : '<span class="empty">Pas de notes pour cette diapo. Menu Insérer, « Notes orateur » pour en ajouter : elles s\'affichent dans la vue orateur (touche s) du rendu Quarto.</span>';
  }

  function renderChecks() {
    const p = state.parsed; if (!p) return;
    const ul = $('#checks');
    const warns = p.checks.filter((c) => c.level === 'warn').length;
    const b = $('#checks-badge'); b.hidden = !warns; b.textContent = warns;
    if (!p.checks.length) { ul.innerHTML = '<li class="ok"><span>Aucun point d\'attention : la structure suit les conventions du modèle Insee.</span><span></span></li>'; return; }
    ul.innerHTML = p.checks.map((c, i) => {
      const acts = [];
      if (c.code === 'ids') acts.push('<button class="btn" type="button" data-fix="renumber">Renuméroter</button>');
      if (c.code === 'fin') acts.push('<button class="btn" type="button" data-fix="end">Ajouter</button>');
      if (c.line != null) acts.push(`<button class="btn ghost" type="button" data-line="${c.line}">Ligne ${c.line + 1}</button>`);
      return `<li class="${c.level}"><span>${esc(c.msg)}</span><span class="acts">${acts.join('')}</span></li>`;
    }).join('');
  }
  $('#checks').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fix === 'renumber') doRenumber();
    else if (b.dataset.fix === 'end') insertSnippet('end');
    else if (b.dataset.line) gotoSlide({ line: Number(b.dataset.line), h: state.current.h, v: state.current.v });
  });

  /* ------------------------------------------------------------------ */
  /* Éditeur : coloration                                                */
  /* ------------------------------------------------------------------ */
  function hlInline(e) {
    return e
      .replace(/(`[^`]+`)/g, '<span class="ic">$1</span>')
      .replace(/\]\{([^{}]*)\}/g, ']<span class="sp">{$1}</span>')
      .replace(/(\$\$?)([^$]+)\1/g, '<span class="ic">$1$2$1</span>');
  }
  function hlHead(e, cls) {
    const m = /(\{[^{}]*\})\s*$/.exec(e);
    if (m) return `<span class="${cls}">${e.slice(0, m.index)}<span class="at">${m[1]}</span></span>${e.slice(m.index + m[1].length)}`;
    return `<span class="${cls}">${e}</span>`;
  }
  function highlightAll(text) {
    const lines = text.split('\n');
    const out = [];
    let fm = lines[0] && lines[0].trim() === '---' ? 1 : 0;
    let fence = null; let comment = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; const e = esc(l);
      if (fm === 1) {
        if (i === 0) { out.push(`<span class="fm">${e}</span>`); continue; }
        if (/^(---|\.\.\.)\s*$/.test(l)) { fm = 2; out.push(`<span class="fm">${e}</span>`); continue; }
        const m = /^(\s*-?\s*)([\w.-]+)(\s*:)(.*)$/.exec(e);
        out.push(m ? `${m[1]}<span class="yk">${m[2]}</span>${m[3]}<span class="ys">${m[4]}</span>` : `<span class="ys">${e}</span>`);
        continue;
      }
      if (fence) {
        out.push(`<span class="cf">${e}</span>`);
        const c = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(l); if (c && c[1][0] === fence[0] && c[1].length >= fence.length) fence = null;
        continue;
      }
      if (comment) { out.push(`<span class="cm">${e}</span>`); if (l.includes('-->')) comment = false; continue; }
      const f = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
      if (f) { fence = f[1]; out.push(`<span class="cf">${e}</span>`); continue; }
      if (/^\s*<!--/.test(l)) { out.push(`<span class="cm">${e}</span>`); if (!l.includes('-->')) comment = true; continue; }
      if (/^#\s/.test(l) || l === '#') { out.push(hlHead(e, 'h1')); continue; }
      if (/^##\s/.test(l) || l === '##') { out.push(hlHead(e, 'h2')); continue; }
      if (/^#{3,6}\s/.test(l)) { out.push(hlHead(e, 'h3')); continue; }
      const d = /^(\s{0,3}:{3,})(.*)$/.exec(e);
      if (d) { out.push(`<span class="dv">${d[1]}</span><span class="at">${d[2]}</span>`); continue; }
      const li = /^(\s*)([-*+]|\d+\.)(\s+)(.*)$/.exec(e);
      if (li) { out.push(`${li[1]}<span class="li">${li[2]}</span>${li[3]}${hlInline(li[4])}`); continue; }
      out.push(hlInline(e));
    }
    return out.join('\n') + '\n ';
  }
  let hlRaf = 0;
  function updateHighlight() {
    cancelAnimationFrame(hlRaf);
    hlRaf = requestAnimationFrame(() => { hl.innerHTML = highlightAll(ta.value); syncScroll(); });
  }
  function syncScroll() { hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; }

  ta.addEventListener('input', onInput);
  ta.addEventListener('scroll', syncScroll);
  ['keyup', 'click', 'select'].forEach((ev) => ta.addEventListener(ev, followCursor));

  /* ------------------------------------------------------------------ */
  /* Éditeur : insertions                                                */
  /* ------------------------------------------------------------------ */
  function replaceRange(start, end, text, selFrom, selTo) {
    ta.focus();
    ta.setSelectionRange(start, end);
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok || ta.value.slice(start, start + text.length) !== text) { ta.setRangeText(text, start, end, 'end'); onInput(); }
    if (selFrom != null) ta.setSelectionRange(selFrom, selTo == null ? selFrom : selTo);
    followCursor();
  }

  /** Insère un bloc sur ses propres lignes. where: 'cursor' | 'slideEnd' | 'docEnd'. placeholder : texte à sélectionner. */
  function insertBlock(block, where, placeholder) {
    const v = ta.value;
    let pos = ta.selectionStart;
    if (where === 'docEnd') pos = v.length;
    else if (where === 'slideEnd') {
      const lines = v.split('\n');
      const curLine = v.slice(0, pos).split('\n').length - 1;
      const p = state.parsed;
      let nextLine = lines.length;
      if (p) {
        const startBody = p.bodyStart;
        const heads = p.slides.filter((s) => s.kind !== 'title' && s.kind !== 'toc').map((s) => s.line).filter((l) => l > Math.max(curLine, startBody - 1));
        if (heads.length) nextLine = Math.min(...heads);
        if (curLine < startBody && p.slides.some((s) => s.kind === 'chapter' || s.kind === 'slide')) {
          const first = p.slides.find((s) => s.kind === 'chapter' || s.kind === 'slide');
          nextLine = first.line;
        }
        // ne pas insérer après la page de fin : avant elle
        const fin = p.slides.find((s) => s.id === 'pageDeFin');
        if (fin && nextLine > fin.line && curLine >= fin.line) nextLine = fin.line;
      }
      pos = 0; for (let i = 0; i < nextLine && i < lines.length; i++) pos += lines[i].length + 1;
      if (nextLine >= lines.length) pos = v.length;
    } else {
      // début de la ligne suivante si on est au milieu d'une ligne
      const lineEnd = v.indexOf('\n', pos);
      const lineStart = v.lastIndexOf('\n', pos - 1) + 1;
      const curLineText = v.slice(lineStart, lineEnd < 0 ? v.length : lineEnd);
      // sur un titre de diapo, on insère sous le titre (dans la diapo) et non avant
      if (v.slice(lineStart, pos).trim() !== '' || /^#{1,2}(\s|$)/.test(curLineText)) pos = lineEnd < 0 ? v.length : lineEnd + 1;
      else pos = lineStart;
    }
    const before = v.slice(0, pos); const after = v.slice(pos);
    let pre = ''; let post = '';
    if (before.length && !before.endsWith('\n\n')) pre = before.endsWith('\n') ? '\n' : '\n\n';
    if (after.length && !after.startsWith('\n')) post = '\n\n'; else if (after.startsWith('\n') && !after.startsWith('\n\n')) post = '\n';
    if (!after.length) post = '\n';
    const text = pre + block.replace(/\n+$/, '') + post;
    let s = pos + text.length - post.length; let e = s;
    if (placeholder) { const k = text.indexOf(placeholder); if (k >= 0) { s = pos + k; e = s + placeholder.length; } }
    replaceRange(pos, pos, text, s, e);
    refresh(true);
  }

  function wrapSelection(before, after, placeholder) {
    const s = ta.selectionStart; const e = ta.selectionEnd;
    const sel = ta.value.slice(s, e) || placeholder || 'texte';
    replaceRange(s, e, before + sel + after, s + before.length, s + before.length + sel.length);
  }
  const wrapSpan = (cls, ph) => wrapSelection('[', `]{${cls}}`, ph);

  function context() {
    const p = state.parsed || { slides: [] };
    const line = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
    const chapters = p.slides.filter((s) => s.kind === 'chapter');
    let ch = null; for (const c of chapters) if (c.line <= line) ch = c;
    const chIndex = ch ? chapters.indexOf(ch) : Math.max(0, chapters.length - 1);
    if (!ch && chapters.length) ch = chapters[chapters.length - 1];
    const nextCh = ch ? chapters[chapters.indexOf(ch) + 1] : null;
    const inCh = ch ? p.slides.filter((s) => s.kind === 'slide' && s.id !== 'pageDeFin' && s.line > ch.line && (!nextCh || s.line < nextCh.line)).length : 0;
    return { chapters: chapters.length, chIndex, chTitle: ch ? ch.title : 'Titre du chapitre', nextSec: inCh + 1 };
  }

  const SNIPS = {
    chapter(color) {
      const c = context();
      return [`# Titre du chapitre {#chapters_${c.chapters} .backgroundTitre_${color}}`, 'slideEnd', 'Titre du chapitre'];
    },
    slide(bg) {
      const c = context();
      const cls = bg ? `.backgroundStandard${bg === 'blanc' ? '' : '_' + bg}` : '.backgroundStandard';
      return [`## Titre de la diapo {#section_${c.chIndex}_${c.nextSec} ${cls}}

:::{.enteteAvecTitre}
${c.chTitle}
:::

- Premier point
- Deuxième point`, 'slideEnd', 'Titre de la diapo'];
    },
    hiddenTitle() {
      const c = context();
      return [`## Titre caché {#section_${c.chIndex}_${c.nextSec} .backgroundStandard .titreTransparent}

:::{.enteteAvecTitre}
${c.chTitle}
:::

::::{.rehausserContenuSansTitre}
Contenu de la diapo
::::`, 'slideEnd', 'Contenu de la diapo'];
    },
    end() { return [END_SLIDE, 'docEnd', 'Prénom Nom']; },
    cols(a, b, c3) {
      const col = (w, t) => `::: {.column width="${w}%"}\n${t}\n:::`;
      const parts = c3 ? [col(32, 'Colonne 1'), col(32, 'Colonne 2'), col(32, 'Colonne 3')] : [col(a, 'Colonne de gauche'), col(b, 'Colonne de droite')];
      return [`:::: columns\n${parts.join('\n\n')}\n::::`, 'cursor', c3 ? 'Colonne 1' : 'Colonne de gauche'];
    },
    arrows() { return [':::{.listeSansPuceNiveau1}\n- [Premier point]{.puceListFleche}\n- [Deuxième point]{.puceListFleche}\n:::', 'cursor', 'Premier point']; },
    lift(withTitle) { return [`::::{.rehausserContenu${withTitle ? 'AvecTitre' : 'SansTitre'}}\nContenu remonté\n::::`, 'cursor', 'Contenu remonté']; },
    callout(type, title) { return [`:::{.callout-${type}}\n## ${title}\nTexte de l'encadré\n:::`, 'cursor', 'Texte de l\'encadré']; },
    box(color, full) { return [`[Texte encadré]{${full ? '.full-width ' : ''}.content-box-${color}}`, 'cursor', 'Texte encadré']; },
    table() { return ['| Colonne 1 | Colonne 2 | Colonne 3 |\n|:----------|----------:|----------:|\n| Ligne 1   | 0         | 0         |\n| Ligne 2   | 0         | 0         |\n\n[Source : Insee.]{.tiny .gray}', 'cursor', 'Colonne 1']; },
    equation() { return ['$$\nTCAM = \\sqrt[n]{\\frac{V_{fin}}{V_{début}}} - 1\n$$', 'cursor', 'TCAM = \\sqrt[n]{\\frac{V_{fin}}{V_{début}}} - 1']; },
    rchunk() { return ['```{r}\n#| label: mon-graphique\n#| fig-cap: "Légende du graphique"\nlibrary(ggplot2)\nggplot(mtcars, aes(wt, mpg)) + geom_point()\n```', 'cursor', 'mon-graphique']; },
    code() { return ['```r\nlibrary(sf)\ncommunes <- st_read("communes.gpkg")\n```', 'cursor', 'library(sf)']; },
    notes() { return ['::: {.notes}\nCe que je dis à l\'oral sur cette diapo.\n:::', 'slideEnd', 'Ce que je dis à l\'oral sur cette diapo.']; },
    fragment() { return [':::{.fragment}\nApparaît au clic suivant\n:::', 'cursor', 'Apparaît au clic suivant']; },
    incremental() { return [':::{.incremental}\n- Point affiché au premier clic\n- Point affiché au deuxième clic\n:::', 'cursor', 'Point affiché au premier clic']; },
  };

  const STRUCTURE = new Set(['chapter', 'slide', 'hiddenTitle', 'end']);
  function insertSnippet(name, ...args) {
    const conform = state.parsed && !state.parsed.checks.some((c) => c.code === 'ids');
    const r = SNIPS[name](...args);
    insertBlock(r[0], r[1], r[2]);
    // si le document suivait la convention d'identifiants, on la maintient après l'ajout
    if (STRUCTURE.has(name) && conform) {
      const at = ta.selectionStart; const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      const rn = QMD.renumber(ta.value);
      if (rn.changed) {
        let k = sel ? rn.text.indexOf(sel, Math.max(0, at - 80)) : -1; if (k < 0) k = Math.min(at, rn.text.length);
        replaceRange(0, ta.value.length, rn.text, k, k + (sel ? sel.length : 0));
        refresh(true);
        toast(`Identifiants renumérotés (${rn.changed}) pour garder la convention chapters_N / section_N_M.`);
      }
    }
  }

  /* menus de la barre d'outils */
  const SWATCH = (bg, title, sub, act) => `<button role="menuitem" type="button" data-act="${act}"><img alt="" src="${bgUrl(bg)}"><span><b>${title}</b>${sub ? `<br><small>${sub}</small>` : ''}</span></button>`;
  const ITEM = (act, title, sub) => `<button role="menuitem" type="button" class="plain" data-act="${act}"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</button>`;
  const PALETTE = ['B6', 'B5', 'B4', 'B3', 'B2', 'B1', 'J6', 'J4', 'J3', 'J2', 'J1', 'G6', 'G5', 'G3', 'G1', 'R4', 'R3', 'R2', 'R1', 'T4', 'T3', 'T2', 'T1', 'P4', 'P3', 'P2', 'P1', 'V4', 'V3', 'V2', 'V1'];
  const PALETTE_HEX = { B6: '#0C3A5A', B5: '#0F417A', B4: '#286AC7', B3: '#5B8ED4', B2: '#8DB0E1', B1: '#C4E1FF', J6: '#D98C07', J4: '#FFC300', J3: '#FBD616', J2: '#FFE58E', J1: '#FDF0C9', G6: '#2D363F', G5: '#646363', G3: '#B0AEAE', G1: '#E8E8E8', R4: '#AD1638', R3: '#E4003A', R2: '#EB617F', R1: '#F5B8C2', T4: '#0C6876', T3: '#008085', T2: '#0AACAB', T1: '#97CFD0', P4: '#633251', P3: '#954577', P2: '#B06293', P1: '#CA8CB3', V4: '#068043', V3: '#1CA459', V2: '#4BB375', V1: '#8BC8A4' };

  function buildMenus() {
    $('#m-chapter').innerHTML = '<div class="mlabel">Page de titre de chapitre</div>'
      + SWATCH('2_Template-INSEE-Clair_Intercalaire1.svg', 'Bleu', '.backgroundTitre_bleu', 'chapter:bleu')
      + SWATCH('2_Template-INSEE-Clair_Intercalaire2.svg', 'Violet', '.backgroundTitre_violet', 'chapter:violet')
      + SWATCH('2_Template-INSEE-Clair_Intercalaire3.svg', 'Jaune', '.backgroundTitre_jaune', 'chapter:jaune')
      + SWATCH('2_Template-INSEE-Clair_Intercalaire4.svg', 'Vert', '.backgroundTitre_vert', 'chapter:vert');
    $('#m-slide').innerHTML = '<div class="mlabel">Diapo standard</div>'
      + SWATCH('3_Template-INSEE-Clair_Page-blanche.svg', 'Fond blanc', '.backgroundStandard', 'slide:blanc')
      + SWATCH('3_Template-INSEE-Clair_Page-blanche-cercle1.svg', 'Cercle bleu', '.backgroundStandard_bleu', 'slide:bleu')
      + SWATCH('3_Template-INSEE-Clair_Page-blanche-cercle2.svg', 'Cercle violet', '.backgroundStandard_violet', 'slide:violet')
      + SWATCH('3_Template-INSEE-Clair_Page-blanche-cercle3.svg', 'Cercle jaune', '.backgroundStandard_jaune', 'slide:jaune')
      + SWATCH('3_Template-INSEE-Clair_Page-blanche-cercle4.svg', 'Cercle vert', '.backgroundStandard_vert', 'slide:vert')
      + SWATCH('3_Template-INSEE-Clair_Page-blanche-cercle5.svg', 'Cercle multicolore', '.backgroundStandard_multi', 'slide:multi')
      + '<hr>' + ITEM('hiddenTitle', 'Titre caché, contenu remonté', '.titreTransparent + .rehausserContenuSansTitre');
    $('#m-layout').innerHTML = '<div class="mlabel">Colonnes</div>'
      + ITEM('cols:50:50', 'Deux colonnes égales', '50 % / 50 %') + ITEM('cols:40:60', 'Étroite, large', '40 % / 60 %')
      + ITEM('cols:60:40', 'Large, étroite', '60 % / 40 %') + ITEM('cols:30:70', 'Très étroite, très large', '30 % / 70 %') + ITEM('cols3', 'Trois colonnes')
      + '<hr><div class="mlabel">Listes et placement</div>'
      + ITEM('arrows', 'Liste à flèches', '.listeSansPuceNiveau1 + .puceListFleche')
      + ITEM('incremental', 'Liste progressive', 'un point par clic')
      + ITEM('lift:1', 'Remonter le contenu', '.rehausserContenuAvecTitre, diapo chargée');
    $('#m-box').innerHTML = '<div class="mlabel">Encadrés du modèle</div>'
      + ITEM('box:yellow', 'Encadré jaune', '.content-box-yellow') + ITEM('box:red', 'Encadré rouge', '.content-box-red')
      + ITEM('box:green', 'Encadré vert', '.content-box-green') + ITEM('boxfull:yellow', 'Encadré pleine largeur', '.full-width .content-box-yellow')
      + '<hr><div class="mlabel">Blocs Quarto</div>'
      + ITEM('callout:note:Note', 'Note', '.callout-note') + ITEM('callout:tip:Astuce', 'Astuce', '.callout-tip')
      + ITEM('callout:warning:Attention', 'Attention', '.callout-warning') + ITEM('callout:important:Important', 'Important', '.callout-important');
    $('#m-text').innerHTML = '<div class="mlabel">Taille (sur la sélection)</div>'
      + '<div class="row">' + [['tiny', 'Très petit'], ['small', 'Petit'], ['large', 'Grand'], ['Large', 'Très grand'], ['bold', 'Gras'], ['bolder', 'Très gras']].map(([c, t]) => `<button type="button" data-act="span:.${c}">${t}</button>`).join('') + '</div>'
      + '<div class="mlabel">Couleurs Insee du texte</div>'
      + '<div class="row">' + [['bleu_insee', '#0f417a'], ['rouge_insee', '#e4003a'], ['vert_insee', '#1ca459'], ['jaune_insee', '#fdc218'], ['gray', 'gray']].map(([c, h]) => `<button type="button" data-act="span:.${c}" title=".${c}"><span style="color:${h};font-weight:700">Aa</span>&nbsp;${c.replace('_insee', '')}</button>`).join('') + '</div>'
      + '<div class="mlabel">Surligner avec la palette</div>'
      + '<div class="row">' + PALETTE.map((c) => `<button type="button" class="dotc" data-act="span:.${c}" title=".${c}" style="background:${PALETTE_HEX[c]}"></button>`).join('') + '</div>'
      + '<hr>' + ITEM('span:.souligneRouge', 'Souligné rouge', '.souligneRouge') + ITEM('footnote', 'Note de bas de page', '^[texte]') + ITEM('link', 'Lien…');
    $('#m-insert').innerHTML = ITEM('image', 'Image…', 'depuis l\'ordinateur ou les logos du dépôt')
      + ITEM('table', 'Tableau') + ITEM('equation', 'Équation', 'LaTeX entre $$')
      + ITEM('rchunk', 'Bloc de code R exécuté', 'résultat calculé au rendu') + ITEM('code', 'Code affiché', 'sans exécution')
      + '<hr>' + ITEM('notes', 'Notes orateur', 'visibles dans la vue orateur') + ITEM('fragment', 'Apparition au clic', '.fragment');
  }

  async function runAct(act) {
    const [name, a, b, c] = act.split(':');
    switch (name) {
      case 'chapter': insertSnippet('chapter', a); break;
      case 'slide': insertSnippet('slide', a); break;
      case 'hiddenTitle': insertSnippet('hiddenTitle'); break;
      case 'cols': insertSnippet('cols', Number(a), Number(b)); break;
      case 'cols3': insertSnippet('cols', 0, 0, true); break;
      case 'arrows': case 'table': case 'equation': case 'rchunk': case 'code': case 'notes': case 'fragment': case 'incremental': insertSnippet(name); break;
      case 'lift': insertSnippet('lift', a === '1'); break;
      case 'box': insertSnippet('box', a, false); break;
      case 'boxfull': insertSnippet('box', a, true); break;
      case 'callout': insertSnippet('callout', a, b); break;
      case 'span': wrapSpan(a); break;
      case 'footnote': wrapSelection('^[', ']', 'texte de la note'); break;
      case 'link': {
        const url = await ask('Insérer un lien', 'Adresse (https://…)', 'https://www.insee.fr/');
        if (url) wrapSelection('[', `](${url})`, 'texte du lien');
        break;
      }
      case 'image': openImageDialog(); break;
      case 'copy-qmd': copyQmd(); break;
      case 'dl-qmd': downloadQmd(); break;
      case 'dl-zip': downloadZip(); break;
      case 'gh-publish': openGitHub('publish'); break;
      case 'renumber': doRenumber(); break;
      default: break;
    }
  }

  function closeMenus(except) {
    $$('.menu').forEach((m) => { if (m !== except) m.hidden = true; });
    $$('[aria-expanded="true"]').forEach((b) => { if (!except || b.nextElementSibling !== except) b.setAttribute('aria-expanded', 'false'); });
  }
  document.addEventListener('click', (e) => {
    const opener = e.target.closest('[data-menu], #btn-export');
    if (opener) {
      const m = opener.id === 'btn-export' ? $('#menu-export') : document.getElementById(opener.dataset.menu);
      const open = m.hidden;
      closeMenus(m); m.hidden = !open; opener.setAttribute('aria-expanded', String(open));
      if (open) { const first = m.querySelector('button'); if (first) first.focus({ preventScroll: true }); }
      return;
    }
    const item = e.target.closest('.menu [data-act]');
    if (item) { closeMenus(); runAct(item.dataset.act); return; }
    if (!e.target.closest('.menu')) closeMenus();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
  $$('[data-snip]').forEach((b) => b.addEventListener('click', () => insertSnippet(b.dataset.snip)));
  $$('[data-wrap]').forEach((b) => b.addEventListener('click', () => wrapSelection(b.dataset.wrap, b.dataset.wrap, 'texte')));

  ta.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      const s = ta.selectionStart; const en = ta.selectionEnd;
      if (s === en && !e.shiftKey) replaceRange(s, en, '  ', s + 2);
      else {
        const v = ta.value; const ls = v.lastIndexOf('\n', s - 1) + 1; const block = v.slice(ls, en);
        const nb = e.shiftKey ? block.replace(/^ {1,2}/gm, '') : block.replace(/^/gm, '  ');
        replaceRange(ls, en, nb, ls, ls + nb.length);
      }
      return;
    }
    if (mod && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); wrapSelection('**', '**', 'texte'); }
    else if (mod && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); wrapSelection('*', '*', 'texte'); }
    else if (mod && (e.key === 's' || e.key === 'S')) { e.preventDefault(); clearTimeout(saveTimer); saveNow(); }
    else if (mod && e.key === 'Enter') { e.preventDefault(); startPresent(); }
  });

  /* ------------------------------------------------------------------ */
  /* Renumérotation                                                      */
  /* ------------------------------------------------------------------ */
  function doRenumber() {
    const r = QMD.renumber(ta.value);
    if (!r.changed) { toast('Les identifiants suivent déjà la convention chapters_N / section_N_M.'); return; }
    const pos = ta.selectionStart;
    replaceRange(0, ta.value.length, r.text, Math.min(pos, r.text.length));
    refresh(true);
    toast(`${r.changed} identifiant${r.changed > 1 ? 's' : ''} mis à jour.`);
  }

  /* ------------------------------------------------------------------ */
  /* Images                                                              */
  /* ------------------------------------------------------------------ */
  function openImageDialog() {
    const d = $('#dlg-image');
    $('#img-cap').value = '';
    renderLib('');
    d.showModal();
  }
  $$('#dlg-image .img-tabs [role="tab"]').forEach((t) => t.addEventListener('click', () => {
    $$('#dlg-image .img-tabs [role="tab"]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    $$('[data-ipanel]').forEach((p) => { p.hidden = p.dataset.ipanel !== t.dataset.itab; });
    if (t.dataset.itab === 'lib') $('#lib-search').focus();
  }));
  function imgMarkdown(path, alt) {
    const w = $('#img-width').value;
    const needsAngle = /[\s()<>]/.test(path);
    const dest = needsAngle ? `<${path}>` : path;
    return `![${(alt || '').replace(/[[\]]/g, '')}](${dest})${w ? `{width="${w}"}` : ''}`;
  }
  function libFiles() {
    return (state.manifest.files || []).filter((f) => /^img\/(pictogrammes|logo_Regions|logo_SSM|licences)\/.+\.(svg|png|jpe?g)$/i.test(f) && !/_CMJN\.jpe?g$/i.test(f));
  }
  function renderLib(q) {
    const all = libFiles();
    const terms = q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
    const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const list = all.filter((f) => terms.every((t) => norm(f).includes(t)));
    const shown = list.slice(0, 120);
    $('#lib-grid').innerHTML = shown.map((f) => {
      const name = f.split('/').pop().replace(/\.(svg|png|jpe?g)$/i, '').replace(/^Insee_|^LOGOS?_/, '').replace(/_SIGNATURE_RVB|_LOGO_RVB|_LOGO_SIGNATURE_RVB/, '').replace(/[_-]+/g, ' ');
      return `<button type="button" data-path="${esc(f)}" title="${esc(f)}"><img loading="lazy" alt="" src="${UP + encodePath(f)}"><span>${esc(name)}</span></button>`;
    }).join('');
    const hasPictos = all.some((f) => f.startsWith('img/pictogrammes/'));
    $('#lib-info').textContent = !all.length
      ? 'Aucun logo ni pictogramme du dépôt n\'est disponible dans cette version de l\'atelier.'
      : `${list.length} fichier${list.length > 1 ? 's' : ''}${list.length > shown.length ? `, ${shown.length} affichés : précisez la recherche` : ''}. Chemins identiques à ceux du dépôt.`
        + (hasPictos ? '' : ' Les pictogrammes Insee sont proposés dans la version GitHub Pages de l\'atelier.');
  }
  $('#lib-search').addEventListener('input', (e) => renderLib(e.target.value));
  $('#lib-grid').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-path]'); if (!b) return;
    $('#dlg-image').close();
    insertBlock(imgMarkdown(b.dataset.path, ''), 'cursor');
  });

  function readImage(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onerror = () => rej(new Error('Lecture impossible'));
      fr.onload = () => {
        const url = fr.result;
        if (/svg|gif/.test(file.type) || file.size < 300000) return res(url);
        const img = new Image();
        img.onload = () => {
          const max = 1920; const k = Math.min(1, max / Math.max(img.width, img.height));
          const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          const png = file.type === 'image/png';
          res(cv.toDataURL(png ? 'image/png' : 'image/jpeg', 0.86));
        };
        img.onerror = () => res(url);
        img.src = url;
      };
      fr.readAsDataURL(file);
    });
  }
  async function addImageFile(file) {
    if (!file || !/^image\//.test(file.type)) { toast('Ce fichier n\'est pas une image.'); return; }
    const data = await readImage(file);
    let base = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_');
    let path = 'img/' + base; let k = 1;
    while (state.deck.assets[path] && state.deck.assets[path] !== data) path = 'img/' + base.replace(/(\.[^.]+)?$/, `_${++k}$1`);
    state.deck.assets[path] = data;
    $('#dlg-image').close();
    insertBlock(imgMarkdown(path, $('#img-cap').value), 'cursor');
    saveNow();
    if (data.length > 240000 && Cloud.ready) toast('Image lourde : gardée dans ce navigateur et dans l\'export, mais pas synchronisée.', 4500);
  }
  $('#file-image').addEventListener('change', (e) => { addImageFile(e.target.files[0]); e.target.value = ''; });
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) addImageFile(f); });

  /* ------------------------------------------------------------------ */
  /* Exports                                                             */
  /* ------------------------------------------------------------------ */
  async function copyQmd() {
    const text = ta.value;
    try { await navigator.clipboard.writeText(text); toast('Code .qmd copié dans le presse-papiers.'); return; } catch (e) { /* repli */ }
    ta.focus(); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    toast(ok ? 'Code .qmd copié dans le presse-papiers.' : 'Copie refusée par le navigateur : le texte est sélectionné, utilisez Ctrl+C.');
  }

  async function saveFile(filename, blob) {
    if (inArtifact) {
      try {
        const dl = await window.claude.use('downloads');
        if (dl) { await dl.save({ filename, data: blob }); toast(`${filename} enregistré.`); return true; }
      } catch (e) {
        if (e && e.code === 'declined') { toast('Téléchargement annulé.'); return false; }
        if (e && e.code === 'rejected_extension') { toast('Ce format ne peut pas être téléchargé ici : utilisez le .zip ou la copie.'); return false; }
      }
      toast('Téléchargement indisponible ici : utilisez « Copier le code .qmd ».', 4000);
      return false;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }

  function downloadQmd() {
    saveFile(slugify(deckTitle(ta.value)) + '.qmd', new Blob([ta.value], { type: 'text/plain;charset=utf-8' }));
  }

  const QUARTO_YML = `# Projet généré par l'atelier Quarto pour le modèle Insee.
# Format fourni par l'extension InseeFrLab/quarto-insee-extension (_extensions/insee-clair).
project:
  type: default
  output-dir: _output
  resources:
    - "_extensions/"
    - "css/"
    - "img/"
    - "js/"
    - "modulesCompl/"

format:
  insee-clair-revealjs: default

fig-cap-location: bottom

from: markdown+emoji
lang: "fr"

execute:
  echo: false
  cache: false
  message: false
  warning: false
  error: true
`;

  function readme(up) {
    return `# ${deckTitle(ta.value)}

Projet Quarto exporté depuis l'atelier Quarto (outil non officiel) pour le modèle Insee.

## Faire le rendu

- RStudio : ouvrir ce dossier, ouvrir index.qmd, cliquer sur Render.
  Sur LS3/Onyxia, l'image RStudio « presentation-quarto » contient les dépendances.
- Terminal : quarto render index.qmd

Le support est écrit dans _output/index.html (fichier autonome, embed-resources).

## Contenu

- index.qmd : votre présentation
- _quarto.yml : configuration (format insee-clair-revealjs)
- _extensions/insee-clair, css/, js/, modulesCompl/, img/ : fichiers repris sans modification du dépôt
  https://github.com/InseeFrLab/quarto-insee-extension${up.commit ? `\n  (commit ${up.commit}${up.date ? ', ' + up.date.slice(0, 10) : ''})` : ''}

Pour les plugins du modèle (pointeur, confettis, fenêtres modales, verticator),
déposez plutôt index.qmd dans un clone du dépôt et lancez quarto render index.qmd.
`;
  }

  function dataUrlToBytes(u) {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(u); if (!m) return new Uint8Array();
    if (!m[2]) return new TextEncoder().encode(decodeURIComponent(m[3]));
    const bin = atob(m[3]); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function downloadZip() {
    saveNow();
    toast('Préparation du projet…', 8000);
    try {
      await loadScript(JSZIP_URL);
      const zip = new window.JSZip();
      const dir = slugify(deckTitle(ta.value));
      const root = zip.folder(dir);
      const files = new Set(state.manifest.zip || []);
      // images du dépôt citées dans le document (logos, pictogrammes…)
      const refs = ta.value.match(/(?:img|_extensions)\/[^\s)">}]+/g) || [];
      for (let r of refs) { try { r = decodeURI(r); } catch (e) { /* tel quel */ } if (state.fileSet.has(r)) files.add(r); }
      const angle = ta.value.match(/<((?:img|_extensions)\/[^>]+)>/g) || [];
      for (const a of angle) { const r = a.slice(1, -1); if (state.fileSet.has(r)) files.add(r); }
      const missing = [];
      await Promise.all(Array.from(files).map(async (f) => {
        const res = await fetch(served(f));
        if (!res.ok) { missing.push(f); return; }
        root.file(f, await res.arrayBuffer());
      }));
      for (const [p, data] of Object.entries(state.deck.assets || {})) if (ta.value.includes(p)) root.file(p, dataUrlToBytes(data));
      root.file('index.qmd', ta.value);
      root.file('_quarto.yml', QUARTO_YML);
      root.file('README.md', readme(state.manifest.upstream || {}));
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      if (missing.length) toast(`${missing.length} fichier(s) du modèle manquant(s) : ${missing.slice(0, 2).join(', ')}`, 5000);
      await saveFile(dir + '.zip', blob);
    } catch (e) {
      toast('Export impossible : ' + e.message, 5000);
    }
  }

  /* ------------------------------------------------------------------ */
  /* GitHub : proposer en pull request, réimporter (voir app/github.js)  */
  /* ------------------------------------------------------------------ */
  const GH_FOLDER = 'presentations';
  // fichiers ajoutés au dépôt cible s'ils manquent : chemin dans le dépôt -> fichier servi par l'atelier
  const GH_BOOTSTRAP = {
    '.github/workflows/presentations.yml': 'modele-depot/.github/workflows/presentations.yml',
    'outils/rendre.sh': 'modele-depot/outils/rendre.sh',
    'outils/_quarto.yml': 'modele-depot/outils/_quarto.yml',
    'README.md': 'modele-depot/README.md',
  };
  const ghToken = {
    get() { let t = ''; try { t = sessionStorage.getItem('qie:gh-token') || ''; } catch (e) { /* indisponible */ } try { t = t || localStorage.getItem('qie:gh-token') || ''; } catch (e) { /* indisponible */ } return t; },
    remembered() { try { return !!localStorage.getItem('qie:gh-token'); } catch (e) { return false; } },
    set(t, remember) {
      try { sessionStorage.setItem('qie:gh-token', t); } catch (e) { /* indisponible */ }
      try { if (remember && t) localStorage.setItem('qie:gh-token', t); else localStorage.removeItem('qie:gh-token'); } catch (e) { /* indisponible */ }
    },
  };
  // empreinte du contenu, pour savoir si une présentation a changé depuis sa dernière synchronisation
  function contentHash(d) {
    const s = d.qmd + '\u0000' + Object.keys(d.assets || {}).sort().map((k) => k + ':' + d.assets[k].length).join('|');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  }
  const ghLinkTo = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
  function ghSay(sel, html, kind) { const el = $(sel); el.innerHTML = html; el.dataset.kind = kind || ''; }
  function ghStatus(html, kind) { ghSay('#gh-status', html, kind); $('#gh-force').hidden = true; $('#gh-fetch-branch').hidden = true; }
  function ghIStatus(html, kind) { ghSay('#gh-istatus', html, kind); }

  function ghConnect() {
    const repo = GH.parseRepo($('#gh-repo').value);
    const token = $('#gh-token').value.trim();
    if (!repo) throw new Error('Indiquez le dépôt sous la forme compte/dépôt.');
    if (!token) throw new Error('Indiquez un jeton GitHub.');
    GH.setToken(token);
    ghToken.set(token, $('#gh-remember').checked);
    Local.setPref('gh-repo', repo);
    $('#gh-repo').value = repo;
    return repo;
  }
  function ghTab(name) {
    $$('#dlg-gh [data-gtab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.gtab === name)));
    $$('#dlg-gh [data-gpanel]').forEach((p) => { p.hidden = p.dataset.gpanel !== name; });
  }
  $$('#dlg-gh [data-gtab]').forEach((t) => t.addEventListener('click', () => ghTab(t.dataset.gtab)));

  function ghLinkInfo() {
    const l = state.deck.github; const el = $('#gh-link');
    $('#gh-go').textContent = l && l.prUrl ? 'Mettre à jour la pull request' : 'Proposer la pull request';
    if (l && l.prUrl) el.innerHTML = `Liée à la ${ghLinkTo(l.prUrl, 'pull request n° ' + l.prNumber)} de ${esc(l.repo)} (branche <code>${esc(l.branch)}</code>) : une nouvelle publication la complète tant qu'elle est ouverte.`;
    else if (l) el.textContent = `Importée depuis ${l.repo} (${l.dir}) : la publication ouvrira une pull request.`;
    else el.textContent = 'Première publication : l\'atelier crée une branche, y enregistre la présentation et ses images en un commit, puis ouvre une pull request.';
  }
  function openGitHub(tab) {
    saveNow();
    const d = state.deck; const l = d.github;
    $('#gh-repo').value = (l && l.repo) || Local.getPref('gh-repo', '');
    $('#gh-token').value = ghToken.get();
    $('#gh-remember').checked = ghToken.remembered();
    $('#gh-dir').value = l ? l.dir.split('/').pop() : slugify(d.title || deckTitle(d.qmd));
    $('#gh-title').value = `Présentation : ${d.title || deckTitle(d.qmd)}`;
    ghLinkInfo(); ghStatus(''); ghIStatus('');
    ghTab(tab);
    if ($('#dlg-decks').open) $('#dlg-decks').close();
    $('#dlg-gh').showModal();
  }

  function ghFiles() {
    const files = { 'index.qmd': { text: ta.value } };
    for (const [p, data] of Object.entries(state.deck.assets || {})) {
      if (!ta.value.includes(p)) continue; // comme pour le .zip : seules les images citées
      const m = /^data:[^;,]*;base64,(.*)$/s.exec(data);
      files[p] = m ? { base64: m[1] } : { text: decodeURIComponent(data.replace(/^data:[^,]*,/, '')) };
    }
    return files;
  }
  async function ghBootstrapFiles() {
    const out = {};
    await Promise.all(Object.entries(GH_BOOTSTRAP).map(async ([dest, src]) => {
      const r = await fetch(src, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`Fichier de déploiement ${src} introuvable sur l'atelier.`);
      out[dest] = { text: await r.text() };
    }));
    return out;
  }

  let ghBusy = false;
  async function ghPublish(force) {
    if (ghBusy) return;
    let repo;
    try { repo = ghConnect(); } catch (e) { ghStatus(esc(e.message), 'error'); return; }
    const name = $('#gh-dir').value.trim();
    if (!/^[A-Za-z0-9._-]+$/.test(name)) { ghStatus('Nom de dossier : lettres sans accent, chiffres, point, tiret ou trait de soulignement.', 'error'); return; }
    saveNow();
    ghBusy = true; $('#gh-go').disabled = true;
    const d = state.deck; const up = state.manifest.upstream || {};
    const dir = `${GH_FOLDER}/${name}`;
    const note = 'Présentation rédigée dans l\'atelier Quarto du modèle Insee (outil non officiel).'
      + (up.commit ? ` Aperçu établi avec ${up.repo || 'InseeFrLab/quarto-insee-extension'} au commit ${up.commit.slice(0, 7)}.` : '');
    try {
      const res = await GH.publish({
        repo, dir, force,
        files: ghFiles(),
        extra: $('#gh-bootstrap').checked ? await ghBootstrapFiles() : {},
        link: d.github,
        title: $('#gh-title').value.trim() || `Présentation : ${d.title}`,
        body: [$('#gh-body').value.trim(), note].filter(Boolean).join('\n\n'),
        message: `${d.github && d.github.branch ? 'Mise à jour' : 'Ajout'} de la présentation « ${d.title} »`,
        draft: $('#gh-draft').checked,
        onStep: (t) => ghStatus(esc(t)),
      });
      if (!res.prUrl) { ghStatus('Rien à proposer : la branche principale du dépôt contient déjà cette version.', 'ok'); return; }
      d.github = { repo: res.repo, headRepo: res.headRepo, dir, branch: res.branch, sha: res.sha, prNumber: res.prNumber, prUrl: res.prUrl, hash: contentHash(d) };
      Local.put(d); cloudSave(d);
      ghLinkInfo();
      const what = res.unchanged ? 'Aucune modification depuis la dernière publication' : (res.created ? 'Pull request ouverte' : 'Pull request complétée');
      ghStatus(`${what} : ${ghLinkTo(res.prUrl, res.repo + ' n° ' + res.prNumber)}.`
        + (res.added.length ? ` Ajoutés au dépôt pour le déploiement : ${res.added.map((f) => `<code>${esc(f)}</code>`).join(', ')}.` : '')
        + (res.fork ? ` Sans droit d'écriture sur ${esc(res.repo)}, la branche a été créée dans votre copie ${esc(res.headRepo)}.` : '')
        + (res.unchanged ? '' : ' Si le workflow est en place, le support est rendu dans la PR (onglet Checks).'), 'ok');
      toast(res.created ? 'Pull request ouverte.' : 'Pull request à jour.');
    } catch (e) {
      if (e.code === 'diverged') {
        ghStatus(`La branche <code>${esc(e.branch)}</code> de la ${ghLinkTo(e.prUrl, 'pull request')} a reçu d'autres commits depuis votre dernière publication (relecture ?). `
          + 'Ouvrez la version de la branche pour repartir de ses modifications, ou publiez quand même : votre index.qmd remplacera celui de la branche, l\'historique gardera l\'autre version.', 'warn');
        $('#gh-force').hidden = false; $('#gh-fetch-branch').hidden = false;
      } else ghStatus(esc(e.message), 'error');
    } finally { ghBusy = false; $('#gh-go').disabled = false; }
  }
  $('#gh-go').addEventListener('click', () => ghPublish(false));
  $('#gh-force').addEventListener('click', () => ghPublish(true));
  $('#gh-fetch-branch').addEventListener('click', async () => {
    const l = state.deck.github; if (!l) return;
    try { ghConnect(); } catch (e) { ghStatus(esc(e.message), 'error'); return; }
    ghStatus('Récupération de la version de la branche…');
    try {
      const r = await ghImport({ repo: l.headRepo || l.repo, ref: l.branch, base: l.repo, pr: { number: l.prNumber, url: l.prUrl } }, l.dir);
      $('#dlg-gh').close(); toast(r.message, 5000);
    } catch (e) { ghStatus(esc(e.message), 'error'); }
  });

  /* Réimport : branche principale ou branche d'une pull request ouverte */
  let ghRefs = [];
  async function ghListRefs() {
    let repo;
    try { repo = ghConnect(); } catch (e) { ghIStatus(esc(e.message), 'error'); return; }
    ghIStatus('Lecture du dépôt…'); $('#gh-items').innerHTML = '';
    try {
      const [info, prs] = await Promise.all([GH.getRepo(repo), GH.listOpenPrs(repo)]);
      ghRefs = [{ label: `${info.default_branch} : version publiée`, repo: info.full_name, ref: info.default_branch, base: info.full_name }]
        .concat(prs.filter((p) => p.headRepo).map((p) => ({ label: `PR n° ${p.number} : ${p.title} (${p.branch})`, repo: p.headRepo, ref: p.branch, base: info.full_name, pr: p })));
      $('#gh-ref').innerHTML = ghRefs.map((r, i) => `<option value="${i}">${esc(r.label)}</option>`).join('');
      const l = state.deck.github;
      const mine = l && ghRefs.findIndex((r) => r.pr && r.pr.number === l.prNumber && r.base === l.repo);
      if (mine > 0) $('#gh-ref').value = String(mine);
      await ghListItems();
    } catch (e) { ghIStatus(esc(e.message), 'error'); }
  }
  async function ghListItems() {
    const r = ghRefs[Number($('#gh-ref').value)]; if (!r) return;
    ghIStatus('Recherche des présentations…'); $('#gh-items').innerHTML = '';
    try {
      const { items } = await GH.listPresentations(r.repo, r.ref, GH_FOLDER);
      $('#gh-items').innerHTML = items.map((it) => `<li><div><div class="dname">${esc(it.name)}</div><div class="dmeta">${esc(it.dir)}/index.qmd</div></div>
        <div class="dacts"><button class="btn" type="button" data-ghopen="${esc(it.dir)}">Ouvrir</button></div></li>`).join('')
        || `<li><span class="dmeta">Aucune présentation dans ${GH_FOLDER}/ sur cette version.</span></li>`;
      ghIStatus(r.pr ? `Branche de la ${ghLinkTo(r.pr.url, 'pull request n° ' + r.pr.number)} : une publication depuis l'atelier la complétera.` : '');
    } catch (e) { ghIStatus(esc(e.message), 'error'); }
  }
  /**
   * Ouvre une présentation du dépôt. Une présentation locale déjà liée à ce dossier est mise à jour
   * sur place si elle n'a pas de modification non publiée ; sinon la version GitHub arrive à côté.
   */
  async function ghImport(r, dir) {
    saveNow();
    const res = await GH.fetchPresentation(r.repo, r.ref, dir);
    const link = { repo: r.base || r.repo, headRepo: r.repo, dir, branch: r.pr ? r.ref : null, sha: res.sha, prNumber: r.pr ? r.pr.number : null, prUrl: r.pr ? r.pr.url : null };
    const twin = Local.list().map((x) => Local.get(x.id)).filter(Boolean)
      .find((x) => x.github && x.github.repo === link.repo && x.github.dir === dir);
    const inPlace = twin && twin.github.hash === contentHash(twin);
    const target = inPlace ? twin : newDeck(res.qmd);
    target.qmd = res.qmd;
    target.assets = Object.assign({}, inPlace ? twin.assets : {}, res.assets);
    target.title = deckTitle(target.qmd);
    target.updated = Date.now();
    target.github = Object.assign(link, { hash: contentHash(target) });
    Local.put(target); cloudSave(target);
    await openDeck(target);
    let message = `« ${target.title} » ${inPlace ? 'mise à jour' : 'ouverte'} depuis ${r.pr ? 'la pull request n° ' + r.pr.number : r.ref}.`;
    if (twin && !inPlace) message += ' Votre version locale, qui contient des modifications non publiées, reste dans « Mes présentations ».';
    if (res.skipped.length) message += ` Fichiers non repris (pas des images) : ${res.skipped.slice(0, 3).join(', ')}${res.skipped.length > 3 ? '…' : ''}.`;
    return { message };
  }
  $('#gh-list').addEventListener('click', ghListRefs);
  $('#gh-ref').addEventListener('change', ghListItems);
  $('#gh-items').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ghopen]'); if (!b) return;
    const r = ghRefs[Number($('#gh-ref').value)]; if (!r) return;
    b.disabled = true; ghIStatus('Récupération…');
    try { const out = await ghImport(r, b.dataset.ghopen); $('#dlg-gh').close(); toast(out.message, 5000); }
    catch (e2) { ghIStatus(esc(e2.message), 'error'); b.disabled = false; }
  });
  $('#btn-gh-import').addEventListener('click', () => openGitHub('import'));

  /* ------------------------------------------------------------------ */
  /* Présentation plein écran                                            */
  /* ------------------------------------------------------------------ */
  function startPresent() {
    if (state.presenting) return;
    state.presenting = true;
    frameWrap.classList.add('presenting');
    const meta = (state.parsed && state.parsed.meta) || {};
    sendFrame({ type: 'present', on: true, transition: meta.transition || state.ext.transition || 'slide' });
    const p = frameWrap.requestFullscreen ? frameWrap.requestFullscreen() : null;
    if (p && p.catch) p.catch(() => { /* plein écran refusé : la vue occupe la fenêtre */ });
    setTimeout(() => { frame.focus(); try { frame.contentWindow.focus(); } catch (e) { /* ignoré */ } }, 80);
    layoutFrame();
  }
  function stopPresent() {
    if (!state.presenting) return;
    state.presenting = false;
    frameWrap.classList.remove('presenting');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    sendFrame({ type: 'present', on: false });
    layoutFrame();
    state.lastGoto = ''; followCursor();
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && state.presenting) stopPresent(); });
  $('#btn-present').addEventListener('click', startPresent);
  $('#btn-exit').addEventListener('click', stopPresent);

  /* ------------------------------------------------------------------ */
  /* Mise à l'échelle de l'aperçu (cadre de 1920 × 1080 px)              */
  /* ------------------------------------------------------------------ */
  function layoutFrame() {
    if (state.presenting) { frame.style.transform = 'none'; sendFrame({ type: 'layout' }); return; }
    const w = frameWrap.clientWidth;
    frame.style.transform = `scale(${w / 1920})`;
  }
  new ResizeObserver(layoutFrame).observe(frameWrap);

  /* ------------------------------------------------------------------ */
  /* Navigation de l'aperçu, onglets, séparateur                         */
  /* ------------------------------------------------------------------ */
  $('#nav-prev').addEventListener('click', () => sendFrame({ type: 'nav', dir: 'prev' }));
  $('#nav-next').addEventListener('click', () => sendFrame({ type: 'nav', dir: 'next' }));
  $('#btn-overview').addEventListener('click', () => sendFrame({ type: 'overview' }));
  $('#follow').addEventListener('change', (e) => { state.follow = e.target.checked; Local.setPref('follow', state.follow ? '1' : '0'); state.lastGoto = ''; followCursor(); });

  $$('.tabs [role="tab"]').forEach((t) => t.addEventListener('click', () => {
    $$('.tabs [role="tab"]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    $$('.tabpanel').forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; });
  }));

  (function splitter() {
    const sp = $('#splitter'); const ws = $('#workspace');
    const saved = Local.getPref('split', ''); if (saved) ws.style.setProperty('--split', saved);
    let drag = false;
    sp.addEventListener('pointerdown', (e) => { drag = true; sp.classList.add('drag'); sp.setPointerCapture(e.pointerId); frame.style.pointerEvents = 'none'; });
    sp.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const r = ws.getBoundingClientRect();
      const pct = Math.min(75, Math.max(25, ((e.clientX - r.left) / r.width) * 100));
      ws.style.setProperty('--split', pct.toFixed(1) + '%');
    });
    const end = () => { if (!drag) return; drag = false; sp.classList.remove('drag'); frame.style.pointerEvents = ''; Local.setPref('split', ws.style.getPropertyValue('--split')); };
    sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
    sp.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const cur = parseFloat(ws.style.getPropertyValue('--split')) || 46;
      ws.style.setProperty('--split', Math.min(75, Math.max(25, cur + (e.key === 'ArrowLeft' ? -2 : 2))) + '%');
    });
  })();

  /* ------------------------------------------------------------------ */
  /* Mes présentations                                                   */
  /* ------------------------------------------------------------------ */
  async function renderDeckList() {
    const list = Local.list().map((x) => Local.get(x.id)).filter(Boolean).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    $('#deck-list').innerHTML = list.map((d) => `<li class="${state.deck && d.id === state.deck.id ? 'current' : ''}" data-id="${d.id}">
      <div><div class="dname" data-open="${d.id}">${esc(d.title || deckTitle(d.qmd))}</div>
      <div class="dmeta">Modifiée le ${new Date(d.updated).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}${d.github ? ` · GitHub ${esc(d.github.repo)}${d.github.prNumber ? ', PR n° ' + d.github.prNumber : ''}` : ''}</div></div>
      <div class="dacts"><button class="btn" type="button" data-open="${d.id}">Ouvrir</button><button class="btn ghost" type="button" data-dup="${d.id}">Dupliquer</button><button class="btn ghost" type="button" data-del="${d.id}">Supprimer</button></div></li>`).join('')
      || '<li><span class="dmeta">Aucune présentation enregistrée.</span></li>';
    $('#store-info').textContent = Cloud.ready
      ? 'Vos présentations sont enregistrées dans votre espace personnel de cet atelier, et dans ce navigateur.'
      : (Local.persistent ? 'Vos présentations sont enregistrées dans ce navigateur. Exportez-les pour les garder ailleurs.' : 'Ce navigateur n\'autorise pas l\'enregistrement : exportez votre travail avant de fermer.');
  }
  $('#btn-decks').addEventListener('click', () => { saveNow(); renderDeckList(); $('#dlg-decks').showModal(); });
  $('#deck-list').addEventListener('click', async (e) => {
    const o = e.target.closest('[data-open]'); const du = e.target.closest('[data-dup]'); const de = e.target.closest('[data-del]');
    if (o) { const d = Local.get(o.dataset.open); if (d) { $('#dlg-decks').close(); await openDeck(d); } }
    else if (du) { const d = Local.get(du.dataset.dup); if (d) { const n = newDeck(d.qmd.replace(/^(title:\s*")(.*?)(")/m, '$1$2 (copie)$3')); n.assets = Object.assign({}, d.assets); n.title = deckTitle(n.qmd); Local.put(n); cloudSave(n); renderDeckList(); } }
    else if (de) {
      const d = Local.get(de.dataset.del); if (!d) return;
      if (de.dataset.confirm !== '1') { de.dataset.confirm = '1'; de.textContent = 'Confirmer'; de.classList.remove('ghost'); return; }
      Local.del(d.id); cloudDelete(d);
      if (state.deck && state.deck.id === d.id) {
        const rest = Local.list();
        const next = rest.length ? Local.get(rest[0].id) : null;
        if (next) await openDeck(next); else { const n = newDeck(SAMPLE); n.title = deckTitle(SAMPLE); Local.put(n); await openDeck(n); }
      }
      renderDeckList();
    }
  });
  async function createDeck(qmd) { saveNow(); const n = newDeck(qmd); n.title = deckTitle(qmd); Local.put(n); cloudSave(n); $('#dlg-decks').close(); await openDeck(n); }
  $('#btn-new-sample').addEventListener('click', () => createDeck(SAMPLE));
  $('#btn-new-blank').addEventListener('click', () => createDeck(BLANK));
  $('#file-import').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const text = await f.text();
    await createDeck(text);
    toast(`« ${f.name} » importé.`);
  });

  $('#btn-help').addEventListener('click', () => $('#dlg-help').showModal());

  /* ------------------------------------------------------------------ */
  /* Démarrage                                                           */
  /* ------------------------------------------------------------------ */
  async function boot() {
    if (!window.marked || !window.jsyaml) {
      document.body.insertAdjacentHTML('afterbegin', '<p style="padding:12px;background:#ffe1e9;margin:0">Les bibliothèques de l\'atelier n\'ont pas pu être chargées (connexion à cdnjs.cloudflare.com requise).</p>');
      return;
    }
    QMD.init({ marked: window.marked, jsyaml: window.jsyaml });
    buildMenus();
    if (inArtifact) $('#mi-dl-qmd').hidden = true; // ici seul le .zip est téléchargeable
    if (inArtifact || !window.GH) { $('#mi-gh').hidden = true; $('#btn-gh-import').hidden = true; } // api.github.com injoignable dans ce cadre
    state.follow = Local.getPref('follow', '1') === '1';
    $('#follow').checked = state.follow;
    setChip('idle', 'Chargement…');
    await Promise.all([loadUpstream(), initCloud()]);
    const decks = await loadDecks();
    const last = Local.getPref('last', '');
    let deck = decks.find((d) => d.id === last) || decks[0];
    if (!deck) { deck = newDeck(SAMPLE); deck.title = deckTitle(SAMPLE); Local.put(deck); cloudSave(deck); }
    await openDeck(deck);
    setChip(Cloud.ready ? 'saved' : 'idle', Cloud.ready ? 'Enregistré dans votre espace' : (Local.persistent ? 'Enregistré dans ce navigateur' : 'Non enregistré'));
    layoutFrame();
  }
  boot();
})();
