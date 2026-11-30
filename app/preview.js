/*
 * preview.js : cadre d'aperçu. Reçoit le HTML des diapositives depuis l'éditeur
 * (postMessage) et le présente avec reveal.js, comme le ferait le rendu Quarto.
 */
(function () {
  'use strict';
  const slidesEl = document.querySelector('.reveal .slides');
  const revealEl = document.querySelector('.reveal');
  const footerHost = document.getElementById('qie-footer-host');
  let ready = false;
  let presenting = false;
  let logoEl = null;
  let footerEl = null;
  let mathLoading = null;
  let lastConfigKey = '';
  const parentOrigin = '*';

  const post = (msg) => { try { parent.postMessage(Object.assign({ source: 'qie-preview' }, msg), parentOrigin); } catch (e) { /* hors cadre */ } };

  function updateChrome() {
    if (!ready) return;
    const cur = Reveal.getCurrentSlide();
    const id = cur ? cur.id : '';
    const show = id === 'title-slide' || id === 'pageDeFin';
    if (footerEl) footerEl.classList.toggle('qie-hidden', !show);
    if (logoEl) logoEl.classList.toggle('qie-hidden', !show);
    const idx = Reveal.getIndices();
    post({ type: 'slide', h: idx.h, v: idx.v || 0, total: Reveal.getTotalSlides(), index: Reveal.getSlidePastCount() });
  }

  function loadMath() {
    if (window.MathJax && window.MathJax.typesetPromise) return Promise.resolve();
    if (mathLoading) return mathLoading;
    window.MathJax = { tex: { inlineMath: [['\\(', '\\)']], displayMath: [['\\[', '\\]']] }, svg: { fontCache: 'global' }, startup: { typeset: false } };
    mathLoading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/mathjax/3.2.2/es5/tex-svg.min.js';
      s.onload = () => (window.MathJax.startup && window.MathJax.startup.promise ? window.MathJax.startup.promise.then(res) : res());
      s.onerror = rej;
      document.head.appendChild(s);
    });
    return mathLoading;
  }

  function typesetMath() {
    loadMath().then(() => window.MathJax.typesetPromise([slidesEl])).then(() => ready && Reveal.layout()).catch(() => {});
  }

  function setLogo(url) {
    if (!url) { if (logoEl) logoEl.remove(); logoEl = null; return; }
    if (!logoEl) { logoEl = document.createElement('img'); logoEl.className = 'slide-logo'; logoEl.alt = ''; revealEl.appendChild(logoEl); }
    if (logoEl.getAttribute('src') !== url) logoEl.setAttribute('src', url);
    revealEl.classList.add('has-logo');
  }

  function setFooter(html) {
    if (footerEl && footerEl.dataset.src === html) return;
    footerHost.innerHTML = html || '';
    footerEl = footerHost.querySelector('#footerPersonnalise');
    if (footerEl) footerEl.dataset.src = html;
    footerHost.querySelectorAll('a[href^="http"]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener'; });
  }

  function render(msg) {
    slidesEl.innerHTML = msg.html;
    setLogo(msg.logo);
    setFooter(msg.footer);
    const cfg = Object.assign({}, msg.config, {
      hash: false, history: false, respondToHashChanges: false, embedded: false,
      fragments: presenting, transition: presenting ? (msg.config.transition || 'slide') : 'none',
      backgroundTransition: presenting ? (msg.config.backgroundTransition || 'fade') : 'none',
      keyboard: true, overview: true, help: false, jumpToSlide: false, center: false,
      mouseWheel: false, previewLinks: false,
    });
    const target = msg.target;
    if (!ready) {
      Reveal.initialize(cfg).then(() => {
        ready = true;
        Reveal.on('slidechanged', updateChrome);
        Reveal.on('overviewhidden', updateChrome);
        if (target) Reveal.slide(target.h, target.v);
        lastConfigKey = JSON.stringify(cfg);
        updateChrome();
        post({ type: 'ready' });
      });
    } else {
      const key = JSON.stringify(cfg);
      if (key !== lastConfigKey) { Reveal.configure(cfg); lastConfigKey = key; }
      Reveal.sync();
      if (target) Reveal.slide(target.h, target.v);
      updateChrome();
    }
    // liens internes du sommaire : #/identifiant
    slidesEl.querySelectorAll('a[href^="#/"]').forEach((a) => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const id = decodeURIComponent(a.getAttribute('href').slice(2));
        const el = document.getElementById(id);
        if (el && ready) { const i = Reveal.getIndices(el); Reveal.slide(i.h, i.v); }
      });
    });
    if (msg.hasMath) typesetMath();
  }

  window.addEventListener('message', (e) => {
    const msg = e.data || {};
    if (msg.source !== 'qie-editor') return;
    switch (msg.type) {
      case 'render': render(msg); break;
      case 'goto':
        if (ready) {
          const cur = Reveal.getIndices();
          if (cur.h !== msg.h || (cur.v || 0) !== msg.v) Reveal.slide(msg.h, msg.v);
          document.querySelectorAll('.qie-cursor').forEach((n) => n.classList.remove('qie-cursor'));
          const s = Reveal.getSlide(msg.h, msg.v); if (s) s.classList.add('qie-cursor');
        }
        break;
      case 'nav': if (ready) Reveal[msg.dir === 'prev' ? 'prev' : 'next'](); break;
      case 'overview': if (ready) Reveal.toggleOverview(); break;
      case 'present':
        presenting = !!msg.on;
        if (ready) {
          Reveal.configure({ fragments: presenting, transition: presenting ? (msg.transition || 'slide') : 'none', backgroundTransition: presenting ? 'fade' : 'none' });
          if (presenting) { Reveal.slide(0, 0); revealEl.focus && revealEl.focus(); window.focus(); }
          setTimeout(() => Reveal.layout(), 60);
        }
        break;
      case 'layout': if (ready) Reveal.layout(); break;
      default: break;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && presenting) post({ type: 'escape' });
  });

  post({ type: 'boot' });
})();
