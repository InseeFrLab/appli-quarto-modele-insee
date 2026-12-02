/*
 * github.js : échanges avec l'API REST de GitHub, directement depuis le navigateur.
 *   - publish()          enregistre une présentation dans une branche et ouvre (ou complète) une pull request ;
 *   - listPresentations(), listOpenPrs(), fetchPresentation() : réimport depuis un dépôt.
 * Aucun serveur intermédiaire : le jeton de l'utilisateur n'est envoyé qu'à api.github.com.
 * Toutes les modifications d'une publication forment un seul commit (API Git Data).
 */
(function (root) {
  'use strict';

  const API = 'https://api.github.com';
  const WORKFLOW = '.github/workflows/presentations.yml';

  class GHError extends Error {
    constructor(message, status, code, extra) { super(message); this.status = status; this.code = code; Object.assign(this, extra || {}); }
  }

  function create(opts) {
    const o = Object.assign({ fetch: (root.fetch || fetch).bind(root), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }, opts || {});
    let token = '';

    async function api(method, path, body, { allow404 = false } = {}) {
      const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
      if (token) headers.Authorization = 'Bearer ' + token;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      let res;
      try {
        res = await o.fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
      } catch (e) {
        throw new GHError('GitHub est injoignable depuis ce navigateur (réseau ou pare-feu).', 0, 'network');
      }
      if (allow404 && (res.status === 404 || res.status === 409)) return null;
      if (res.status === 204) return {};
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok) throw explain(res.status, data, path);
      return data;
    }

    function explain(status, data, path) {
      const msg = (data && data.message) || '';
      if (status === 401) return new GHError('Jeton GitHub refusé (expiré ou mal copié).', status, 'auth');
      if (/workflow/i.test(msg)) return new GHError('Le jeton n\'a pas le droit « Workflows : Read and write », nécessaire pour ajouter le workflow de déploiement. Ajoutez ce droit, ou décochez l\'ajout du workflow.', status, 'workflow-scope');
      if (status === 403 && /rate limit/i.test(msg)) return new GHError('Limite d\'appels à GitHub atteinte : réessayez dans quelques minutes.', status, 'rate');
      if (status === 403 || (status === 404 && /\/(git|pulls|forks)/.test(path))) return new GHError('Le jeton n\'a pas les droits nécessaires sur ce dépôt (Contents et Pull requests en écriture).', status, 'forbidden');
      if (status === 404) return new GHError('Dépôt introuvable, ou invisible avec ce jeton.', status, 'not-found');
      if (status === 422 && /\/pulls$/.test(path) && /already exists/i.test(JSON.stringify(data))) return new GHError('Cette pull request existe déjà.', status, 'exists');
      return new GHError(`GitHub : ${msg || 'erreur ' + status}`, status, 'api');
    }

    /* ---------- utilitaires ---------- */
    function parseRepo(s) {
      const m = /^(?:https?:\/\/github\.com\/|git@github\.com:)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(String(s || '').trim());
      return m ? `${m[1]}/${m[2]}` : null;
    }
    const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
    function b64ToBytes(b64) {
      const bin = atob(String(b64).replace(/\s/g, '')); const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    function bytesToB64(bytes) {
      let s = ''; const CH = 0x8000;
      for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
      return btoa(s);
    }
    // identifiant git d'un contenu (sha1 de « blob <taille>\0<contenu> ») : évite de renvoyer un fichier inchangé
    async function gitSha(bytes) {
      const subtle = root.crypto && root.crypto.subtle;
      if (!subtle) return null;
      const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
      const all = new Uint8Array(head.length + bytes.length); all.set(head); all.set(bytes, head.length);
      const h = new Uint8Array(await subtle.digest('SHA-1', all));
      return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
    }
    function stamp(d) {
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
    }

    /* ---------- lecture ---------- */
    const getUser = () => api('GET', '/user');
    const getRepo = (repo) => api('GET', `/repos/${repo}`);
    async function headSha(repo, branch) {
      const r = await api('GET', `/repos/${repo}/git/ref/heads/${enc(branch)}`, undefined, { allow404: true });
      return r && r.object ? r.object.sha : null;
    }
    async function treeOf(repo, commitSha) {
      const c = await api('GET', `/repos/${repo}/git/commits/${commitSha}`);
      const t = await api('GET', `/repos/${repo}/git/trees/${c.tree.sha}?recursive=1`);
      return { treeSha: c.tree.sha, entries: t.tree || [], truncated: !!t.truncated };
    }
    async function findPr(baseRepo, headOwner, branch) {
      const list = await api('GET', `/repos/${baseRepo}/pulls?state=all&per_page=10&head=${encodeURIComponent(headOwner + ':' + branch)}`);
      return (list || []).find((p) => p.state === 'open') || (list || [])[0] || null;
    }

    async function listOpenPrs(repo) {
      const list = await api('GET', `/repos/${repo}/pulls?state=open&per_page=50`);
      return (list || []).map((p) => ({ number: p.number, title: p.title, url: p.html_url, branch: p.head.ref, headRepo: p.head.repo ? p.head.repo.full_name : null, user: p.user && p.user.login }));
    }

    async function listPresentations(repo, ref, folder) {
      const sha = await headSha(repo, ref);
      if (!sha) throw new GHError(`Branche « ${ref} » introuvable.`, 404, 'no-branch');
      const { entries } = await treeOf(repo, sha);
      const re = new RegExp(`^${folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([^/]+)/index\\.qmd$`);
      return { sha, items: entries.filter((e) => e.type === 'blob' && re.test(e.path)).map((e) => ({ dir: e.path.replace(/\/index\.qmd$/, ''), name: re.exec(e.path)[1] })) };
    }

    const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' };
    /** Récupère index.qmd et les images d'un dossier de présentation. */
    async function fetchPresentation(repo, ref, dir) {
      const sha = await headSha(repo, ref);
      if (!sha) throw new GHError(`Branche « ${ref} » introuvable.`, 404, 'no-branch');
      const { entries } = await treeOf(repo, sha);
      const inDir = entries.filter((e) => e.type === 'blob' && e.path.startsWith(dir + '/'));
      const qmdEntry = inDir.find((e) => e.path === dir + '/index.qmd');
      if (!qmdEntry) throw new GHError(`${dir}/index.qmd introuvable sur ${ref}.`, 404, 'no-qmd');
      const blob = async (s) => (await api('GET', `/repos/${repo}/git/blobs/${s}`)).content;
      const qmd = new TextDecoder().decode(b64ToBytes(await blob(qmdEntry.sha)));
      const assets = {}; const skipped = [];
      await Promise.all(inDir.filter((e) => e !== qmdEntry).map(async (e) => {
        const rel = e.path.slice(dir.length + 1);
        const ext = (/\.([^.]+)$/.exec(rel) || [])[1];
        const mime = MIME[(ext || '').toLowerCase()];
        if (!mime) { skipped.push(rel); return; }
        assets[rel] = `data:${mime};base64,${String(await blob(e.sha)).replace(/\s/g, '')}`;
      }));
      return { qmd, assets, skipped, sha };
    }

    /* ---------- écriture ---------- */
    async function ensureFork(base, me) {
      if (base.permissions && base.permissions.push) return base.full_name;
      const own = await api('GET', `/repos/${me}/${base.name}`, undefined, { allow404: true });
      let full = own && own.fork && own.parent && own.parent.full_name === base.full_name ? own.full_name : null;
      if (!full) {
        const f = await api('POST', `/repos/${base.full_name}/forks`, { default_branch_only: true });
        full = f.full_name;
        for (let i = 0; i < 20; i++) { // la copie est asynchrone côté GitHub
          if (await headSha(full, base.default_branch)) break;
          await o.sleep(1500);
        }
      }
      try { await api('POST', `/repos/${full}/merge-upstream`, { branch: base.default_branch }); } catch (e) { /* copie déjà à jour, ou divergente */ }
      return full;
    }

    /**
     * Publie une présentation dans une branche et ouvre une pull request (ou complète celle en cours).
     * @param {object} p
     *   repo        « compte/dépôt » cible
     *   dir         dossier de la présentation (ex. presentations/budget-2027)
     *   files       { chemin relatif à dir : { text } | { base64 } }
     *   extra       { chemin depuis la racine : { text } } fichiers ajoutés seulement s'ils manquent (initialisation)
     *   link        lien enregistré lors d'une publication précédente { repo, dir, branch, headRepo, sha }
     *   force       publier même si la branche a reçu d'autres commits depuis
     *   title, body, message, draft
     *   onStep      (texte) => void, pour afficher la progression
     */
    async function publish(p) {
      const step = p.onStep || (() => {});
      step('Connexion à GitHub…');
      const repo = parseRepo(p.repo);
      if (!repo) throw new GHError('Dépôt invalide : indiquez « compte/dépôt ».', 0, 'bad-repo');
      const [me, base] = await Promise.all([getUser(), getRepo(repo)]);
      const headRepo = await ensureFork(base, me.login);
      const headOwner = headRepo.split('/')[0];
      const fork = headRepo !== base.full_name;

      // branche : celle de la publication précédente si sa PR est encore ouverte, sinon une nouvelle
      const sameTarget = p.link && p.link.repo === base.full_name && p.link.dir === p.dir && p.link.headRepo === headRepo;
      let branch = null; let pr = null; let parent = null;
      if (sameTarget && p.link.branch) {
        step('Recherche de la pull request en cours…');
        pr = await findPr(base.full_name, headOwner, p.link.branch);
        const sha = pr && pr.state === 'open' ? await headSha(headRepo, p.link.branch) : null;
        if (sha) {
          if (p.link.sha && sha !== p.link.sha && !p.force) {
            throw new GHError('La branche de la pull request a reçu d\'autres commits depuis votre dernière publication.', 409, 'diverged', { branch: p.link.branch, remoteSha: sha, prUrl: pr.html_url });
          }
          branch = p.link.branch; parent = sha;
        } else pr = null;
      }
      if (!branch) {
        const slug = p.dir.split('/').pop();
        branch = `atelier/${slug}`;
        if (await headSha(headRepo, branch)) branch = `atelier/${slug}-${stamp(new Date())}`;
        parent = await headSha(headRepo, base.default_branch);
        if (!parent) throw new GHError(`La branche ${base.default_branch} est introuvable : le dépôt est-il vide ? Créez au moins un premier commit (un README suffit).`, 404, 'empty-repo');
      }

      step('Préparation des fichiers…');
      const { treeSha, entries } = await treeOf(headRepo, parent);
      const existing = new Map(entries.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
      const wanted = [];
      for (const [rel, f] of Object.entries(p.files)) wanted.push({ path: `${p.dir}/${rel}`, f });
      const added = [];
      for (const [path, f] of Object.entries(p.extra || {})) if (!existing.has(path)) { wanted.push({ path, f }); added.push(path); }

      const tree = [];
      let sent = 0;
      for (const { path, f } of wanted) {
        const bytes = f.base64 != null ? b64ToBytes(f.base64) : new TextEncoder().encode(f.text);
        const sha = await gitSha(bytes);
        if (sha && existing.get(path) === sha) continue; // inchangé
        step(`Envoi de ${path.split('/').pop()}…`);
        const blob = await api('POST', `/repos/${headRepo}/git/blobs`, f.base64 != null ? { content: f.base64, encoding: 'base64' } : { content: bytesToB64(bytes), encoding: 'base64' });
        tree.push({ path, mode: path.endsWith('.sh') ? '100755' : '100644', type: 'blob', sha: blob.sha });
        sent++;
      }

      let commitSha = parent;
      if (tree.length) {
        step('Création du commit…');
        const t = await api('POST', `/repos/${headRepo}/git/trees`, { base_tree: treeSha, tree });
        const c = await api('POST', `/repos/${headRepo}/git/commits`, { message: p.message || `Présentation ${p.dir}`, tree: t.sha, parents: [parent] });
        commitSha = c.sha;
        if (pr || (await headSha(headRepo, branch))) await api('PATCH', `/repos/${headRepo}/git/refs/heads/${enc(branch)}`, { sha: commitSha, force: false });
        else await api('POST', `/repos/${headRepo}/git/refs`, { ref: `refs/heads/${branch}`, sha: commitSha });
      }

      let created = false;
      if (!pr) {
        if (!tree.length) {
          return { unchanged: true, repo: base.full_name, headRepo, branch: null, sha: parent, added, fork };
        }
        step('Ouverture de la pull request…');
        pr = await api('POST', `/repos/${base.full_name}/pulls`, {
          title: p.title || `Présentation ${p.dir}`, head: fork ? `${headOwner}:${branch}` : branch, base: base.default_branch,
          body: p.body || '', draft: !!p.draft, maintainer_can_modify: fork ? true : undefined,
        });
        created = true;
      }
      return {
        repo: base.full_name, headRepo, branch, sha: commitSha, fork, created, added, sent,
        unchanged: !tree.length, prNumber: pr.number, prUrl: pr.html_url, pagesHint: base.has_pages ? `https://${base.owner.login.toLowerCase()}.github.io/${base.name}/` : null,
      };
    }

    return {
      setToken(t) { token = String(t || '').trim(); }, hasToken() { return !!token; },
      parseRepo, getUser, getRepo, headSha, listOpenPrs, listPresentations, fetchPresentation, publish,
      WORKFLOW, GHError,
    };
  }

  const GH = create();
  GH.create = create; // pour les tests (fetch simulé)
  root.GH = GH;
  if (typeof module !== 'undefined') module.exports = { create };
})(typeof window !== 'undefined' ? window : globalThis);
