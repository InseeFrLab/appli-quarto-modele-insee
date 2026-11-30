/*
 * qmd.js : conversion d'un document Quarto (.qmd, format insee-clair-revealjs)
 * en diapositives reveal.js, en reproduisant la structure HTML produite par
 * Quarto + l'extension InseeFrLab/quarto-insee-extension (lue sans modification).
 *
 * Utilisable dans le navigateur (window.QMD) et sous Node (module.exports).
 * Dépendances injectées par QMD.init({ marked, jsyaml }).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QMD = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let marked = null;
  let jsyaml = null;
  let md = null; // instance Marked configurée
  let ctx = null; // contexte de la conversion en cours

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const stripTags = (h) => String(h || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

  const pad2 = (n) => (n < 10 ? '0' : '') + n;

  /** Analyse un bloc d'attributs Pandoc : {#id .classe cle=valeur cle="v w" -} */
  function parseAttrs(str) {
    const out = { id: '', classes: [], kv: [] };
    if (!str) return out;
    let s = String(str).trim();
    if (s.startsWith('{')) s = s.slice(1);
    if (s.endsWith('}')) s = s.slice(0, -1);
    const re = /\s*(#[^\s}]+|\.[^\s}]+|-(?=\s|$)|[^\s=]+="[^"]*"|[^\s=]+='[^']*'|[^\s=]+=[^\s]+|[^\s]+)/g;
    let m;
    while ((m = re.exec(s))) {
      const t = m[1];
      if (!t) break;
      if (t[0] === '#') out.id = t.slice(1);
      else if (t[0] === '.') out.classes.push(t.slice(1));
      else if (t === '-') out.classes.push('unnumbered');
      else if (t.includes('=')) {
        const i = t.indexOf('=');
        let v = t.slice(i + 1);
        if ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'"))) v = v.slice(1, -1);
        out.kv.push([t.slice(0, i), v]);
      } else out.classes.push(t); // mot nu : "::: columns"
    }
    return out;
  }

  const kvGet = (a, k) => { const f = a.kv.find((p) => p[0] === k); return f ? f[1] : undefined; };

  const PASS = new Set(['style', 'title', 'lang', 'dir', 'role', 'href', 'target', 'alt', 'width', 'height', 'colspan', 'rowspan']);

  /** Attributs HTML à partir d'attributs Pandoc. */
  function attrsHtml(a, opts) {
    opts = opts || {};
    let h = '';
    if (a.id) h += ` id="${esc(a.id)}"`;
    const cls = (opts.pre || []).concat(a.classes.filter((c) => !(opts.drop || []).includes(c))).concat(opts.post || []);
    if (cls.length) h += ` class="${esc(cls.join(' '))}"`;
    const styles = [];
    for (const [k, v] of a.kv) {
      if (opts.skip && opts.skip.includes(k)) continue;
      if (k === 'style') { styles.push(v.replace(/;\s*$/, '')); continue; }
      if (opts.sizeToStyle && (k === 'width' || k === 'height')) { styles.push(`${k}:${/^\d+$/.test(v) ? v + 'px' : v}`); continue; }
      if (k.startsWith('data-') || k.startsWith('aria-') || PASS.has(k)) h += ` ${k}="${esc(v)}"`;
      else h += ` data-${k}="${esc(v)}"`;
    }
    if (opts.style) styles.push(opts.style);
    if (styles.length) h += ` style="${esc(styles.join(';') + ';')}"`;
    return h;
  }

  /** Index du crochet fermant correspondant à src[start] === '[' (ignore les `code`). */
  function matchBracket(src, start, open, close) {
    open = open || '['; close = close || ']';
    let depth = 0;
    for (let i = start; i < src.length; i++) {
      const c = src[i];
      if (c === '\\') { i++; continue; }
      if (c === '`') {
        let n = 1; while (src[i + n] === '`') n++;
        const fence = '`'.repeat(n);
        const j = src.indexOf(fence, i + n);
        if (j < 0) return -1;
        i = j + n - 1; continue;
      }
      if (c === open) depth++;
      else if (c === close) { depth--; if (depth === 0) return i; }
    }
    return -1;
  }

  /* ------------------------------------------------------------------ */
  /* Coloration syntaxique minimale (classes Pandoc : kw, st, co, fu…)   */
  /* ------------------------------------------------------------------ */

  const KW = {
    r: 'function if else for while repeat return next break in library require',
    python: 'def if elif else for while return import from as in not and or class with try except finally lambda pass yield',
    sql: 'select from where group by order having join left right inner outer on as and or not insert into update delete create table with union',
  };
  const CONST = 'TRUE FALSE NULL NA NaN Inf True False None';

  function highlight(code, lang) {
    lang = (lang || '').toLowerCase();
    const kws = new Set((KW[lang] || KW.r).split(' '));
    const consts = new Set(CONST.split(' '));
    const ci = lang === 'sql';
    const re = /(#[^\n]*|--[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?L?\b)|(<-|->|\|>|%[^%\s]*%|==|!=|<=|>=|&&|\|\||[+\-*/^=<>!&|~$@:])|([A-Za-z_.][A-Za-z0-9_.]*)(\s*\()?/g;
    let out = ''; let last = 0; let m;
    const isComment = (t) => (lang === 'sql' ? t.startsWith('--') : t.startsWith('#'));
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index));
      last = re.lastIndex;
      if (m[1]) { if (isComment(m[1])) out += `<span class="co">${esc(m[1])}</span>`; else { out += esc(m[1][0]); re.lastIndex = m.index + 1; last = re.lastIndex; } }
      else if (m[2]) out += `<span class="st">${esc(m[2])}</span>`;
      else if (m[3]) out += `<span class="dv">${esc(m[3])}</span>`;
      else if (m[4]) out += `<span class="ot">${esc(m[4])}</span>`;
      else if (m[5]) {
        const w = m[5]; const lw = ci ? w.toLowerCase() : w;
        if (kws.has(lw)) out += `<span class="kw">${esc(w)}</span>`;
        else if (consts.has(w)) out += `<span class="cn">${esc(w)}</span>`;
        else if (m[6]) out += `<span class="fu">${esc(w)}</span>`;
        else out += esc(w);
        if (m[6]) out += esc(m[6]);
      }
    }
    out += esc(code.slice(last));
    // Pandoc découpe le code en lignes <span id="cb1-1">
    return out.split('\n').map((l) => `<span>${l}</span>`).join('\n');
  }

  /* ------------------------------------------------------------------ */
  /* Émojis (from: markdown+emoji)                                       */
  /* ------------------------------------------------------------------ */
  const EMOJI = {
    smile: '😄', wink: '😉', grin: '😁', joy: '😂', thinking: '🤔', warning: '⚠️', bulb: '💡', point_right: '👉',
    arrow_right: '➡️', arrow_left: '⬅️', arrow_up: '⬆️', arrow_down: '⬇️', heavy_check_mark: '✔️', white_check_mark: '✅',
    x: '❌', star: '⭐', rocket: '🚀', tada: '🎉', fire: '🔥', memo: '📝', pushpin: '📌', round_pushpin: '📍',
    calendar: '📆', chart_with_upwards_trend: '📈', chart_with_downwards_trend: '📉', bar_chart: '📊', mag: '🔍',
    one: '1️⃣', two: '2️⃣', three: '3️⃣', four: '4️⃣', five: '5️⃣', six: '6️⃣', seven: '7️⃣', eight: '8️⃣', nine: '9️⃣',
    information_source: 'ℹ️', question: '❓', exclamation: '❗', heart: '❤️', thumbsup: '👍', '+1': '👍', thumbsdown: '👎',
    computer: '💻', books: '📚', book: '📖', link: '🔗', lock: '🔒', key: '🔑', gear: '⚙️', hammer_and_wrench: '🛠️',
    house: '🏠', world_map: '🗺️', france: '🇫🇷', fr: '🇫🇷', eu: '🇪🇺', clock: '🕐', hourglass: '⌛', construction: '🚧',
  };

  /* ------------------------------------------------------------------ */
  /* Configuration de marked                                             */
  /* ------------------------------------------------------------------ */

  function setupMarked() {
    md = new marked.Marked({ gfm: true, breaks: false });

    const qspan = {
      name: 'qspan', level: 'inline',
      start(src) { const i = src.indexOf('['); return i < 0 ? undefined : i; },
      tokenizer(src) {
        if (src[0] !== '[') return undefined;
        const end = matchBracket(src, 0);
        if (end < 0 || src[end + 1] !== '{') return undefined;
        const close = matchBracket(src, end + 1, '{', '}');
        if (close < 0) return undefined;
        return {
          type: 'qspan', raw: src.slice(0, close + 1),
          attrs: parseAttrs(src.slice(end + 1, close + 1)),
          tokens: this.lexer.inlineTokens(src.slice(1, end)),
        };
      },
      renderer(tok) { return `<span${attrsHtml(tok.attrs)}>${this.parser.parseInline(tok.tokens)}</span>`; },
    };

    const inlineNote = {
      name: 'inlineNote', level: 'inline',
      start(src) { const i = src.indexOf('^['); return i < 0 ? undefined : i; },
      tokenizer(src) {
        if (!src.startsWith('^[')) return undefined;
        const end = matchBracket(src, 1);
        if (end < 0) return undefined;
        return { type: 'inlineNote', raw: src.slice(0, end + 1), tokens: this.lexer.inlineTokens(src.slice(2, end)) };
      },
      renderer(tok) {
        const n = ++ctx.noteCounter;
        ctx.slideNotes.push({ n, html: this.parser.parseInline(tok.tokens) });
        return `<sup><a href="#fn${n}" class="footnote-ref" id="fnref${n}" role="doc-noteref">${n}</a></sup>`;
      },
    };

    const qimage = {
      name: 'qimage', level: 'inline',
      start(src) { const i = src.indexOf('!['); return i < 0 ? undefined : i; },
      tokenizer(src) {
        const m = /^!\[((?:\\.|[^\]\\])*)\]\(\s*(?:<([^>]*)>|([^)\s]*))(?:\s+"([^"]*)")?\s*\)(\{[^}]*\})?/.exec(src);
        if (!m) return undefined;
        return { type: 'qimage', raw: m[0], alt: m[1], src: m[2] != null ? m[2] : m[3], title: m[4] || '', attrs: parseAttrs(m[5] || '') };
      },
      renderer(tok) {
        const url = resolveUrl(tok.src, 'image');
        const altText = stripTags(md.parseInline(tok.alt || ''));
        const a = tok.attrs;
        const style = [];
        for (const [k, v] of a.kv) if (k === 'width' || k === 'height') style.push(`${k}:${/^\d+$/.test(v) ? v + 'px' : v}`);
        const rest = { id: a.id, classes: a.classes, kv: a.kv.filter((p) => p[0] !== 'width' && p[0] !== 'height' && p[0] !== 'fig-align') };
        const fig = kvGet(a, 'fig-align');
        let h = `<img data-src-orig="${esc(tok.src)}" src="${esc(url)}"${attrsHtml(rest)}`;
        if (style.length) h += ` style="${esc(style.join(';') + ';')}"`;
        if (altText) h += ` alt="${esc(altText)}"`;
        if (tok.title) h += ` title="${esc(tok.title)}"`;
        h += '>';
        if (tok.alt) h = `<!--qfig:${esc(tok.alt)}:${fig || ''}-->` + h;
        return h;
      },
    };

    const math = {
      name: 'qmath', level: 'inline',
      start(src) { const i = src.indexOf('$'); return i < 0 ? undefined : i; },
      tokenizer(src) {
        let m = /^\$\$([\s\S]+?)\$\$/.exec(src);
        if (m) { ctx.hasMath = true; return { type: 'qmath', raw: m[0], display: true, tex: m[1] }; }
        m = /^\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<![\s\\])\$(?!\d)/.exec(src);
        if (m) { ctx.hasMath = true; return { type: 'qmath', raw: m[0], display: false, tex: m[1] }; }
        return undefined;
      },
      renderer(tok) {
        return tok.display
          ? `<span class="math display">\\[${esc(tok.tex)}\\]</span>`
          : `<span class="math inline">\\(${esc(tok.tex)}\\)</span>`;
      },
    };

    const emoji = {
      name: 'emoji', level: 'inline',
      start(src) { const i = src.search(/:[a-z0-9_+-]+:/); return i < 0 ? undefined : i; },
      tokenizer(src) {
        const m = /^:([a-z0-9_+-]+):/.exec(src);
        if (!m || !EMOJI[m[1]]) return undefined;
        return { type: 'emoji', raw: m[0], name: m[1] };
      },
      renderer(tok) { return `<span class="emoji" data-emoji="${esc(tok.name)}">${EMOJI[tok.name]}</span>`; },
    };

    const shortcode = {
      name: 'shortcode', level: 'inline',
      start(src) { const i = src.indexOf('{{<'); return i < 0 ? undefined : i; },
      tokenizer(src) {
        const m = /^\{\{<\s*([\w-]+)\s*([^>]*?)\s*>\}\}/.exec(src);
        if (!m) return undefined;
        return { type: 'shortcode', raw: m[0], name: m[1], arg: m[2] };
      },
      renderer(tok) { return renderShortcode(tok.name, tok.arg, false); },
    };

    md.use({ extensions: [shortcode, inlineNote, qimage, qspan, math, emoji] });

    // Pandoc (markdown) ne transforme pas les adresses nues en liens : on neutralise l'autolien GFM.
    md.use({
      tokenizer: {
        url(src) {
          const m = /^(?:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|https?:\/\/[^\s<]*[^\s<?!.,:*_~]|www\.[^\s<]*[^\s<?!.,:*_~])/.exec(src);
          if (m) return { type: 'text', raw: m[0], text: esc(m[0]) };
          return false;
        },
      },
    });

    md.use({
      renderer: {
        code(code, infostring) { return renderCode(code, infostring || ''); },
        paragraph(text) {
          const m = /^<!--qfig:([\s\S]*?):(\w*)-->(<img [^>]*>)$/.exec(text.trim());
          if (m) {
            const align = m[2] || 'center';
            const cap = md.parseInline(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
            return `<div class="quarto-figure quarto-figure-${align}"><figure><p>${m[3]}</p><figcaption>${cap}</figcaption></figure></div>\n`;
          }
          return `<p>${text.replace(/<!--qfig:[\s\S]*?-->/g, '')}</p>\n`;
        },
        link(href, title, text) {
          const ext = /^https?:\/\//.test(href || '');
          const u = ext || /^(#|mailto:)/.test(href || '') ? href : resolveUrl(href, 'link');
          return `<a href="${esc(u)}"${title ? ` title="${esc(title)}"` : ''}${ext ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
        },
        text(text) { return smart(text); },
        table(header, body) {
          return `<table class="caption-top">\n<thead>\n${header}</thead>\n${body ? `<tbody>${body}</tbody>` : ''}</table>\n`;
        },
      },
    });
  }

  /** Ponctuation typographique, comme l'extension « smart » de Pandoc. */
  function smart(t) {
    if (/<[a-z/!]/i.test(t)) return t; // HTML brut : on n'y touche pas
    return t
      .replace(/---/g, '\u2014').replace(/--/g, '\u2013').replace(/\.\.\./g, '\u2026')
      .replace(/(^|[\s([{\u00a0])(?:&quot;|")/g, '$1\u201c').replace(/(?:&quot;|")/g, '\u201d')
      .replace(/(^|[\s([{\u00a0])(?:&#39;|')/g, '$1\u2018').replace(/(?:&#39;|')/g, '\u2019');
  }

  function renderShortcode(name, arg, block) {
    const meta = ctx.meta || {};
    const vars = ctx.vars || {};
    const key = (arg || '').trim().replace(/^["']|["']$/g, '');
    const dig = (obj, path) => path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
    if (name === 'meta') { const v = dig(meta, key); if (v != null) return esc(typeof v === 'object' ? JSON.stringify(v) : v); }
    if (name === 'var') { const v = dig(vars, key); if (v != null) return esc(v); }
    if (name === 'pagebreak') return '';
    if (name === 'include') ctx.warn(`Inclusion de « ${key} » : son contenu n'apparaît qu'au rendu Quarto.`);
    const label = `{{&lt; ${esc(name)} ${esc(arg)} &gt;}}`;
    return block
      ? `<div class="qie-placeholder"><span>Shortcode</span> <code>${label}</code></div>`
      : `<code class="qie-shortcode">${label}</code>`;
  }

  /* ------------------------------------------------------------------ */
  /* Blocs de code                                                       */
  /* ------------------------------------------------------------------ */

  function renderCode(code, info) {
    info = info.trim();
    const exec = /^\{\s*([A-Za-z]+)([^}]*)\}$/.exec(info);
    if (exec && !/^\./.test(exec[1])) {
      const lang = exec[1].toLowerCase();
      const opts = {};
      const lines = code.split('\n');
      const body = [];
      for (const l of lines) {
        const m = /^\s*#\|\s*([\w.-]+)\s*:\s*(.*?)\s*$/.exec(l);
        if (m) opts[m[1]] = m[2].replace(/^["']|["']$/g, '');
        else body.push(l);
      }
      // option dans l'entête : {r echo=TRUE}
      for (const p of (exec[2] || '').split(',')) { const q = /([\w.-]+)\s*=\s*(.+)/.exec(p.trim()); if (q) opts[q[1]] = q[2].replace(/^["']|["']$/g, ''); }
      ctx.cells++;
      const truthy = (v) => /^(true|TRUE|T|yes)$/.test(String(v));
      const globalEcho = ctx.execEcho;
      const echo = opts.echo !== undefined ? truthy(opts.echo) : globalEcho;
      const evalOn = opts.eval === undefined || truthy(opts.eval);
      const output = opts.output === undefined || !/^(false|FALSE)$/.test(opts.output);
      const src = body.join('\n').replace(/^\n+|\n+$/g, '');
      let h = '';
      if (lang === 'mermaid' || lang === 'dot') {
        return `<div class="qie-placeholder"><span>Diagramme ${esc(lang)}</span> généré au rendu Quarto</div>`;
      }
      if (echo) {
        const pre = `<div class="sourceCode cell-code"><pre class="sourceCode ${esc(lang)} code-with-copy"><code class="sourceCode ${esc(lang)}">${highlight(src, lang)}</code></pre></div>`;
        const fold = ctx.codeFold;
        h += fold ? `<details class="code-fold"><summary>${esc(ctx.codeSummary)}</summary>${pre}</details>` : pre;
      }
      if (evalOn && output) {
        const what = opts['fig-cap'] ? `Figure : ${esc(opts['fig-cap'])}` : (opts.label ? esc(opts.label) : 'Sortie');
        h += `<div class="qie-placeholder qie-cell"><span>${esc(lang.toUpperCase())}</span> ${what} <em>calculée au rendu Quarto</em></div>`;
      }
      return `<div class="cell">${h}</div>\n`;
    }
    let lang = info.replace(/^\{\.?|\}$/g, '').split(/[\s.{}]/)[0] || '';
    lang = lang.toLowerCase();
    const cls = lang ? `sourceCode ${esc(lang)}` : 'sourceCode';
    const body = lang ? highlight(code, lang) : code.split('\n').map((l) => `<span>${esc(l)}</span>`).join('\n');
    return `<div class="sourceCode"><pre class="${cls} code-with-copy"><code class="${cls}">${body}</code></pre></div>\n`;
  }

  /* ------------------------------------------------------------------ */
  /* Découpage en blocs (divs Pandoc ::: )                               */
  /* ------------------------------------------------------------------ */

  function parseBlocks(lines, baseLine) {
    const rootNode = { type: 'root', children: [] };
    const stack = [rootNode];
    let buf = []; let bufStart = baseLine;
    let fence = null;
    const flush = (lineNo) => {
      if (buf.length) stack[stack.length - 1].children.push({ type: 'md', text: buf.join('\n'), line: bufStart });
      buf = []; bufStart = lineNo + 1;
    };
    lines.forEach((line, i) => {
      const ln = baseLine + i;
      if (fence) {
        buf.push(line);
        const c = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
        if (c && c[1][0] === fence[0] && c[1].length >= fence.length) fence = null;
        return;
      }
      const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (f) { if (!buf.length) bufStart = ln; buf.push(line); fence = f[1]; return; }
      const d = /^\s{0,3}(:{3,})\s*(.*?)\s*$/.exec(line);
      if (d) {
        let rest = d[2].replace(/\s*:{3,}\s*$/, '');
        if (rest === '') {
          if (stack.length > 1) { flush(ln); const node = stack.pop(); node.endLine = ln; stack[stack.length - 1].children.push(node); }
          else { if (!buf.length) bufStart = ln; buf.push(line); ctx.warn('Fermeture « ::: » sans ouverture correspondante.', ln); }
          return;
        }
        flush(ln);
        const attrs = parseAttrs(rest.startsWith('{') ? rest.slice(0, rest.lastIndexOf('}') + 1) : rest);
        stack.push({ type: 'div', attrs, children: [], line: ln });
        bufStart = ln + 1;
        return;
      }
      if (!buf.length) bufStart = ln;
      buf.push(line);
    });
    flush(baseLine + lines.length);
    while (stack.length > 1) {
      const node = stack.pop();
      ctx.warn(`Bloc « ::: » ouvert ligne ${node.line + 1} jamais refermé.`, node.line);
      stack[stack.length - 1].children.push(node);
    }
    return rootNode.children;
  }

  /** Prépare un morceau de markdown : titres avec attributs, shortcodes seuls sur une ligne. */
  function preprocessMd(text) {
    const lines = text.split('\n');
    const out = [];
    let fence = null;
    for (const line of lines) {
      if (fence) { out.push(line); const c = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line); if (c && c[1][0] === fence[0] && c[1].length >= fence.length) fence = null; continue; }
      const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (f) { fence = f[1]; out.push(line); continue; }
      const h = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
      if (h) {
        let title = h[2]; let a = parseAttrs('');
        const am = /\s*(\{[^{}]*\})\s*$/.exec(title);
        if (am) { a = parseAttrs(am[1]); title = title.slice(0, am.index); }
        title = title.replace(/\s+#+\s*$/, '');
        const lvl = h[1].length;
        out.push(`<h${lvl}${attrsHtml(a, { drop: ['unnumbered'] })}>${md.parseInline(title)}</h${lvl}>`, '');
        continue;
      }
      const sc = /^\s*(\{\{<\s*([\w-]+)\s*([^>]*?)\s*>\}\})\s*$/.exec(line);
      if (sc && sc[2] !== 'meta' && sc[2] !== 'var') { out.push(renderShortcode(sc[2], sc[3], true), ''); continue; }
      out.push(line);
    }
    return out.join('\n');
  }

  function renderNodes(nodes) {
    return nodes.map(renderNode).join('');
  }

  const CALLOUT_TITLES = { note: 'Note', tip: 'Astuce', warning: 'Avertissement', important: 'Important', caution: 'Prudence' };

  function renderNode(node) {
    if (node.type === 'md') return md.parse(preprocessMd(node.text));
    const a = node.attrs;
    const cls = a.classes;
    if (cls.includes('notes')) {
      const inner = renderNodes(node.children);
      ctx.slideSpeaker.push(inner);
      return `<aside class="notes">${inner}</aside>`;
    }
    const callout = cls.find((c) => /^callout-(note|tip|warning|important|caution)$/.test(c));
    if (callout) {
      const type = callout.slice(8);
      let kids = node.children.slice();
      let title = kvGet(a, 'title');
      if (title == null && kids[0] && kids[0].type === 'md') {
        const m = /^\s*#{1,6}\s+(.*?)\s*(\{[^}]*\})?\s*(\n|$)/.exec(kids[0].text);
        if (m) { title = m[1]; kids[0] = { type: 'md', text: kids[0].text.slice(m[0].length), line: kids[0].line }; }
      }
      const titled = title !== '' ;
      if (title == null) title = CALLOUT_TITLES[type];
      const appearance = kvGet(a, 'appearance') || 'default';
      const noIcon = kvGet(a, 'icon') === 'false';
      const classes = ['callout', callout];
      if (titled) classes.push('callout-titled');
      classes.push(`callout-style-${appearance === 'simple' ? 'simple' : 'default'}`);
      if (noIcon) classes.push('no-icon');
      const extra = cls.filter((c) => c !== callout);
      const icon = noIcon ? '' : '<div class="callout-icon-container"><i class="callout-icon"></i></div>';
      return `<div class="${esc(classes.concat(extra).join(' '))}"${a.id ? ` id="${esc(a.id)}"` : ''}><div class="callout-body">`
        + (titled ? `<div class="callout-title">${icon}<p><strong>${md.parseInline(title)}</strong></p></div>` : '')
        + `<div class="callout-content">${renderNodes(kids)}</div></div></div>`;
    }
    if (cls.includes('column')) {
      const w = kvGet(a, 'width');
      const rest = { id: a.id, classes: a.classes, kv: a.kv.filter((p) => p[0] !== 'width') };
      return `<div${attrsHtml(rest, { style: w ? `width:${w}` : '' })}>${renderNodes(node.children)}</div>`;
    }
    let inner = renderNodes(node.children);
    if (cls.includes('incremental')) inner = inner.replace(/<li>/g, '<li class="fragment">');
    if (cls.includes('r-stack')) inner = inner.replace(/^<p>|<\/p>\s*$/g, '');
    return `<div${attrsHtml(a)}>${inner}</div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Front matter                                                         */
  /* ------------------------------------------------------------------ */

  function splitFrontMatter(text) {
    const lines = text.split('\n');
    if (lines[0] && lines[0].trim() === '---') {
      for (let i = 1; i < lines.length; i++) {
        if (lines[i].trim() === '---' || lines[i].trim() === '...') {
          return { yaml: lines.slice(1, i).join('\n'), bodyStart: i + 1, lines };
        }
      }
      return { yaml: lines.slice(1).join('\n'), bodyStart: lines.length, lines, unclosed: true };
    }
    return { yaml: '', bodyStart: 0, lines };
  }

  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

  function formatDate(value, fmt) {
    if (value == null || value === '') return '';
    let d = null;
    if (value instanceof Date) d = value;
    else if (/^(today|now|last-modified)$/.test(String(value))) d = new Date();
    else if (/^\d{4}-\d{2}-\d{2}/.test(String(value))) { const [y, m, j] = String(value).slice(0, 10).split('-').map(Number); d = new Date(y, m - 1, j); }
    if (!d || isNaN(d)) return String(value);
    if (!fmt) return `${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
    const map = {
      YYYY: String(d.getFullYear()), YY: String(d.getFullYear()).slice(2), MMMM: MOIS[d.getMonth()], MMM: MOIS[d.getMonth()].slice(0, 4).replace(/\.?$/, '.'),
      MM: pad2(d.getMonth() + 1), M: String(d.getMonth() + 1), DD: pad2(d.getDate()), D: String(d.getDate()), dddd: JOURS[d.getDay()],
    };
    return String(fmt).replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd/g, (t) => map[t]);
  }

  function normAuthors(meta) {
    let a = meta.author;
    if (a == null) return [];
    if (!Array.isArray(a)) a = [a];
    let inst = meta.institute;
    if (inst != null && !Array.isArray(inst)) inst = [inst];
    return a.map((x) => {
      if (typeof x === 'string') return { name: x, aff: inst || [] };
      const aff = [].concat(x.affiliation || x.affiliations || []).map((f) => (typeof f === 'string' ? f : f.name)).filter(Boolean);
      return { name: x.name || '', email: x.email, aff: aff.length ? aff : (inst || []) };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Conversion principale                                               */
  /* ------------------------------------------------------------------ */

  let resolver = null;
  function resolveUrl(path, kind) {
    if (!path) return path;
    if (/^(https?:|data:|blob:|#)/.test(path)) return path;
    const r = resolver ? resolver(path, kind) : path;
    if (r == null) { if (kind === 'image') ctx.missing.add(path); return path; }
    return r;
  }

  /**
   * @param {string} text  contenu du .qmd
   * @param {object} opts  { ext: options revealjs de _extension.yml, resolve(path), tocTemplate, tocStyle, vars }
   */
  function parse(text, opts) {
    opts = opts || {};
    text = String(text || '').replace(/\r\n?/g, '\n');
    resolver = opts.resolve || null;
    const warnings = [];
    ctx = {
      noteCounter: 0, slideNotes: [], slideSpeaker: [], hasMath: false, cells: 0, missing: new Set(),
      warn: (msg, line) => warnings.push({ msg, line: line == null ? null : line }),
      meta: {}, vars: opts.vars || {},
    };

    const fm = splitFrontMatter(text);
    let meta = {};
    if (fm.unclosed) ctx.warn('L\'entête YAML n\'est pas refermé par « --- ».', 0);
    if (fm.yaml.trim()) {
      try { meta = jsyaml.load(fm.yaml) || {}; if (typeof meta !== 'object') meta = {}; }
      catch (e) { ctx.warn('Entête YAML invalide : ' + (e.reason || e.message), e.mark ? e.mark.line + 1 : 0); }
    }
    ctx.meta = meta;
    const ext = opts.ext || {};
    const get = (k, d) => (meta[k] !== undefined ? meta[k] : (ext[k] !== undefined ? ext[k] : d));
    const execOpts = meta.execute || {};
    ctx.execEcho = execOpts.echo === undefined ? !!(opts.projectEcho) : !!execOpts.echo;
    ctx.codeFold = !!get('code-fold', false);
    ctx.codeSummary = get('code-summary', 'Code');
    const numberSections = !!get('number-sections', false);
    const numberDepth = Number(get('number-depth', 2));

    /* --- 1. découpage en diapositives --- */
    const lines = fm.lines;
    const raw = [];
    let cur = null;
    let fence = null; let depth = 0;
    const start = (level, line, headRaw) => {
      if (cur) { cur.endLine = line - 1; raw.push(cur); }
      cur = { level, line, headRaw, body: [], bodyStart: line + 1 };
    };
    for (let i = fm.bodyStart; i < lines.length; i++) {
      const line = lines[i];
      if (fence) {
        if (cur) cur.body.push(line); else { start(0, i, null); cur.bodyStart = i; cur.body.push(line); }
        const c = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line);
        if (c && c[1][0] === fence[0] && c[1].length >= fence.length) fence = null;
        continue;
      }
      const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (f) fence = f[1];
      const dv = !f && /^\s{0,3}(:{3,})\s*(.*?)\s*$/.exec(line);
      if (dv) { const rest = dv[2].replace(/\s*:{3,}\s*$/, ''); if (rest === '') depth = Math.max(0, depth - 1); else depth++; }
      const h = !f && !dv && depth === 0 && /^(#{1,2})(?:\s+(.*?))?\s*$/.exec(line);
      if (h && (h[2] !== undefined || line.trim() === h[1])) { start(h[1].length, i, h[2] || ''); continue; }
      if (!f && !dv && depth === 0 && /^---\s*$/.test(line) && (i === 0 || lines[i - 1].trim() === '') && cur) {
        start(cur.level === 1 ? 2 : (cur.level || 2), i, null); cur.ruled = true; continue;
      }
      if (!cur) {
        if (line.trim() === '' ) continue;
        start(0, i, null); cur.bodyStart = i;
      }
      cur.body.push(line);
    }
    if (cur) { cur.endLine = lines.length - 1; raw.push(cur); }

    /* --- 2. numérotation et rendu --- */
    let c1 = 0; let c2 = 0;
    const slides = [];
    const idsSeen = new Set();
    for (const r of raw) {
      let titleSrc = ''; let a = parseAttrs('');
      if (r.headRaw != null) {
        titleSrc = r.headRaw;
        const am = /\s*(\{[^{}]*\})\s*$/.exec(titleSrc);
        if (am) { a = parseAttrs(am[1]); titleSrc = titleSrc.slice(0, am.index); }
        titleSrc = titleSrc.replace(/\s+#+\s*$/, '').trim();
      }
      const level = r.level === 0 ? 2 : r.level;
      const unnumbered = a.classes.includes('unnumbered');
      let number = '';
      if (r.headRaw != null && numberSections && !unnumbered) {
        if (r.level === 1) { c1++; c2 = 0; number = String(c1); }
        else if (r.level === 2 && numberDepth >= 2) { c2++; number = `${c1}.${c2}`; }
      } else if (r.level === 1 && !unnumbered) { c1++; c2 = 0; }
      if (a.id) { if (idsSeen.has(a.id)) ctx.warn(`Identifiant « #${a.id} » utilisé plusieurs fois.`, r.line); idsSeen.add(a.id); }

      ctx.slideNotes = []; ctx.slideSpeaker = [];
      let body = '';
      try { body = renderNodes(parseBlocks(r.body, r.bodyStart)); }
      catch (e) { body = `<div class="qie-placeholder qie-error">Erreur de conversion : ${esc(e.message)}</div>`; ctx.warn('Erreur de conversion : ' + e.message, r.line); }
      if (ctx.slideNotes.length) {
        body += `<aside class="footnotes footnotes-end-of-section"><ol class="aside-footnotes">`
          + ctx.slideNotes.map((n) => `<li id="fn${n.n}" value="${n.n}"><p>${n.html}</p></li>`).join('') + '</ol></aside>';
      }
      const titleHtml = titleSrc ? md.parseInline(titleSrc) : '';
      const titleText = stripTags(titleHtml).trim();

      const secAttr = { id: a.id, classes: [], kv: [] };
      const dataAttrs = [];
      for (const [k, v] of a.kv) {
        if (/^background-(image|video|iframe)$/.test(k)) dataAttrs.push([`data-${k}`, resolveUrl(v, 'image')]);
        else dataAttrs.push([k.startsWith('data-') ? k : `data-${k}`, v]);
      }
      if (number) dataAttrs.unshift(['data-number', number]);
      secAttr.kv = dataAttrs;

      let html;
      if (r.level === 1) {
        let hh;
        if (number) hh = `<h1><span class="header-section-number">${pad2(Number(number))}</span><br><span class="title-text">${esc(titleText)}</span></h1>`;
        else hh = `<h1>${titleHtml}</h1>`;
        html = `<section${attrsHtml(secAttr, { pre: ['title-slide', 'slide', 'level1'].concat(a.classes), post: ['center'] })}>${hh}${body}</section>`;
      } else {
        const hh = r.ruled || r.level === 0 ? '' : `<h2>${number ? `<span class="header-section-number">${number}</span> ` : ''}${titleHtml}</h2>`;
        html = `<section${attrsHtml(secAttr, { pre: ['slide', 'level2'].concat(a.classes) })}>${hh}${body}</section>`;
      }
      slides.push({
        kind: r.level === 1 ? 'chapter' : 'slide', level: level, rawLevel: r.level, id: a.id, classes: a.classes, number,
        title: titleText, titleSrc, line: r.line, endLine: r.endLine, html,
        notes: ctx.slideSpeaker.map(stripTags).join('\n').trim(), unnumbered,
        menuTitle: kvGet(a, 'data-menu-title') || '',
      });
    }

    /* --- 3. diapositive de titre --- */
    const pre = [];
    if (meta.title) {
      const tsa = Object.assign({}, ext['title-slide-attributes'] || {}, meta['title-slide-attributes'] || {});
      const kv = Object.entries(tsa).map(([k, v]) => [k.startsWith('data-') ? k : `data-${k}`, /background-(image|video)$/.test(k) ? resolveUrl(String(v), 'image') : String(v)]);
      const at = attrsHtml({ id: 'title-slide', classes: [], kv }, { pre: ['quarto-title-block', 'center'] });
      let h = `<section${at}><h1 class="title">${md.parseInline(String(meta.title))}</h1>`;
      if (meta.subtitle) h += `<p class="subtitle">${md.parseInline(String(meta.subtitle))}</p>`;
      const authors = normAuthors(meta);
      if (authors.length) {
        h += '<div class="quarto-title-authors">' + authors.map((au) => '<div class="quarto-title-author">'
          + `<div class="quarto-title-author-name">${esc(au.name)}</div>`
          + (au.email ? `<p class="quarto-title-author-email">${esc(au.email)}</p>` : '')
          + au.aff.map((f) => `<p class="quarto-title-affiliation">${esc(f)}</p>`).join('')
          + '</div>').join('') + '</div>';
      }
      const date = formatDate(meta.date, meta['date-format']);
      if (date) h += `<p class="date">${esc(date)}</p>`;
      h += '</section>';
      pre.push({ kind: 'title', title: stripTags(String(meta.title)), line: 0, endLine: fm.bodyStart - 1, html: h, id: 'title-slide', notes: '' });
    }

    /* --- 4. sommaire (reproduit toc-filter.lua de l'extension) --- */
    if (meta['custom-toc'] === true) {
      const tocTitle = String(get('toc-title', ''));
      const tocDepth = Number(get('toc-depth', 1)) || 1;
      const counters = [0];
      const cards = [];
      for (const s of slides) {
        if (s.rawLevel === 0 || s.level > tocDepth || s.unnumbered) continue;
        while (counters.length < s.level) counters.push(0);
        counters[s.level - 1]++;
        for (let j = s.level; j < counters.length; j++) counters[j] = 0;
        const num = counters.slice(0, s.level).map(pad2).join('.');
        cards.push(`<div class="toc-card level-${s.level}"><a href="#/${esc(s.id)}"><p class="card-number card-number-${pad2(counters[0])}">${num}</p><p></p><p class="card-title">${esc(s.titleSrc ? stripTags(md.parseInline(s.titleSrc)) : '')}</p></a></div>`);
        if (!s.id) ctx.warn(`Le chapitre « ${s.title} » n'a pas d'identifiant : le lien du sommaire ne fonctionnera pas.`, s.line);
      }
      let tpl = opts.tocTemplate || '<section id="custom-toc-slide">\n  <h2></h2>\n  <div class="toc-cards">\n  </div>\n</section>';
      tpl = tpl.replace(/<h2>[\s\S]*?<\/h2>/, `<h2>${esc(tocTitle)}</h2>`);
      tpl = tpl.replace(/<div class="toc-cards">[\s\S]*?<\/div>/, `<div class="toc-cards">${cards.join('\n')}</div>`);
      pre.push({ kind: 'toc', title: tocTitle || 'Sommaire', line: 0, endLine: fm.bodyStart - 1, html: `<section class="slide level2">${tpl}${opts.tocStyle || ''}</section>`, id: 'custom-toc-slide', notes: '' });
    }

    /* --- 5. assemblage en piles (navigation-mode: vertical) --- */
    const all = pre.concat(slides);
    const vertical = get('navigation-mode', 'linear') === 'vertical';
    let out = '';
    let h = -1; let v = 0; let stackOpen = false;
    const flat = [];
    for (const s of all) {
      if (s.kind === 'chapter' && vertical) {
        if (stackOpen) out += '</section>';
        out += '<section>'; stackOpen = true; h++; v = 0;
        s.h = h; s.v = v; out += s.html;
      } else if (stackOpen && s.kind === 'slide') {
        v++; s.h = h; s.v = v; out += s.html;
      } else {
        if (stackOpen) { out += '</section>'; stackOpen = false; }
        h++; v = 0; s.h = h; s.v = 0; out += s.html;
      }
      flat.push(s);
    }
    if (stackOpen) out += '</section>';

    /* --- 6. vérifications propres au modèle Insee --- */
    const checks = [];
    if (!meta.title) checks.push({ level: 'info', msg: 'Pas de « title: » dans l\'entête : la page de titre n\'est pas générée.', line: 0 });
    if (!slides.some((s) => s.id === 'pageDeFin')) checks.push({ level: 'warn', code: 'fin', msg: 'Pas de page de fin « #pageDeFin » : le script miseEnPage.js de l\'extension s\'en sert pour afficher le pied de page, il plantera au changement de diapo.', line: null });
    const bad = slides.filter((s) => s.rawLevel === 1 && s.id !== '' && !/^chapters_\d+$/.test(s.id) || s.rawLevel === 1 && !s.id
      || s.rawLevel === 2 && !s.unnumbered && s.id !== 'pageDeFin' && !/^section_\d+_\d+$/.test(s.id || ''));
    if (bad.length) checks.push({ level: 'warn', code: 'ids', msg: `${bad.length} titre(s) sans identifiant conforme (chapters_N / section_N_M), nécessaire à l'export PDF de l'extension.`, line: bad[0].line });
    if (ctx.cells) checks.push({ level: 'info', msg: `${ctx.cells} bloc(s) de code exécutable : leur résultat n'apparaît qu'au rendu Quarto (RStudio, quarto render).`, line: null });
    for (const p of ctx.missing) checks.push({ level: 'warn', msg: `Image introuvable ici : ${p}`, line: null });
    for (const w of warnings) checks.push({ level: 'warn', msg: w.msg, line: w.line });

    return { meta, slides: flat, html: out, hasMath: ctx.hasMath, checks, bodyStart: fm.bodyStart, vertical };
  }

  /* ------------------------------------------------------------------ */
  /* Renumérotation des identifiants (convention de l'export PDF)        */
  /* ------------------------------------------------------------------ */
  function renumber(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    const fm = splitFrontMatter(lines.join('\n'));
    let ch = -1; let sec = 0; let fence = null; let depth = 0; let changed = 0;
    for (let i = fm.bodyStart; i < lines.length; i++) {
      const line = lines[i];
      if (fence) { const c = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line); if (c && c[1][0] === fence[0] && c[1].length >= fence.length) fence = null; continue; }
      const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line); if (f) { fence = f[1]; continue; }
      const dv = /^\s{0,3}(:{3,})\s*(.*?)\s*$/.exec(line);
      if (dv) { const rest = dv[2].replace(/\s*:{3,}\s*$/, ''); depth = rest === '' ? Math.max(0, depth - 1) : depth + 1; continue; }
      if (depth) continue;
      const h = /^(#{1,2})(\s+.*)?$/.exec(line);
      if (!h) continue;
      let rest = (h[2] || '').trim();
      const am = /\s*\{([^{}]*)\}\s*$/.exec(rest);
      let attr = am ? am[1] : '';
      const title = am ? rest.slice(0, am.index).trimEnd() : rest;
      const a = parseAttrs(attr);
      if (a.id === 'pageDeFin' || a.classes.includes('unnumbered')) continue;
      let want;
      if (h[1].length === 1) { ch++; sec = 0; want = `chapters_${ch}`; }
      else { sec++; want = `section_${Math.max(ch, 0)}_${sec}`; }
      if (a.id === want) continue;
      if (a.id) attr = attr.replace('#' + a.id, '#' + want);
      else attr = ('#' + want + ' ' + attr).trim();
      lines[i] = `${h[1]} ${title}${title ? ' ' : ''}{${attr}}`;
      changed++;
    }
    return { text: lines.join('\n'), changed };
  }

  /** Remplace ou ajoute une clé de premier niveau dans l'entête YAML (sans reformater le reste). */
  function setYamlKey(text, key, value) {
    const fm = splitFrontMatter(String(text));
    const lines = fm.lines.slice();
    const line = value === null ? null : `${key}: ${typeof value === 'boolean' ? value : JSON.stringify(String(value))}`;
    if (fm.bodyStart === 0) {
      if (line === null) return text;
      return ['---', line, '---', ''].concat(lines).join('\n');
    }
    const end = fm.bodyStart - 1;
    for (let i = 1; i < end; i++) {
      if (new RegExp(`^${key.replace(/[-]/g, '\\-')}\\s*:`).test(lines[i])) {
        let j = i + 1;
        while (j < end && /^(\s+|-\s)/.test(lines[j])) j++; // valeur multi-lignes
        if (line === null) lines.splice(i, j - i); else lines.splice(i, j - i, line);
        return lines.join('\n');
      }
    }
    if (line === null) return text;
    lines.splice(end, 0, line);
    return lines.join('\n');
  }

  function init(libs) { marked = libs.marked; jsyaml = libs.jsyaml; setupMarked(); }

  return { init, parse, renumber, setYamlKey, parseAttrs, formatDate, splitFrontMatter, highlight };
});
