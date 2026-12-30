// Nos séances — films et séries de la maison.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, getDocs, getDocsFromCache, setDoc, deleteDoc, onSnapshot, writeBatch, serverTimestamp, query, where, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { FIREBASE_CONFIG, ADMIN_EMAIL, MP_URL } from "./config.js";
import { lireCSV, analyserNetflix, analyserGenerique, normTitre } from "./import.js";

const fb = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(fb);
const db = (() => { try { return initializeFirestore(fb, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch { return getFirestore(fb); } })();

// ---------- état ----------
const S = {
  user: null, moi: null, membres: [], reglages: {}, titres: new Map(), vus: {}, envies: new Map(), communs: new Map(),
  unsub: [], genres: { movie: [], tv: [] }, details: new Map(), proches: new Map(), livres: null,
  q: "", dec: { titre: "", abos: true, type: "movie", genres: [], de: "", a: "", noteMin: "", tri: "popularity.desc", masquer: "tous", personne: null, page: 1 },
  env: { onglet: "commun", dispo: true }, soir: { type: "movie", court: false, qui: "deux", tirage: null },
  stats: { qui: "tous", an: "tout" }, imp: null,
  vusP: { qui: "tous", type: "", tri: "date", genre: "", q: "", sansNote: false, n: 60, vue: (() => { try { return JSON.parse(localStorage.getItem("ns-vue-vus") || "null") || "liste"; } catch { return "liste"; } })() },
  quiSeries: (() => { try { return JSON.parse(localStorage.getItem("ns-qui-series") || "null") || "tous"; } catch { return "tous"; } })(), completion: { reste: 0, actif: false }
};
const $app = document.getElementById("app");
const $nav = document.getElementById("nav");

// ---------- outils ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const virg = (n, d = 1) => (n == null || isNaN(n)) ? "–" : Number(n).toFixed(d).replace(".", ",");
const cleDe = (type, id) => `${type}-${id}`;
const deCle = (k) => { const [type, id] = String(k).split("-"); return { type, id: +id }; };
const dateFr = (s) => { if (!s) return ""; const d = new Date(s.length === 10 ? s + "T12:00:00" : s); return isNaN(d) ? "" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }); };
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const nomDe = (uid) => (S.membres.find((m) => m.uid === uid) || {}).nom || "?";
const autres = () => S.membres.filter((m) => m.uid !== S.user.uid);
const typeTxt = (t) => t === "tv" ? "Série" : "Film";
const IMG = (p, w = "w342") => p ? `https://image.tmdb.org/t/p/${w}${p}` : "";
const ico = {
  des: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="16" cy="16" r="1.3" fill="currentColor"/>',
  retour: '<path d="M15 18l-6-6 6-6"/>',
  accueil: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  boussole: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  coeur: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  coche: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  loupe: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  grille: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
  liste: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  lecture: '<path d="M8 5v14l11-7z"/>'
};
const svg = (p, s = 22) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
function toast(m) { const t = document.getElementById("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3000); }
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
const retour = () => `<button class="lien-retour" onclick="history.length > 1 ? history.back() : (location.hash = '#/')">${svg(ico.retour, 18)}Retour</button>`;

// ---------- TMDB ----------
async function tmdb(chemin, params = {}) {
  const cle = (S.reglages.tmdb || "").trim();
  if (!cle) throw new Error("cle");
  const u = new URL("https://api.themoviedb.org/3" + chemin);
  const p = { language: "fr-FR", ...params };
  const bearer = cle.length > 60;
  if (!bearer) p.api_key = cle;
  for (const [k, v] of Object.entries(p)) if (v !== "" && v != null) u.searchParams.set(k, v);
  const headers = bearer ? { Authorization: "Bearer " + cle, accept: "application/json" } : { accept: "application/json" };
  for (let essai = 0; ; essai++) {
    const ac = new AbortController(); const minuteur = setTimeout(() => ac.abort(), 15000);
    let r;
    try { r = await fetch(u, { headers, signal: ac.signal }); }
    catch (e) { clearTimeout(minuteur); if (essai < 2) { await new Promise((ok) => setTimeout(ok, 1500 * (essai + 1))); continue; } throw new Error("réseau"); }
    clearTimeout(minuteur);
    if (r.status === 401) throw new Error("cle");
    if ((r.status === 429 || r.status >= 500) && essai < 3) { const att = (+r.headers.get("Retry-After") || 2) * 1000; await new Promise((ok) => setTimeout(ok, att)); continue; }
    if (!r.ok) throw new Error("TMDB " + r.status);
    return r.json();
  }
}
const erreurTmdb = (e) => e.message === "cle"
  ? `<div class="erreur">La clé TMDB manque ou n'est pas valide. <a href="#/reglages">Ouvrir les réglages</a></div>`
  : `<div class="erreur">TMDB ne répond pas pour l'instant (${esc(e.message)}). Réessayez dans un moment.</div>`;

// résultat TMDB -> titre
function versTitre(r, type) {
  type = r.media_type || type;
  return {
    key: cleDe(type, r.id), type, id: r.id, titre: r.title || r.name || "", titreOriginal: r.original_title || r.original_name || "",
    annee: (r.release_date || r.first_air_date || "").slice(0, 4), poster: r.poster_path || null,
    genreIds: r.genre_ids || (r.genres || []).map((g) => g.id), note: r.vote_average ?? null, fond: r.backdrop_path || null
  };
}
async function chargerGenres() {
  const c = lsGet("ns-genres");
  if (c && c.t > Date.now() - 7 * 864e5) { S.genres = c.g; return; }
  const [m, t] = await Promise.all([tmdb("/genre/movie/list"), tmdb("/genre/tv/list")]);
  S.genres = { movie: m.genres, tv: t.genres }; lsSet("ns-genres", { t: Date.now(), g: S.genres });
}
const nomGenre = (id) => { for (const l of [S.genres.movie, S.genres.tv]) { const g = l.find((x) => x.id === id); if (g) return g.name; } return null; };

// fiche complète (réalisateurs, durée, plateformes) — mémorisée pour la session
async function details(type, id) {
  const k = cleDe(type, id);
  if (S.details.has(k)) return S.details.get(k);
  const d = await tmdb(`/${type}/${id}`, { append_to_response: "credits,watch/providers,videos", include_video_language: "fr,en,null" });
  S.details.set(k, d);
  const real = type === "movie" ? (d.credits?.crew || []).filter((c) => c.job === "Director").map((c) => c.name) : (d.created_by || []).map((c) => c.name);
  const duree = type === "movie" ? d.runtime || null : (d.episode_run_time || [])[0] || null;
  const t = { ...versTitre(d, type), genres: (d.genres || []).map((g) => g.name), realisateurs: real, duree, saisons: d.number_of_seasons || null, rafraichi: Date.now() };
  if (type === "tv") { t.prochain = d.next_episode_to_air ? { date: d.next_episode_to_air.air_date || null, saison: d.next_episode_to_air.season_number || null } : null; t.derniereDiffusion = d.last_air_date || null; t.enProduction = !!d.in_production; }
  const ancien = S.titres.get(k);
  enregistrerTitre(t);
  const fr = d["watch/providers"]?.results?.FR || {};
  lsSet("ns-dispo-" + k, { t: Date.now(), fr: { flatrate: fr.flatrate || [], rent: fr.rent || [], buy: fr.buy || [], link: fr.link || "" } });
  return d;
}
function enregistrerTitre(t) {
  const o = { ...t }; delete o.key; o.majLe = serverTimestamp();
  S.titres.set(t.key, { ...(S.titres.get(t.key) || {}), ...t });
  return setDoc(doc(db, "films_titres", t.key), o, { merge: true }).catch(() => { });
}
// disponibilité en France (cache d'une journée)
async function dispo(k) {
  const c = lsGet("ns-dispo-" + k);
  if (c && c.t > Date.now() - 864e5) return c.fr;
  const { type, id } = deCle(k);
  const r = await tmdb(`/${type}/${id}/watch/providers`);
  const fr = r.results?.FR || {};
  const v = { flatrate: fr.flatrate || [], rent: fr.rent || [], buy: fr.buy || [], link: fr.link || "" };
  lsSet("ns-dispo-" + k, { t: Date.now(), fr: v });
  return v;
}
const abosIds = () => (S.reglages.abonnements || []).map((a) => a.id);
function surAbos(fr) { const ids = abosIds(); return (fr.flatrate || []).filter((p) => ids.includes(p.provider_id)); }
function texteDispo(fr) {
  const a = surAbos(fr);
  if (a.length) return a[0].provider_name;
  if ((fr.flatrate || []).length) return "Autre abonnement";
  if ((fr.rent || []).length || (fr.buy || []).length) return "Location ou achat";
  return "Pas en ligne";
}

// ---------- qui a vu quoi ----------
const vuDe = (uid, k) => (S.vus[uid] || new Map()).get(k);
const vuPar = (k) => S.membres.map((m) => ({ m, v: vuDe(m.uid, k) })).filter((x) => x.v && x.v.statut);
const estVuPar = (uid, k) => { const v = vuDe(uid, k); return v && (v.statut === "vu" || v.statut === "en_cours" || v.statut === "abandonne"); };
const vuParQuelquun = (k) => S.membres.some((m) => estVuPar(m.uid, k));
const STATUTS = { vu: "Vu", en_cours: "En cours", abandonne: "Abandonnée" };
function txtStatut(v, type) {
  if (!v) return "Pas vu";
  let s = type === "tv" ? (v.statut === "vu" ? "Vue" : STATUTS[v.statut]) : "Vu";
  if (type === "tv" && v.derniereSaison) s += ` · saison ${v.derniereSaison}`;
  if (v.vuLe) s += ` · ${dateFr(v.vuLe)}`;
  if (v.note) s += ` · ${v.note}/10`;
  return s;
}
const moyenneFamille = (k) => { const n = S.membres.map((m) => vuDe(m.uid, k)?.note).filter(Boolean); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null; };

// ---------- vignettes ----------
const squelettes = (n, grille) => Array.from({ length: n }, () => `<div class="affiche" aria-hidden="true"><div class="img sq"></div><span class="titre sq" style="height:12px;border-radius:4px;width:80%"></span></div>`).join("");
const LOGO = (p) => p ? `https://image.tmdb.org/t/p/w92${p}` : "";
// recherche du titre sur la plateforme (pas de lien direct fourni par TMDB)
function lienPlateforme(nom, titre) {
  const q = encodeURIComponent(titre);
  if (/^netflix/i.test(nom)) return `https://www.netflix.com/search?q=${q}`;
  if (/amazon|prime video/i.test(nom)) return `https://www.primevideo.com/search?phrase=${q}`;
  if (/disney/i.test(nom)) return `https://www.disneyplus.com/search?q=${q}`;
  if (/canal/i.test(nom)) return `https://www.canalplus.com/recherche/?q=${q}`;
  if (/apple/i.test(nom)) return `https://tv.apple.com/fr/search?term=${q}`;
  if (/paramount/i.test(nom)) return `https://www.paramountplus.com/fr/search/?q=${q}`;
  if (/max|hbo/i.test(nom)) return `https://play.max.com/search?q=${q}`;
  return null;
}
function affiche(t, opt = {}) {
  const vu = vuParQuelquun(t.key);
  const img = IMG(t.poster);
  const marque = opt.logo ? `<img class="logo-pf" src="${esc(LOGO(opt.logo))}" alt="${esc(opt.badge || "")}" title="${esc(opt.badge || "")}">` : opt.badge ? `<span class="badge">${esc(opt.badge)}</span>` : "";
  const coin = opt.note ? `<span class="badge vu" style="background:var(--or);color:var(--fond)">${esc(opt.note)}</span>` : vu && !opt.sansVu ? `<span class="badge vu">Vu</span>` : "";
  return `<a class="affiche" href="#/t/${esc(t.key)}"><div class="img ${img ? "photo" : ""}" style="${img ? `background-image:url('${esc(img)}')` : ""}">${marque}${coin}${img ? "" : esc(t.titre)}</div><span class="titre">${esc(t.titre)}${t.annee ? ` (${esc(t.annee)})` : ""}</span></a>`;
}

// ---------- navigation ----------
function route() { const h = location.hash.replace(/^#\/?/, ""); const [ch, qs] = h.split("?"); const p = ch.split("/").filter(Boolean); return { v: p[0] || "accueil", id: p[1], p: new URLSearchParams(qs || "") }; }
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); rendre(); });
function nav(actif) {
  const items = [["accueil", "Accueil", ico.accueil], ["decouvrir", "Découvrir", ico.boussole], ["soir", "Ce soir", ico.des], ["envies", "Envies", ico.coeur], ["vus", "Nos vus", ico.coche]];
  $nav.innerHTML = items.map(([v, l, i]) => `<a href="#/${v === "accueil" ? "" : v}" class="${v === actif ? "on" : ""}" ${v === actif ? 'aria-current="page"' : ""}>${svg(i, 22)}<span>${l}</span></a>`).join("");
  $nav.hidden = false;
  const lp = document.getElementById("loupe"); if (lp) lp.hidden = actif === "cherche";
}

// ---------- connexion ----------
onAuthStateChanged(auth, async (u) => {
  S.unsub.forEach((f) => f()); S.unsub = []; S.user = u; S.moi = null;
  if (!u) { $nav.hidden = true; vueConnexion(); return; }
  try {
    let m = await getDoc(doc(db, "films_membres", u.uid));
    if (!m.exists() && (u.email || "").toLowerCase() === ADMIN_EMAIL) {
      const p = await getDoc(doc(db, "users", u.uid));
      await setDoc(doc(db, "films_membres", u.uid), { nom: p.exists() ? p.data().nom || "Xavier" : "Xavier", email: u.email.toLowerCase(), ajouteLe: serverTimestamp() });
      m = await getDoc(doc(db, "films_membres", u.uid));
    }
    if (!m.exists()) {
      $nav.hidden = true;
      $app.innerHTML = `<div class="contenu" style="padding-top:40px"><div class="marque">Nos séances</div><div class="erreur">Ce compte n'a pas encore accès à Nos séances. Xavier peut vous ajouter depuis ses réglages.</div><button class="btn2" id="dec">Se déconnecter</button></div>`;
      document.getElementById("dec").onclick = () => signOut(auth);
  document.getElementById("resync").onclick = () => { localStorage.removeItem("ns-sync"); location.reload(); };
  document.getElementById("recap").onchange = async (e) => { try { await setDoc(doc(db, "films_membres", S.user.uid), { recap: e.target.checked }, { merge: true }); S.moi.recap = e.target.checked; toast(e.target.checked ? "Récapitulatif activé." : "Récapitulatif désactivé."); } catch { toast("Réglage non enregistré."); } }; return;
    }
    S.moi = { uid: u.uid, ...m.data() };
    await demarrer();
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="contenu" style="padding-top:40px"><div class="erreur">Impossible de charger vos données (${esc(e.code || e.message)}).</div><button class="btn2" onclick="location.reload()">Réessayer</button></div>`;
  }
});

// ---------- économie de lectures Firestore ----------
// L'offre gratuite de Firebase autorise 50 000 lectures par jour. Relire à chaque ouverture les ~1 700 titres
// et les ~1 500 visionnages de chacun l'épuisait vite. Désormais l'appli garde une copie sur l'appareil et ne
// demande au serveur que ce qui a changé depuis (champ majLe). Une relecture complète a lieu une fois par semaine
// (pour voir les suppressions faites sur un autre appareil), ou à la demande dans les réglages.
const SYNC_JOURS = 7;
const synchroComplete = (cle) => { const t = (lsGet("ns-sync") || {})[cle]; return !t || Date.now() - t > SYNC_JOURS * 864e5; };
const marquerSynchro = (cle) => { const o = lsGet("ns-sync") || {}; o[cle] = Date.now(); lsSet("ns-sync", o); };
const plusRecent = (docs) => { let m = 0; for (const d of docs) { const t = d.data().majLe?.toMillis?.() || 0; if (t > m) m = t; } return m; };
async function depuisCache(ref, cle) {
  if (synchroComplete(cle)) return null;
  try { const c = await getDocsFromCache(ref); return c.empty ? null : c; } catch { return null; }
}
// lecture unique (titres) : cache + nouveautés
async function lireIncremental(ref, cle) {
  const c = await depuisCache(ref, cle);
  if (!c) { const s = await getDocs(ref); marquerSynchro(cle); return s.docs; }
  const neufs = await getDocs(query(ref, where("majLe", ">", Timestamp.fromMillis(plusRecent(c.docs)))));
  const m = new Map(c.docs.map((d) => [d.id, d])); neufs.docs.forEach((d) => m.set(d.id, d));
  return [...m.values()];
}
// écoute en direct (visionnages) : cache + écoute des seuls changements
async function ecouterIncremental(ref, cle, cb) {
  const c = await depuisCache(ref, cle);
  if (!c) return onSnapshot(ref, (s) => { if (!s.metadata.fromCache) marquerSynchro(cle); cb(new Map(s.docs.map((d) => [d.id, d.data()]))); });
  // même objet Map partagé avec S.vus : une suppression faite ici (effacerVu) n'est pas réintroduite au changement suivant
  const m = new Map(c.docs.map((d) => [d.id, d.data()]));
  cb(m);
  return onSnapshot(query(ref, where("majLe", ">", Timestamp.fromMillis(plusRecent(c.docs)))), (s) => {
    s.docChanges().forEach((ch) => { if (ch.type === "removed") { if (!ch.doc.metadata.hasPendingWrites) m.delete(ch.doc.id); } else m.set(ch.doc.id, ch.doc.data()); });
    cb(m);
  });
}
// suppression d'un visionnage : l'écoute incrémentale ne voit pas les suppressions, on retire donc aussi la copie en mémoire
async function effacerVu(uid, k) { await deleteDoc(doc(db, "films_users", uid, "vus", k)); S.vus[uid]?.delete(k); }

async function demarrer() {
  const [mem, reg, tit] = await Promise.all([getDocs(collection(db, "films_membres")), getDoc(doc(db, "films_config", "reglages")), lireIncremental(collection(db, "films_titres"), "titres")]);
  S.membres = mem.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => (a.uid === S.user.uid ? -1 : b.uid === S.user.uid ? 1 : a.nom.localeCompare(b.nom)));
  S.reglages = reg.exists() ? reg.data() : {};
  S.titres = new Map(tit.map((d) => [d.id, { key: d.id, ...d.data() }]));
  let prets = 0; const total = S.membres.length + 2;
  const pret = () => { if (++prets === total) rendre(); else if (prets > total) rendre(); };
  for (const m of S.membres) {
    ecouterIncremental(collection(db, "films_users", m.uid, "vus"), "vus-" + m.uid, (v) => { S.vus[m.uid] = v; pret(); })
      .then((u) => S.unsub.push(u)).catch((e) => { console.error(e); S.vus[m.uid] = S.vus[m.uid] || new Map(); pret(); });
  }
  S.unsub.push(onSnapshot(collection(db, "films_users", S.user.uid, "envies"), (s) => { S.envies = new Map(s.docs.map((d) => [d.id, d.data()])); pret(); }));
  S.unsub.push(onSnapshot(collection(db, "films_communs"), (s) => { S.communs = new Map(s.docs.map((d) => [d.id, d.data()])); pret(); }));
  if (S.reglages.tmdb) { chargerGenres().catch(() => { }); setTimeout(completerEnFond, 4000); }
}

// Complète en arrière-plan les fiches vues (genres, durée, réalisateurs) et rafraîchit les séries suivies
async function completerEnFond() {
  const C = S.completion; if (C.actif || !S.reglages.tmdb) return; C.actif = true;
  const vus = new Map();
  for (const m of S.membres) for (const [k, v] of (S.vus[m.uid] || new Map())) { const a = vus.get(k); if (!a || (v.vuLe || "") > (a.vuLe || "")) vus.set(k, v); }
  const sansFiche = [...vus.keys()].filter((k) => !S.titres.get(k)?.genres);
  const ilYa3ans = new Date(Date.now() - 3 * 365 * 864e5).toISOString().slice(0, 10);
  const aRafraichir = [...vus.entries()].filter(([k, v]) => deCle(k).type === "tv" && (v.vuLe || "") >= ilYa3ans && !sansFiche.includes(k) && (S.titres.get(k)?.rafraichi || 0) < Date.now() - 7 * 864e5).map(([k]) => k);
  const file = [...sansFiche, ...aRafraichir];
  C.reste = file.length; let i = 0;
  const travail = async () => { while (i < file.length) { const k = file[i++]; const { type, id } = deCle(k); try { await details(type, id); } catch (e) { if (e.message === "cle") { i = file.length; return; } } C.reste--; const z = document.getElementById("compl-etat"); if (z) z.textContent = C.reste ? `Fiches en cours de complétion : ${C.reste} restantes.` : "Toutes les fiches sont complètes."; } };
  await Promise.all([travail(), travail(), travail()]);
  C.actif = false; C.reste = 0;
  if (["stats", "accueil", "vus"].includes(route().v)) rendre();
}


function vueConnexion() {
  $app.innerHTML = `<div class="contenu" style="padding-top:40px">
    <div class="marque">Nos séances</div><h1>Bonsoir</h1>
    <p class="discret">Connectez-vous avec votre compte du Marque-page.</p>
    <form id="f" class="carte">
      <label class="champ">Adresse e-mail<input type="email" id="e" autocomplete="username" required></label>
      <label class="champ">Mot de passe<input type="password" id="p" autocomplete="current-password" required></label>
      <div id="err"></div>
      <button class="btn" type="submit">Se connecter</button>
      <button class="btn2" type="button" id="oubli">Mot de passe oublié</button>
    </form></div>`;
  const err = (m) => (document.getElementById("err").innerHTML = m ? `<div class="erreur">${esc(m)}</div>` : "");
  document.getElementById("f").onsubmit = async (ev) => {
    ev.preventDefault(); err("");
    try { await signInWithEmailAndPassword(auth, document.getElementById("e").value.trim(), document.getElementById("p").value); }
    catch { err("Adresse ou mot de passe incorrect."); }
  };
  document.getElementById("oubli").onclick = async () => {
    const e = document.getElementById("e").value.trim(); if (!e) return err("Indiquez d'abord votre adresse e-mail.");
    try { await sendPasswordResetEmail(auth, e); toast("E-mail de réinitialisation envoyé."); } catch { err("Envoi impossible pour cette adresse."); }
  };
}

// ---------- rendu ----------
function rendre() {
  if (!S.moi) return;
  const r = route();
  const vues = { accueil: vueAccueil, cherche: vueCherche, t: vueFiche, decouvrir: vueDecouvrir, envies: vueEnvies, soir: vueSoir, import: vueImport, stats: vueStats, reglages: vueReglages, vus: vueVus };
  (vues[r.v] || vueAccueil)(r);
}
const sansCle = () => !S.reglages.tmdb ? `<a class="erreur" href="#/reglages" style="display:block">Dernière étape : collez la clé TMDB gratuite dans les réglages pour afficher les affiches, les notes et les plateformes.</a>` : "";

// ACCUEIL
function vueAccueil() {
  nav("accueil");
  const Q = S.quiSeries;
  const membresQ = Q === "tous" ? S.membres : S.membres.filter((m) => m.uid === Q);
  const enCours = [];
  for (const m of membresQ) for (const [k, v] of (S.vus[m.uid] || [])) if (v.statut === "en_cours" && deCle(k).type === "tv") enCours.push({ k, v, m });
  const parCle = new Map();
  enCours.forEach((x) => { const a = parCle.get(x.k) || { k: x.k, qui: [], v: x.v }; a.qui.push(x.m.nom); if ((x.v.vuLe || "") > (a.v.vuLe || "")) a.v = x.v; parCle.set(x.k, a); });
  const series = [...parCle.values()].sort((a, b) => (b.v.vuLe || "").localeCompare(a.v.vuLe || "")).slice(0, 6);
  const recents = [];
  for (const m of S.membres) for (const [k, v] of (S.vus[m.uid] || [])) if (v.statut === "vu" && v.vuLe) recents.push({ k, v });
  const recentsUniques = [...new Map(recents.sort((a, b) => b.v.vuLe.localeCompare(a.v.vuLe)).map((x) => [x.k, x])).values()].slice(0, 5);
  const il3mois = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const aNoter = [...(S.vus[S.user.uid] || new Map()).entries()].filter(([, v]) => (v.statut === "vu" || v.statut === "abandonne") && !v.note && (v.vuLe || "") >= il3mois).length;
  const nouv = nouvellesSaisons();
  const ligneTitre = (k, sous, droite) => { const t = S.titres.get(k) || { titre: "?" }; return `<a class="ligne" href="#/t/${esc(k)}"><div class="t"><b>${esc(t.titre)}</b><span>${sous}</span></div><span class="d">${droite}</span></a>`; };
  $app.innerHTML = `<div class="contenu">
    <div class="entete" style="margin-right:52px"><div class="marque">Nos séances</div><a class="pastille" href="#/reglages" aria-label="Réglages">${esc((S.moi.nom || "?")[0])}</a></div>
    <h1>Bonsoir ${esc(S.moi.nom)}</h1>
    ${sansCle()}
    <a class="gros" href="#/soir">${svg(ico.des, 28)}<div style="display:flex;flex-direction:column;gap:2px"><b>Qu'est-ce qu'on regarde ce soir ?</b><span>Tirage parmi vos envies disponibles</span></div></a>
    <div id="suivi"></div>
    ${aNoter ? `<a class="ligne" href="#/vus?anoter=1"><div class="t"><b>${aNoter} titre${aNoter > 1 ? "s" : ""} à noter</b><span>Vus ces trois derniers mois, sans note</span></div><span class="d">Noter</span></a>` : ""}
    ${nouv.length ? `<section style="display:flex;flex-direction:column;gap:10px"><h2>Nouvelles saisons</h2>${nouv.slice(0, 6).map((x) => ligneTitre(x.k, esc(x.txt), x.dispo ? "Sortie" : "Annoncée")).join("")}</section>` : ""}
    <section style="display:flex;flex-direction:column;gap:10px"><div class="entete"><h2>Envies disponibles sur vos abonnements</h2><a href="#/envies" style="font-size:13px">Envies</a></div><div class="rang" id="dispos">${S.reglages.tmdb ? squelettes(4) : "—"}</div></section>
    <section style="display:flex;flex-direction:column;gap:10px"><h2>Séries en cours</h2>
      ${S.membres.length > 1 ? `<div class="puces"><button class="puce ${Q === "tous" ? "on" : ""}" data-qs="tous">Nous deux</button>${S.membres.map((m) => `<button class="puce ${Q === m.uid ? "on" : ""}" data-qs="${esc(m.uid)}">${esc(m.nom)}</button>`).join("")}</div>` : ""}
      ${series.length ? series.map((x) => ligneTitre(x.k, `${esc(x.qui.join(", "))}${x.v.derniereSaison ? " · saison " + x.v.derniereSaison : ""}${x.v.vuLe ? " · " + dateFr(x.v.vuLe) : ""}`, "En cours")).join("") : `<p class="discret">Aucune série en cours.</p>`}</section>
    <section style="display:flex;flex-direction:column;gap:10px" id="reco-bloc" hidden><h2>Parce que vous avez aimé…</h2><p class="discret" id="reco-pourquoi"></p><div class="rang" id="reco"></div></section>
    <section style="display:flex;flex-direction:column;gap:10px"><div class="entete"><h2>Vus récemment</h2><a href="#/vus" style="font-size:13px">Tout voir</a></div>${recentsUniques.length ? recentsUniques.map((x) => { const qui = vuPar(x.k).map((y) => `${esc(y.m.nom)}${y.v.note ? " " + y.v.note : ""}`).join(" · "); const moy = moyenneFamille(x.k); return ligneTitre(x.k, qui, moy ? `<span style="font-family:'Bebas Neue';font-size:24px">${virg(moy)}</span>` : ""); }).join("") : `<p class="discret">Rien pour l'instant. Importez un historique pour commencer.</p>`}</section>
    <a href="#/import" style="font-size:13px;color:var(--doux);text-decoration:underline">Importer un historique Netflix, Prime Video ou Disney+</a>
  </div>`;
  $app.querySelectorAll("[data-qs]").forEach((b) => b.onclick = () => { S.quiSeries = b.dataset.qs; lsSet("ns-qui-series", S.quiSeries); vueAccueil(); });
  suiviCeSoir();
  if (S.reglages.tmdb) { remplirDispos(document.getElementById("dispos")); remplirReco(); }
}
// le lendemain d'un « Va pour celui-là » : l'avez-vous regardé ?
function suiviCeSoir() {
  const z = document.getElementById("suivi"); const c = lsGet("ns-ce-soir");
  if (!z || !c) return;
  const age = Date.now() - c.le;
  if (age > 7 * 864e5 || estVuPar(S.user.uid, c.k)) { localStorage.removeItem("ns-ce-soir"); return; }
  if (age < 3 * 3600e3) return; // on laisse le temps de regarder
  const t = S.titres.get(c.k) || { titre: "?" }; const { type } = deCle(c.k);
  const qui = S.membres.filter((m) => (c.qui || [S.user.uid]).includes(m.uid));
  z.innerHTML = `<div class="carte" style="border:1px solid var(--or)"><b>Alors, c'était bien ?</b><span class="discret">Vous aviez choisi <a href="#/t/${esc(c.k)}">${esc(t.titre)}</a>${qui.length > 1 ? " à deux" : ""}. Votre note :</span>
    <div class="notes">${Array.from({ length: 10 }, (_, i) => `<button data-sn="${i + 1}" aria-label="${i + 1} sur 10">${i + 1}</button>`).join("")}</div>
    <div class="btns"><button class="btn2" id="sn-vu">Vu, sans note</button><button class="btn2" id="sn-non">On ne l'a pas regardé</button></div></div>`;
  const marquer = async (note) => {
    const jour = new Date(c.le).toISOString().slice(0, 10);
    for (const m of qui) {
      const data = { statut: type === "tv" ? "en_cours" : "vu", vuLe: jour, source: "ce soir", majLe: serverTimestamp() };
      if (m.uid === S.user.uid && note) data.note = note;
      await setDoc(doc(db, "films_users", m.uid, "vus", c.k), data, { merge: true });
    }
    localStorage.removeItem("ns-ce-soir"); nettoyerCommun(c.k); toast(note ? `Noté ${note}/10.` : "C'est noté.");
    if (S.envies.has(c.k) && type !== "tv") deleteDoc(doc(db, "films_users", S.user.uid, "envies", c.k)).catch(() => { });
  };
  z.querySelectorAll("[data-sn]").forEach((b) => b.onclick = () => marquer(+b.dataset.sn));
  document.getElementById("sn-vu").onclick = () => marquer(null);
  document.getElementById("sn-non").onclick = () => { localStorage.removeItem("ns-ce-soir"); z.innerHTML = ""; };
}
// séries suivies (vues ou en cours) dont une saison plus récente est sortie ou annoncée
function nouvellesSaisons() {
  const res = []; const auj = aujourdhui();
  const suivies = new Map();
  for (const m of S.membres) for (const [k, v] of (S.vus[m.uid] || new Map())) if (deCle(k).type === "tv" && (v.statut === "vu" || v.statut === "en_cours")) { const a = suivies.get(k) || { s: 0, date: "" }; a.s = Math.max(a.s, v.derniereSaison || 0); if ((v.vuLe || "") > a.date) a.date = v.vuLe || ""; suivies.set(k, a); }
  for (const [k, a] of suivies) {
    const t = S.titres.get(k); if (!t || !t.saisons || !a.s) continue;
    const p = t.prochain;
    const futur = p && p.date && p.date > auj;
    const diffusees = futur && p.saison === t.saisons ? t.saisons - 1 : t.saisons;
    // une saison plus récente que la vôtre, diffusée après votre dernier visionnage
    if (diffusees > a.s && (t.derniereDiffusion || "") > a.date) res.push({ k, dispo: true, tri: t.derniereDiffusion, txt: `Saison ${diffusees} disponible · vous en étiez à la saison ${a.s}` });
    else if (futur && p.saison > a.s) res.push({ k, dispo: false, tri: p.date, txt: `Saison ${p.saison} le ${dateFr(p.date)} · vous en étiez à la saison ${a.s}` });
  }
  return res.sort((x, y) => (y.tri || "").localeCompare(x.tri || ""));
}
// suggestions à partir des titres notés 8 ou plus, disponibles sur vos abonnements
async function suggestions() {
  const aimes = [];
  for (const m of S.membres) for (const [k, v] of (S.vus[m.uid] || new Map())) if ((v.note || 0) >= 8) aimes.push({ k, v });
  if (!aimes.length) return [];
  aimes.sort((a, b) => (b.v.note - a.v.note) || (b.v.vuLe || "").localeCompare(a.v.vuLe || ""));
  const sources = [...new Set(aimes.map((x) => x.k))].slice(0, 6);
  const cache = lsGet("ns-reco2");
  if (cache && cache.t > Date.now() - 864e5 && cache.src === sources.join(",")) return cache.g;
  const vus = new Set(); for (const m of S.membres) for (const k of (S.vus[m.uid] || new Map()).keys()) vus.add(k);
  const deja = new Set();
  const groupes = await Promise.all(sources.map(async (k) => {
    const { type, id } = deCle(k);
    try {
      const r = await tmdb(`/${type}/${id}/recommendations`);
      const cand = r.results.slice(0, 15).map((x) => versTitre(x, type)).filter((t) => !vus.has(t.key));
      const ok = [];
      await Promise.all(cand.map(async (t) => { try { const a = surAbos(await dispo(t.key)); if (a.length) ok.push({ ...t, badge: a[0].provider_name, logo: a[0].logo_path }); } catch { } }));
      return { src: k, srcTitre: S.titres.get(k)?.titre || "", items: ok.sort((a, b) => (b.note || 0) - (a.note || 0)) };
    } catch { return { src: k, items: [] }; }
  }));
  // un même titre n'est proposé qu'une fois
  const g = groupes.map((x) => ({ ...x, items: x.items.filter((t) => !deja.has(t.key) && deja.add(t.key)).slice(0, 6) })).filter((x) => x.items.length);
  lsSet("ns-reco2", { t: Date.now(), src: sources.join(","), g });
  return g;
}
async function remplirReco() {
  const bloc = document.getElementById("reco-bloc"); if (!bloc) return;
  const g = await suggestions();
  if (!bloc.isConnected || !g.length) return;
  const liste = g.flatMap((x) => x.items).sort((a, b) => (b.note || 0) - (a.note || 0)).slice(0, 12);
  liste.forEach((t) => { if (!S.titres.has(t.key)) S.titres.set(t.key, t); });
  document.getElementById("reco-pourquoi").textContent = "D'après " + g.slice(0, 4).map((x) => x.srcTitre).filter(Boolean).join(", ") + ".";
  document.getElementById("reco").innerHTML = liste.map((t) => affiche(t, { badge: t.badge, logo: t.logo })).join("");
  bloc.hidden = false;
}
async function remplirDispos(z) {
  const cles = [...new Set([...S.communs.keys(), ...S.envies.keys()])].filter((k) => !vuParQuelquun(k));
  const ok = [];
  await Promise.all(cles.slice(0, 40).map(async (k) => { try { const a = surAbos(await dispo(k)); if (a.length) ok.push({ k, p: a[0].provider_name, l: a[0].logo_path }); } catch { } }));
  if (!z.isConnected) return;
  z.innerHTML = ok.length ? ok.map((x) => affiche(S.titres.get(x.k) || { key: x.k, titre: "?" }, { badge: x.p, logo: x.l })).join("") : `<p class="discret">${cles.length ? "Aucune de vos envies n'est sur vos abonnements pour l'instant." : "Ajoutez des envies depuis la fiche d'un film ou d'une série."}</p>`;
}

// DÉJÀ VU ?
function vueCherche() {
  nav("cherche");
  $app.innerHTML = `<div class="contenu"><h1>On l'a déjà vu ?</h1>
    <label class="champ">Titre, réalisateur ou acteur<input type="search" id="q" value="${esc(S.q)}" autocomplete="off" placeholder="Tapez quelques lettres"></label>
    ${sansCle()}<div id="res" style="display:flex;flex-direction:column;gap:10px"></div></div>`;
  const q = document.getElementById("q"); q.focus();
  let t; q.oninput = () => { clearTimeout(t); t = setTimeout(() => { S.q = q.value; chercher(); }, 350); };
  chercher();
}
function carteResultat(t) {
  const qui = vuPar(t.key);
  const pasVu = S.membres.filter((m) => !estVuPar(m.uid, t.key)).map((m) => m.nom);
  const img = IMG(t.poster, "w185");
  return `<a class="carte" href="#/t/${esc(t.key)}" style="flex-direction:row;gap:12px;color:var(--texte)">
    <div style="width:64px;height:96px;flex-shrink:0;border-radius:6px;background:#2a2320 center/cover no-repeat;${img ? `background-image:url('${esc(img)}')` : ""}"></div>
    <div style="display:flex;flex-direction:column;gap:5px;min-width:0"><b style="font-size:16px">${esc(t.titre)}</b><span class="discret">${typeTxt(t.type)}${t.annee ? " · " + esc(t.annee) : ""}${t.titreOriginal && t.titreOriginal !== t.titre ? " · " + esc(t.titreOriginal) : ""}</span>
    ${qui.length ? `<span class="etiq vu">Déjà vu</span><span style="font-size:13px">${qui.map((x) => `${esc(x.m.nom)} : ${esc(txtStatut(x.v, t.type))}`).join("<br>")}</span>${pasVu.length ? `<span class="discret">${esc(pasVu.join(" et "))} : pas vu</span>` : ""}` : `<span class="etiq">Jamais vu</span>`}</div></a>`;
}
async function chercher() {
  const z = document.getElementById("res"); if (!z) return;
  const q = S.q.trim(); const nq = normTitre(q);
  if (nq.length < 2) { z.innerHTML = `<p class="discret">Pratique au cinéma ou chez des amis : tapez trois lettres, l'appli dit qui l'a vu, quand, et la note de chacun.</p>`; return; }
  const locaux = [...S.titres.values()].filter((t) => vuParQuelquun(t.key) && (normTitre(t.titre).includes(nq) || normTitre(t.titreOriginal).includes(nq) || (t.realisateurs || []).some((r) => normTitre(r).includes(nq))));
  z.innerHTML = (locaux.length ? `<h2>Dans vos historiques</h2>` + locaux.slice(0, 10).map(carteResultat).join("") : "") + (S.reglages.tmdb ? `<p class="discret" id="att">Recherche sur TMDB…</p>` : "");
  if (!S.reglages.tmdb) return;
  try {
    const r = await tmdb("/search/multi", { query: q, include_adult: "false" });
    if (S.q.trim() !== q || !z.isConnected) return;
    const dejaLa = new Set(locaux.map((t) => t.key));
    const res = r.results.filter((x) => x.media_type === "movie" || x.media_type === "tv").map((x) => versTitre(x)).filter((t) => !dejaLa.has(t.key)).slice(0, 12);
    const pers = r.results.filter((x) => x.media_type === "person").slice(0, 3);
    document.getElementById("att")?.remove();
    z.insertAdjacentHTML("beforeend", (pers.length ? pers.map((p) => `<a class="ligne" href="#/decouvrir?personne=${p.id}&nom=${encodeURIComponent(p.name)}"><div class="t"><b>${esc(p.name)}</b><span>${p.known_for_department === "Directing" ? "Réalisation" : "Interprétation"}</span></div><span class="d">Voir ses films</span></a>`).join("") : "")
      + (res.length ? `<h2>Sur TMDB</h2>` + res.map((t) => { if (!S.titres.has(t.key)) S.titres.set(t.key, t); else S.titres.set(t.key, { ...t, ...S.titres.get(t.key) }); return carteResultat(S.titres.get(t.key)); }).join("") : locaux.length ? "" : `<p class="discret">Aucun résultat.</p>`));
  } catch (e) { document.getElementById("att")?.remove(); z.insertAdjacentHTML("beforeend", erreurTmdb(e)); }
}

// FICHE
async function vueFiche(r) {
  nav("");
  const k = r.id; const { type, id } = deCle(k);
  if (!id || !["movie", "tv"].includes(type)) { location.hash = "#/"; return; }
  const base = S.titres.get(k) || { key: k, type, id, titre: "…" };
  $app.innerHTML = `<div class="contenu">${retour()}<div class="fiche-haut"><div class="img sq"></div><div style="flex:1;display:flex;flex-direction:column;gap:10px"><h1 style="font-size:32px">${esc(base.titre)}</h1><div class="sq" style="height:14px;border-radius:4px;width:70%"></div><div class="sq" style="height:14px;border-radius:4px;width:50%"></div></div></div><div class="sq" style="height:46px;border-radius:10px"></div></div>`;
  let d = null, err = null;
  if (S.reglages.tmdb) { try { d = await details(type, id); } catch (e) { err = e; } }
  if (route().id !== k) return;
  dessinerFiche(k, d, err);
}
function dessinerFiche(k, d, err) {
  const { type, id } = deCle(k);
  const t = S.titres.get(k) || { key: k, type, id, titre: "?" };
  const fr = lsGet("ns-dispo-" + k)?.fr || { flatrate: [] };
  const mon = vuDe(S.user.uid, k);
  const moy = moyenneFamille(k);
  const real = t.realisateurs || [];
  const duree = t.duree ? (type === "movie" ? `${Math.floor(t.duree / 60)} h ${String(t.duree % 60).padStart(2, "0")}` : `${t.duree} min/épisode`) : "";
  const genres = (t.genres || (t.genreIds || []).map(nomGenre).filter(Boolean)).slice(0, 3).join(", ");
  const abos = surAbos(fr);
  const statuts = type === "tv" ? [["", "Pas vue"], ["en_cours", "En cours"], ["vu", "Vue"], ["abandonne", "Abandonnée"]] : [["", "Pas vu"], ["vu", "Vu"]];
  const saisons = t.saisons || d?.number_of_seasons || 0;
  const livre = livreAssocie(t);
  const img = IMG(t.poster);
  const fond = (d?.backdrop_path || t.fond) ? `background-image:linear-gradient(180deg,rgba(14,12,11,.55) 0%,rgba(14,12,11,.8) 60%,#0e0c0b 100%),url('${esc(IMG(d?.backdrop_path || t.fond, "w780"))}')` : "";
  const nomPf = (n) => n.replace(/ with Ads| Standard.*$| Basic.*$| Amazon Channel$/i, "").trim();
  const liens = [...new Map(abos.map((p) => [nomPf(p.provider_name), { p, u: lienPlateforme(p.provider_name, t.titre) || fr.link }])).values()].filter((x) => x.u);
  $app.innerHTML = `<div class="contenu"><div class="fiche-entete" style="${fond}">${retour()}
    <div class="fiche-haut"><div class="img" style="${img ? `background-image:url('${esc(img)}')` : ""}"></div>
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0"><h1 style="font-size:32px">${esc(t.titre)}</h1>
      <span class="discret">${typeTxt(type)}${t.annee ? " · " + esc(t.annee) : ""}${duree ? " · " + duree : ""}${saisons && type === "tv" ? ` · ${saisons} saison${saisons > 1 ? "s" : ""}` : ""}${genres ? " · " + esc(genres) : ""}</span>
      ${real.length ? `<span style="font-size:13px">${type === "tv" ? "Créée par" : "Réalisé par"} ${(() => { const ids = d ? (type === "movie" ? (d.credits?.crew || []).filter((c) => c.job === "Director") : (d.created_by || [])) : []; return ids.length ? ids.map((c) => `<a href="#/decouvrir?personne=${c.id}&nom=${encodeURIComponent(c.name)}">${esc(c.name)}</a>`).join(", ") : real.map((n) => esc(n)).join(", "); })()}</span>` : ""}
      <span class="discret">${abos.length ? "Inclus dans " + abos.map((p) => esc(p.provider_name)).join(", ") : esc(texteDispo(fr))}${fr.link ? ` · <a href="${esc(fr.link)}" target="_blank" rel="noopener">où le voir</a>` : ""}</span></div></div></div>
    ${err ? erreurTmdb(err) : sansCle()}
    <div class="carte"><b style="font-size:14px">Pour moi</b>
      <div class="puces">${statuts.map(([v, l]) => `<button class="puce ${(mon?.statut || "") === v ? "on" : ""}" data-statut="${v}">${l}</button>`).join("")}</div>
      ${mon?.statut ? `<div class="deux"><label class="champ">Vu le<input type="date" id="vule" value="${esc(mon.vuLe || "")}"></label>${type === "tv" && saisons ? `<label class="champ">Dernière saison vue<select id="saison"><option value="">–</option>${Array.from({ length: saisons }, (_, i) => `<option ${mon.derniereSaison === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>` : ""}</div>
      <span style="font-size:13px;font-weight:600">Ma note</span><div class="notes">${Array.from({ length: 10 }, (_, i) => `<button class="${mon.note === i + 1 ? "on" : ""}" data-note="${i + 1}" aria-label="${i + 1} sur 10">${i + 1}</button>`).join("")}</div>` : ""}
    </div>
    <div class="btns"><button class="btn" id="commun">${S.communs.has(k) ? "Retirer d'« ensemble »" : "+ À voir ensemble"}</button><button class="btn2" id="envie">${S.envies.has(k) ? "Retirer de mes envies" : "+ Mes envies"}</button></div>
    ${liens.length ? `<div class="plateformes">${liens.map((x) => `<a href="${esc(x.u)}" target="_blank" rel="noopener">${x.p.logo_path ? `<img src="${esc(LOGO(x.p.logo_path))}" alt="">` : ""}Regarder sur ${esc(nomPf(x.p.provider_name))}</a>`).join("")}</div><p class="discret" style="margin-top:-8px">Ouvre la recherche du titre sur la plateforme.</p>` : ""}

    <div class="chiffres"><div><b>${virg(t.note)}</b><span>Note TMDB</span></div><div><b>${moy ? virg(moy) : "–"}</b><span>${S.membres.length > 1 ? "Chez nous" : "Ma note"}</span></div><a href="https://www.allocine.fr/rechercher/?q=${encodeURIComponent(t.titre)}" target="_blank" rel="noopener" style="background:var(--carte);border-radius:10px;padding:10px 4px;display:flex;flex-direction:column;gap:2px"><b style="font-family:'Bebas Neue';font-weight:400;font-size:26px">AlloCiné</b><span style="font-size:11px;color:var(--doux)">Voir la note</span></a></div>
    ${d?.overview ? `<p style="margin:0;font-size:14px;line-height:1.5;color:#d8cfc4">${esc(d.overview)}</p>` : ""}
    ${(() => { const v = (d?.videos?.results || []).filter((x) => x.site === "YouTube" && (x.type === "Trailer" || x.type === "Teaser")).sort((a, b) => (a.iso_639_1 === "fr" ? -1 : 0) - (b.iso_639_1 === "fr" ? -1 : 0) || (a.type === "Trailer" ? -1 : 1)); return v.length ? `<a class="btn2" href="https://www.youtube.com/watch?v=${encodeURIComponent(v[0].key)}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;gap:8px">${svg('<path d="M8 5v14l11-7z"/>', 18)}Bande-annonce${v[0].iso_639_1 === "fr" ? "" : " (VO)"}</a>` : ""; })()}
    ${(d?.credits?.cast || []).length ? `<h2>Avec</h2><div class="puces">${d.credits.cast.slice(0, 10).map((c) => `<a class="puce" href="#/decouvrir?personne=${c.id}&nom=${encodeURIComponent(c.name)}" title="${esc(c.character || "")}">${esc(c.name)}</a>`).join("")}</div>` : ""}
    <h2>Qui l'a vu</h2>
    ${S.membres.map((m) => { const v = vuDe(m.uid, k); return `<div class="qui"><span>${esc(m.nom)}</span><span>${esc(txtStatut(v, type))}${m.uid !== S.user.uid && !v ? ` · <button class="lien-retour" style="display:inline;min-height:0" data-aussi="${esc(m.uid)}">vu aussi</button>` : ""}</span></div>`; }).join("")}
    ${livre ? `<div class="info">Un livre du même titre est dans votre bibliothèque : <a href="${MP_URL}#/livre/${esc(livre.id)}">${esc(livre.title)}</a>${livre.author ? " — " + esc(livre.author) : ""}.</div>` : ""}
    <section id="proches" style="display:flex;flex-direction:column;gap:10px" hidden></section>
    <div class="credits"><img src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg" alt="TMDB">Données TMDB · plateformes JustWatch</div>
  </div>`;
  if (S.reglages.tmdb && !err) remplirProches(k, t);
  if (!livre && S.livres === null) chargerLivres().then(() => { if (route().id === k && livreAssocie(t)) dessinerFiche(k, d, err); });
  const ecrire = (uid, data) => setDoc(doc(db, "films_users", uid, "vus", k), { ...data, majLe: serverTimestamp() }, { merge: true });
  $app.querySelectorAll("[data-statut]").forEach((b) => b.onclick = async () => {
    const s = b.dataset.statut;
    if (!s) { await effacerVu(S.user.uid, k); }
    else { await ecrire(S.user.uid, { statut: s, vuLe: mon?.vuLe || aujourdhui(), source: mon?.source || "manuel" }); if (s === "vu" && S.envies.has(k)) await deleteDoc(doc(db, "films_users", S.user.uid, "envies", k)); }
    nettoyerCommun(k); setTimeout(() => dessinerFiche(k, d, err), 150);
  });
  $app.querySelectorAll("[data-note]").forEach((b) => b.onclick = async () => { const n = +b.dataset.note; await ecrire(S.user.uid, { note: mon?.note === n ? null : n }); setTimeout(() => dessinerFiche(k, d, err), 150); });
  $app.querySelectorAll("[data-aussi]").forEach((b) => b.onclick = async () => { await ecrire(b.dataset.aussi, { statut: type === "tv" ? "en_cours" : "vu", vuLe: mon?.vuLe || aujourdhui(), source: "manuel" }); toast(`Noté pour ${nomDe(b.dataset.aussi)}.`); nettoyerCommun(k); setTimeout(() => dessinerFiche(k, d, err), 150); });
  const vl = document.getElementById("vule"); if (vl) vl.onchange = () => ecrire(S.user.uid, { vuLe: vl.value || null });
  const sa = document.getElementById("saison"); if (sa) sa.onchange = () => ecrire(S.user.uid, { derniereSaison: sa.value ? +sa.value : null });
  document.getElementById("commun").onclick = async () => {
    if (S.communs.has(k)) await deleteDoc(doc(db, "films_communs", k));
    else { if (!S.titres.get(k)?.genreIds) enregistrerTitre(t); else enregistrerTitre(S.titres.get(k)); await setDoc(doc(db, "films_communs", k), { proposePar: S.user.uid, ajouteLe: serverTimestamp() }); toast("Ajouté à « à voir ensemble »."); }
    setTimeout(() => dessinerFiche(k, d, err), 150);
  };
  document.getElementById("envie").onclick = async () => {
    if (S.envies.has(k)) await deleteDoc(doc(db, "films_users", S.user.uid, "envies", k));
    else { enregistrerTitre(S.titres.get(k) || t); await setDoc(doc(db, "films_users", S.user.uid, "envies", k), { ajouteLe: serverTimestamp() }); toast("Ajouté à vos envies."); }
    setTimeout(() => dessinerFiche(k, d, err), 150);
  };
}
// bas de fiche : titres proches (recommandations TMDB, complétées par les titres similaires), ceux de vos abonnements d'abord
async function chercherProches(k) {
  const { type, id } = deCle(k);
  const pasVus = (r) => r.results.map((x) => versTitre(x, type)).filter((t) => t.key !== k && !vuParQuelquun(t.key));
  const liste = pasVus(await tmdb(`/${type}/${id}/recommendations`));
  if (liste.length < 6) {
    const genres = S.titres.get(k)?.genreIds || [];
    const r = await tmdb(`/${type}/${id}/similar`).catch(() => ({ results: [] }));
    r.results = r.results.filter((x) => (x.vote_count || 0) >= 50 && (x.vote_average || 0) >= 6 && (x.genre_ids || []).some((g) => genres.includes(g)));
    for (const t of pasVus(r)) if (!liste.some((x) => x.key === t.key)) liste.push(t);
  }
  const res = await Promise.all(liste.slice(0, 18).map(async (t) => { try { const a = surAbos(await dispo(t.key))[0]; return { ...t, badge: a?.provider_name || "", logo: a?.logo_path || "" }; } catch { return { ...t, badge: "" }; } }));
  return [...res.filter((t) => t.badge), ...res.filter((t) => !t.badge)];
}
function dessinerProches(k, t, liste) {
  const z = document.getElementById("proches"); if (!z || route().id !== k) return;
  const l = liste.filter((x) => !vuParQuelquun(x.key)).slice(0, 12);
  z.hidden = !l.length; if (!l.length) return;
  l.forEach((x) => { if (!S.titres.has(x.key)) { const { badge, ...titre } = x; S.titres.set(x.key, titre); } });
  z.innerHTML = `<h2>Si vous avez aimé ${esc(t.titre)}, vous pourriez aimer…</h2><div class="rang">${l.map((x) => affiche(x, { badge: x.badge, logo: x.logo })).join("")}</div>`;
}
async function remplirProches(k, t) {
  const c = S.proches.get(k);
  if (Array.isArray(c)) return dessinerProches(k, t, c);
  if (c) return; // recherche déjà lancée : elle dessinera le bloc à la fin
  S.proches.set(k, true);
  try { const l = await chercherProches(k); S.proches.set(k, l); dessinerProches(k, t, l); }
  catch { S.proches.delete(k); }
}
// une envie commune vue par tout le monde quitte la liste
function nettoyerCommun(k) { setTimeout(() => { if (S.communs.has(k) && S.membres.every((m) => vuDe(m.uid, k)?.statut === "vu")) deleteDoc(doc(db, "films_communs", k)).catch(() => { }); }, 400); }

// lien avec le Marque-page (livres du même titre)
async function chargerLivres() {
  const c = lsGet("ns-livres");
  if (c && c.t > Date.now() - 7 * 864e5) { S.livres = c.l; return; }
  try { const s = await getDocs(collection(db, "books")); S.livres = s.docs.map((d) => ({ id: d.id, title: d.data().title || "", author: d.data().author || "" })); lsSet("ns-livres", { t: Date.now(), l: S.livres }); }
  catch { S.livres = []; }
}
function livreAssocie(t) {
  if (!S.livres || !t) return null;
  const a = normTitre(t.titre), b = normTitre(t.titreOriginal);
  return S.livres.find((l) => { const n = normTitre(l.title); return n.length > 2 && (n === a || n === b); }) || null;
}

// DÉCOUVRIR
async function vueDecouvrir(r) {
  nav("decouvrir");
  const D = S.dec;
  if (r.p.get("personne")) { D.personne = { id: +r.p.get("personne"), nom: r.p.get("nom") || "" }; D.type = "movie"; D.page = 1; history.replaceState(null, "", "#/decouvrir"); }
  if (!S.reglages.tmdb) { $app.innerHTML = `<div class="contenu"><h1>Découvrir</h1>${sansCle()}</div>`; return; }
  if (!S.genres.movie.length) { try { await chargerGenres(); } catch (e) { $app.innerHTML = `<div class="contenu"><h1>Découvrir</h1>${erreurTmdb(e)}</div>`; return; } }
  const an = new Date().getFullYear();
  const annees = [""].concat(Array.from({ length: an - 1929 }, (_, i) => String(an - i)));
  const opt = (l, v) => l.map(([val, txt]) => `<option value="${esc(val)}" ${String(v) === String(val) ? "selected" : ""}>${esc(txt)}</option>`).join("");
  $app.innerHTML = `<div class="contenu"><h1>Découvrir</h1>
    <div class="bascule"><button data-abos="1" class="${D.abos && !D.cinema ? "on" : ""}">Nos abonnements</button><button data-abos="0" class="${!D.abos && !D.cinema ? "on" : ""}">Partout</button><button data-abos="c" class="${D.cinema ? "on" : ""}">Au cinéma</button></div>
    ${D.abos && !D.cinema && !abosIds().length ? `<a class="erreur" href="#/reglages">Choisissez vos abonnements dans les réglages.</a>` : ""}
    ${D.cinema ? `<p class="discret">Films à l'affiche en France en ce moment (TMDB). Les horaires des séances ne sont pas fournis.</p>` : `<div class="bascule"><button data-type="movie" class="${D.type === "movie" ? "on" : ""}">Films</button><button data-type="tv" class="${D.type === "tv" ? "on" : ""}">Séries</button></div>`}
    <div class="puces">${S.genres[D.type].map((g) => `<button class="puce ${D.genres.includes(g.id) ? "on" : ""}" data-genre="${g.id}">${esc(g.name)}</button>`).join("")}</div>
    ${D.cinema ? `<label class="champ">Note TMDB<select id="note">${opt([["", "Toutes"], ["6", "6 et plus"], ["7", "7 et plus"], ["7.5", "7,5 et plus"], ["8", "8 et plus"]], D.noteMin)}</select></label>` : `<div class="deux">
      <label class="champ">À partir de<select id="de">${opt(annees.map((a) => [a, a || "Toutes"]), D.de)}</select></label>
      <label class="champ">Jusqu'à<select id="a">${opt(annees.map((a) => [a, a || "Aujourd'hui"]), D.a)}</select></label>
      <label class="champ">Note TMDB<select id="note">${opt([["", "Toutes"], ["6", "6 et plus"], ["7", "7 et plus"], ["7.5", "7,5 et plus"], ["8", "8 et plus"]], D.noteMin)}</select></label>
      <label class="champ">Trier par<select id="tri">${opt([["popularity.desc", "Popularité"], ["vote_average.desc", "Note"], [D.type === "movie" ? "primary_release_date.desc" : "first_air_date.desc", "Plus récents"]], D.tri)}</select></label>
    </div>
    <label class="champ">Titre<input type="search" id="dtitre" value="${esc(D.titre)}" placeholder="Ex. Dune" autocomplete="off"></label>
    ${D.type === "movie" ? `<label class="champ">Réalisateur ou acteur<input type="search" id="pers" value="${esc(D.personne?.nom || "")}" placeholder="Ex. Denis Villeneuve"></label><div id="persres" class="puces"></div>` : ""}`}
    <label class="champ">Déjà vus<select id="masq">${opt([["", "Tout montrer"], ["tous", "Masquer ce qu'on a vu"], ...(S.membres.length > 1 ? S.membres.map((m) => [m.uid, "Pas vu par " + m.nom]) : [])], D.masquer)}</select></label>
    <p class="discret" id="nb"></p><div class="grille" id="res"></div><button class="btn2" id="plus" hidden>Voir plus</button></div>`;
  const relancer = () => { D.page = 1; vueDecouvrir(route()); };
  $app.querySelectorAll("[data-abos]").forEach((b) => b.onclick = () => { D.cinema = b.dataset.abos === "c"; if (D.cinema) { D.type = "movie"; D.genres = D.genres.filter((g) => S.genres.movie.some((x) => x.id === g)); } else D.abos = b.dataset.abos === "1"; relancer(); });
  $app.querySelectorAll("[data-type]").forEach((b) => b.onclick = () => { D.type = b.dataset.type; D.genres = []; D.tri = "popularity.desc"; if (D.type === "tv") D.personne = null; relancer(); });
  $app.querySelectorAll("[data-genre]").forEach((b) => b.onclick = () => { const g = +b.dataset.genre; D.genres = D.genres.includes(g) ? D.genres.filter((x) => x !== g) : [...D.genres, g]; relancer(); });
  for (const [id, champ] of [["de", "de"], ["a", "a"], ["note", "noteMin"], ["tri", "tri"]]) { const el = document.getElementById(id); if (el) el.onchange = (e) => { D[champ] = e.target.value; relancer(); }; }
  document.getElementById("masq").onchange = (e) => { D.masquer = e.target.value; relancer(); };
  const dt = document.getElementById("dtitre");
  let tt; if (dt) dt.oninput = () => { clearTimeout(tt); tt = setTimeout(() => { D.titre = dt.value.trim(); D.page = 1; chargerDecouverte(false); }, 400); };
  const pers = document.getElementById("pers");
  if (pers) {
    let tm; pers.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => {
      const v = pers.value.trim(); const z = document.getElementById("persres");
      if (!v) { if (D.personne) { D.personne = null; relancer(); } z.innerHTML = ""; return; }
      try { const r2 = await tmdb("/search/person", { query: v }); z.innerHTML = r2.results.slice(0, 5).map((p) => `<button class="puce" data-pid="${p.id}" data-pnom="${esc(p.name)}">${esc(p.name)}</button>`).join(""); z.querySelectorAll("[data-pid]").forEach((b) => b.onclick = () => { D.personne = { id: +b.dataset.pid, nom: b.dataset.pnom }; relancer(); }); } catch { }
    }, 350); };
  }
  chargerDecouverte(false);
  document.getElementById("plus").onclick = () => { D.page++; chargerDecouverte(true); };
}
async function chargerDecouverte(ajout) {
  const D = S.dec; const z = document.getElementById("res"); const nb = document.getElementById("nb"); const plus = document.getElementById("plus");
  if (!ajout) z.innerHTML = squelettes(9);
  const p = { sort_by: D.tri, page: D.page, include_adult: "false", "vote_average.gte": D.noteMin, with_genres: D.genres.join("|"), watch_region: "FR" };
  if (D.tri === "vote_average.desc" || D.noteMin) p["vote_count.gte"] = D.type === "movie" ? 200 : 80;
  const champDate = D.type === "movie" ? "primary_release_date" : "first_air_date";
  if (D.de) p[champDate + ".gte"] = D.de + "-01-01";
  p[champDate + ".lte"] = D.a ? D.a + "-12-31" : aujourdhui();
  if (D.abos && !D.cinema && abosIds().length) { p.with_watch_providers = abosIds().join("|"); p.with_watch_monetization_types = "flatrate"; }
  if (D.type === "movie" && D.personne) p.with_people = D.personne.id;
  try {
    let r;
    if (D.cinema) {
      // à l'affiche en France : TMDB ne filtre pas, on applique les filtres ici
      r = await tmdb("/movie/now_playing", { region: "FR", page: D.page });
      r.results = r.results.filter((x) => (!D.genres.length || (x.genre_ids || []).some((g) => D.genres.includes(g))) && (!D.noteMin || (x.vote_average || 0) >= +D.noteMin));
    } else if (D.titre) {
      // recherche par titre : TMDB ne filtre pas, on applique les filtres ici
      r = await tmdb(`/search/${D.type}`, { query: D.titre, page: D.page, include_adult: "false" });
      const an = (x) => +((x.release_date || x.first_air_date || "").slice(0, 4)) || 0;
      r.results = r.results.filter((x) => (!D.genres.length || (x.genre_ids || []).some((g) => D.genres.includes(g)))
        && (!D.de || an(x) >= +D.de) && (!D.a || (an(x) && an(x) <= +D.a)) && (!D.noteMin || (x.vote_average || 0) >= +D.noteMin));
      if (D.abos && abosIds().length) { const ok = await Promise.all(r.results.map(async (x) => { try { return surAbos(await dispo(cleDe(D.type, x.id))).length > 0; } catch { return false; } })); r.results = r.results.filter((_, i) => ok[i]); }
    } else r = await tmdb(`/discover/${D.type}`, p);
    if (!z.isConnected) return;
    let res = r.results.map((x) => versTitre(x, D.type));
    res.forEach((t) => { if (!S.titres.has(t.key)) S.titres.set(t.key, t); });
    if (D.masquer === "tous") res = res.filter((t) => !vuParQuelquun(t.key)); else if (D.masquer) res = res.filter((t) => !estVuPar(D.masquer, t.key));
    const txtMasq = D.masquer === "tous" ? " (déjà vus masqués)" : D.masquer ? ` (pas vus par ${nomDe(D.masquer)})` : "";
    nb.textContent = D.cinema ? `À l'affiche${txtMasq}` : D.titre ? `Recherche « ${D.titre} »${D.abos && abosIds().length ? " sur vos abonnements" : ""}${txtMasq}` : `${r.total_results.toLocaleString("fr-FR")} résultat${r.total_results > 1 ? "s" : ""}${D.personne ? " avec " + D.personne.nom : ""}${txtMasq}`;
    const html = res.map((t) => affiche(S.titres.get(t.key) || t)).join("");
    if (ajout) z.insertAdjacentHTML("beforeend", html); else z.innerHTML = html || `<p class="discret">Rien avec ces filtres.</p>`;
    plus.hidden = r.page >= r.total_pages;
  } catch (e) { z.innerHTML = erreurTmdb(e); }
}

// ENVIES
function vueEnvies() {
  nav("envies");
  const E = S.env;
  const source = E.onglet === "commun" ? S.communs : S.envies;
  const cles = [...source.keys()].sort((a, b) => ((source.get(b).ajouteLe?.seconds || 0) - (source.get(a).ajouteLe?.seconds || 0)));
  $app.innerHTML = `<div class="contenu"><h1>Envies</h1>
    <div class="bascule"><button data-o="commun" class="${E.onglet === "commun" ? "on" : ""}">À voir ensemble (${S.communs.size})</button><button data-o="moi" class="${E.onglet === "moi" ? "on" : ""}">Mes envies (${S.envies.size})</button></div>
    <div class="puces"><button class="puce ${E.dispo ? "on" : ""}" data-d="1">Disponibles sur nos abonnements</button><button class="puce ${E.dispo ? "" : "on"}" data-d="0">Tout</button></div>
    ${sansCle()}<div id="liste" style="display:flex;flex-direction:column;gap:8px">${cles.length ? "" : `<p class="discret">Rien ici pour l'instant. Ajoutez des titres depuis leur fiche (boutons « À voir ensemble » ou « Mes envies »).</p>`}</div>
    ${S.communs.size ? `<a class="btn" href="#/soir" style="display:flex;align-items:center;justify-content:center">Tirer au sort pour ce soir</a>` : ""}</div>`;
  $app.querySelectorAll("[data-o]").forEach((b) => b.onclick = () => { E.onglet = b.dataset.o; vueEnvies(); });
  $app.querySelectorAll("[data-d]").forEach((b) => b.onclick = () => { E.dispo = b.dataset.d === "1"; vueEnvies(); });
  const z = document.getElementById("liste");
  const ligne = (k, droite) => { const t = S.titres.get(k) || { titre: "?", type: deCle(k).type }; const e = source.get(k); const qui = vuPar(k).map((x) => x.m.nom); return `<a class="ligne" href="#/t/${esc(k)}"><div class="t"><b>${esc(t.titre)}</b><span>${E.onglet === "commun" && e.proposePar ? "Proposé par " + esc(nomDe(e.proposePar)) + " · " : ""}${typeTxt(t.type)}${t.annee ? " " + esc(t.annee) : ""}${qui.length ? " · déjà vu par " + esc(qui.join(", ")) : ""}</span></div><span class="d" data-k="${esc(k)}" style="${droite === null ? "" : ""}">${droite ?? "…"}</span></a>`; };
  if (!S.reglages.tmdb) { z.innerHTML = cles.map((k) => ligne(k, "")).join("") || z.innerHTML; return; }
  if (!E.dispo) z.innerHTML = cles.map((k) => ligne(k, null)).join("") || z.innerHTML;
  (async () => {
    const res = await Promise.all(cles.map(async (k) => { try { const fr = await dispo(k); return { k, fr }; } catch { return { k, fr: null }; } }));
    if (!z.isConnected) return;
    if (E.dispo) {
      const ok = res.filter((x) => x.fr && surAbos(x.fr).length);
      z.innerHTML = ok.map((x) => ligne(x.k, esc(texteDispo(x.fr)))).join("") || (cles.length ? `<p class="discret">Aucune envie disponible sur vos abonnements en ce moment. Voir « Tout ».</p>` : z.innerHTML);
    } else res.forEach((x) => { const s = z.querySelector(`[data-k="${CSS.escape(x.k)}"]`); if (s) { s.textContent = x.fr ? texteDispo(x.fr) : "?"; if (!x.fr || !surAbos(x.fr).length) s.style.color = "var(--doux)"; } });
  })();
}

// CE SOIR
function vueSoir() {
  nav("soir");
  const O = S.soir;
  const deux = S.membres.length > 1;
  $app.innerHTML = `<div class="contenu">${retour()}<h1>Ce soir, on regarde…</h1>
    <p class="discret">Tirage parmi vos envies (communes et personnelles) disponibles sur vos abonnements, pas encore vues.</p>
    <div class="puces"><button class="puce ${O.type === "movie" ? "on" : ""}" data-t="movie">Film</button><button class="puce ${O.type === "tv" ? "on" : ""}" data-t="tv">Série</button><button class="puce ${O.type === "" ? "on" : ""}" data-t="">Peu importe</button>
    <button class="puce ${O.court ? "on" : ""}" id="court">Moins de 2 h</button>${deux ? `<button class="puce ${O.qui === "deux" ? "on" : ""}" id="qui">${O.qui === "deux" ? "Pas vu de nous deux" : "Pas vu par moi"}</button>` : ""}</div>
    ${sansCle()}<div id="tir"></div><div id="soir-reco" style="display:flex;flex-direction:column;gap:14px;margin-top:8px"></div></div>`;
  $app.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { O.type = b.dataset.t; O.tirage = null; vueSoir(); });
  document.getElementById("court").onclick = () => { O.court = !O.court; O.tirage = null; vueSoir(); };
  const q = document.getElementById("qui"); if (q) q.onclick = () => { O.qui = O.qui === "deux" ? "moi" : "deux"; O.tirage = null; vueSoir(); };
  tirer();
  if (S.reglages.tmdb) soirReco();
}
async function soirReco() {
  const z = document.getElementById("soir-reco"); if (!z) return;
  const O = S.soir; const qui = O.qui === "deux" ? S.membres : [S.moi];
  const g = (await suggestions()).map((x) => ({ ...x, items: x.items.filter((t) => (!O.type || t.type === O.type) && !qui.some((m) => estVuPar(m.uid, t.key))).slice(0, 4) })).filter((x) => x.items.length).slice(0, 3);
  if (!z.isConnected) return;
  if (!g.length) { z.innerHTML = Object.values(S.vus).some((m) => [...m.values()].some((v) => (v.note || 0) >= 8)) ? "" : `<p class="discret">Notez 8 ou plus les titres que vous avez adorés : l'appli vous proposera ici des titres du même genre, disponibles sur vos abonnements.</p>`; return; }
  g.forEach((x) => x.items.forEach((t) => { if (!S.titres.has(t.key)) S.titres.set(t.key, t); }));
  z.innerHTML = g.map((x) => `<section style="display:flex;flex-direction:column;gap:8px"><h2>Puisque vous avez aimé <a href="#/t/${esc(x.src)}">${esc(x.srcTitre || S.titres.get(x.src)?.titre || "?")}</a>, vous pourriez aimer…</h2><div class="rang">${x.items.map((t) => affiche(t, { badge: t.badge, logo: t.logo })).join("")}</div></section>`).join("");
}
async function tirer() {
  const O = S.soir; const z = document.getElementById("tir"); if (!z || !S.reglages.tmdb) return;
  z.innerHTML = `<div class="carte" style="align-items:center;gap:12px;padding:20px"><div class="sq" style="width:160px;height:240px;border-radius:8px"></div><div class="sq" style="width:60%;height:18px;border-radius:4px"></div></div>`;
  const qui = O.qui === "deux" ? S.membres : [S.moi];
  let cles = [...new Set([...S.communs.keys(), ...S.envies.keys()])]
    .filter((k) => !O.type || deCle(k).type === O.type)
    .filter((k) => !qui.some((m) => estVuPar(m.uid, k)));
  if (O.court) cles = cles.filter((k) => { const t = S.titres.get(k); return deCle(k).type === "tv" || !t?.duree || t.duree <= 120; });
  const ok = [];
  await Promise.all(cles.map(async (k) => { try { const a = surAbos(await dispo(k)); if (a.length) ok.push({ k, p: a[0].provider_name }); } catch { } }));
  if (!z.isConnected) return;
  if (!ok.length) { z.innerHTML = `<div class="info">Aucune envie ne correspond ce soir${cles.length ? " sur vos abonnements" : ""}. Ajoutez des envies, ou allez faire un tour dans <a href="#/decouvrir">Découvrir</a>.</div>`; return; }
  if (!O.tirage || !ok.some((x) => x.k === O.tirage.k)) O.tirage = ok[Math.floor(Math.random() * ok.length)];
  const x = O.tirage; const t = S.titres.get(x.k) || { key: x.k, titre: "?" }; const e = S.communs.get(x.k);
  const img = IMG(t.poster);
  z.innerHTML = `<div class="carte" style="align-items:center;border:1px solid var(--or);gap:12px;padding:20px">
    <div style="width:160px;height:240px;border-radius:8px;background:#2a2320 center/cover no-repeat;${img ? `background-image:url('${esc(img)}')` : ""}"></div>
    <b style="font-size:19px;text-align:center">${esc(t.titre)}</b>
    <span class="discret" style="text-align:center">${typeTxt(t.type)}${t.annee ? " · " + esc(t.annee) : ""}${t.duree && t.type === "movie" ? ` · ${Math.floor(t.duree / 60)} h ${String(t.duree % 60).padStart(2, "0")}` : ""} · ${esc(x.p)}${e?.proposePar ? " · proposé par " + esc(nomDe(e.proposePar)) : ""}</span></div>
    <div class="btns" style="margin-top:12px"><a class="btn" id="vapour" href="#/t/${esc(x.k)}" style="display:flex;align-items:center;justify-content:center">Va pour celui-là</a><button class="btn2" id="relance" ${ok.length < 2 ? "disabled" : ""}>Relancer</button></div>
    <p class="discret" style="margin-top:8px">${ok.length} titre${ok.length > 1 ? "s" : ""} possible${ok.length > 1 ? "s" : ""}.</p>`;
  document.getElementById("vapour").onclick = () => lsSet("ns-ce-soir", { k: x.k, qui: qui.map((m) => m.uid), le: Date.now() });
  document.getElementById("relance").onclick = () => { const reste = ok.filter((y) => y.k !== x.k); O.tirage = reste[Math.floor(Math.random() * reste.length)]; tirer(); };
}

// IMPORT
function vueImport() {
  nav("");
  const I = S.imp;
  if (!I) {
    $app.innerHTML = `<div class="contenu">${retour()}<h1>Importer un historique</h1>${sansCle()}
      <div class="carte"><b>1. Netflix</b><p class="discret">Sur netflix.com, dans un navigateur : Compte › Profil › Activité de visionnage › « Tout télécharger » (fichier NetflixViewingHistory.csv, un par profil). Le fichier ViewingActivity.csv de la demande de données personnelles marche aussi, avec tous les profils.</p>
      <label class="btn" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Choisir le fichier Netflix<input type="file" id="fnet" accept=".csv,text/csv" hidden></label></div>
      <div class="carte"><b>2. Prime Video, Disney+ ou autre</b><p class="discret">Prime Video n'a pas d'export : envoyez vos captures d'écran de l'historique à Claude, qui prépare un fichier à importer ici. Même chose pour la réponse de Disney+ à une demande RGPD. Format accepté : JSON ou CSV avec les colonnes titre, type (film/série), annee, date, saison.</p>
      <label class="btn2" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Choisir un fichier JSON ou CSV<input type="file" id="fgen" accept=".json,.csv,application/json,text/csv" hidden></label></div>
      <p class="discret">Ajout à l'unité : cherchez le titre dans « Déjà vu ? », ouvrez sa fiche et cochez « Vu ».</p></div>`;
    const lire = (inp, netflix) => inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      try {
        const txt = await f.text();
        const groupes = netflix ? analyserNetflix(lireCSV(txt), f.name.replace(/\.csv$/i, "").replace(/NetflixViewingHistory/i, "Netflix")) : analyserGenerique(txt, f.name);
        if (!groupes.length) return toast("Aucun titre lu dans ce fichier.");
        const profils = [...new Set(groupes.flatMap((g) => g.profils))];
        const memo = (await getDoc(doc(db, "films_config", "profils"))).data() || {};
        const assoc = {};
        for (const p of profils) {
          const k = (netflix ? "netflix:" : "fichier:") + p;
          assoc[p] = memo[k] || S.membres.filter((m) => normTitre(m.nom) === normTitre(p)).map((m) => m.uid);
          if (!assoc[p].length && profils.length === 1) assoc[p] = [S.user.uid];
        }
        S.imp = { etape: "profils", netflix, fichier: f.name, groupes, profils, assoc };
        vueImport();
      } catch (e) { console.error(e); toast("Fichier illisible : " + e.message); }
    };
    lire(document.getElementById("fnet"), true); lire(document.getElementById("fgen"), false);
    return;
  }
  if (I.etape === "profils") {
    $app.innerHTML = `<div class="contenu"><button class="lien-retour" id="annule">${svg(ico.retour, 18)}Annuler</button><h1>Associer les profils</h1>
      <p class="discret">${I.groupes.length} titres lus dans « ${esc(I.fichier)} ». Indiquez qui regarde sur chaque profil : un profil commun peut être associé à vous deux.</p>
      ${I.profils.map((p, i) => `<div class="carte"><span class="discret">Profil « ${esc(p)} » · ${I.groupes.filter((g) => g.profils.includes(p)).length} titres</span><div class="puces">${S.membres.map((m) => `<button class="puce ${I.assoc[p].includes(m.uid) ? "on" : ""}" data-p="${i}" data-u="${esc(m.uid)}">${esc(m.nom)}</button>`).join("")}</div></div>`).join("")}
      <button class="btn" id="go" ${S.reglages.tmdb ? "" : "disabled"}>Rechercher les titres sur TMDB</button></div>`;
    document.getElementById("annule").onclick = () => { S.imp = null; vueImport(); };
    $app.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => { const p = I.profils[+b.dataset.p]; const u = b.dataset.u; I.assoc[p] = I.assoc[p].includes(u) ? I.assoc[p].filter((x) => x !== u) : [...I.assoc[p], u]; vueImport(); });
    document.getElementById("go").onclick = async () => {
      const memo = {}; for (const p of I.profils) memo[(I.netflix ? "netflix:" : "fichier:") + p] = I.assoc[p];
      setDoc(doc(db, "films_config", "profils"), memo, { merge: true }).catch(() => { });
      I.groupes = I.groupes.filter((g) => g.profils.some((p) => I.assoc[p].length));
      I.etape = "recherche"; I.fait = 0; vueImport(); rechercherImport();
    };
    return;
  }
  if (I.etape === "recherche") {
    $app.innerHTML = `<div class="contenu"><h1>Recherche des titres</h1><p class="discret" id="pr">${I.fait} / ${I.groupes.length}</p><div class="progres"><i id="bar" style="width:${Math.round(100 * I.fait / Math.max(1, I.groupes.length))}%"></i></div><p class="discret">Gardez cette page ouverte. Comptez environ une minute pour 200 titres.</p><button class="btn2" id="stop">Arrêter et vérifier ce qui est trouvé</button></div>`;
    document.getElementById("stop").onclick = () => { I.stop = true; };
    return;
  }
  if (I.etape === "verif") {
    const sur = I.groupes.filter((g) => g.choix && g.sur).length, doute = I.groupes.filter((g) => g.choix && !g.sur).length, rien = I.groupes.filter((g) => !g.choix).length;
    const opts = (g) => (g.candidats || []).map((c, i) => `<option value="${i}" ${g.choix === c ? "selected" : ""}>${esc(c.titre)}${c.annee ? " (" + esc(c.annee) + ")" : ""} · ${typeTxt(c.type)}</option>`).join("") + `<option value="-1" ${!g.choix ? "selected" : ""}>Ignorer</option>`;
    const aVoir = I.groupes.map((g, i) => ({ g, i })).filter((x) => !x.g.sur);
    $app.innerHTML = `<div class="contenu"><button class="lien-retour" id="annule">${svg(ico.retour, 18)}Annuler</button><h1>Vérifier et valider</h1>
      <div class="chiffres"><div><b>${sur}</b><span>reconnus</span></div><div><b>${doute}</b><span>à vérifier</span></div><div><b>${rien}</b><span>non trouvés</span></div></div>
      ${aVoir.length ? `<h2>À vérifier</h2><p class="discret">Choisissez le bon titre ou « Ignorer ».</p><table class="import">${aVoir.map(({ g, i }) => `<tr><td style="width:45%">${esc(g.titre)}${g.saison ? ` <span class="discret">(saison ${g.saison})</span>` : ""}</td><td><select data-i="${i}">${opts(g)}</select></td></tr>`).join("")}</table>` : ""}
      <details><summary class="discret" style="cursor:pointer">Voir les ${sur} titres reconnus</summary><table class="import">${I.groupes.filter((g) => g.sur).map((g) => `<tr><td>${esc(g.titre)}</td><td>${esc(g.choix.titre)} (${esc(g.choix.annee || "?")}) · ${typeTxt(g.choix.type)}</td></tr>`).join("")}</table></details>
      <p class="discret">Les films sont marqués « vus » à la date du dernier visionnage, les séries « en cours » avec la dernière saison lue. Ce qui existe déjà (notes, statut « vue ») est conservé.</p>
      <button class="btn" id="ok">Importer ${sur + doute} titres</button></div>`;
    document.getElementById("annule").onclick = () => { S.imp = null; vueImport(); };
    $app.querySelectorAll("select[data-i]").forEach((s) => s.onchange = () => { const g = I.groupes[+s.dataset.i]; g.choix = +s.value >= 0 ? g.candidats[+s.value] : null; });
    document.getElementById("ok").onclick = (e) => { e.target.disabled = true; e.target.textContent = "Import en cours…"; ecrireImport(); };
    return;
  }
  if (I.etape === "fini") {
    $app.innerHTML = `<div class="contenu"><h1>Import terminé</h1><div class="info">${I.bilan}</div><a class="btn" href="#/" style="display:flex;align-items:center;justify-content:center" id="fin">Retour à l'accueil</a></div>`;
    document.getElementById("fin").onclick = () => { S.imp = null; };
  }
}
async function rechercherImport() {
  const I = S.imp;
  let i = 0;
  const un = async (g) => {
    try {
      const q = g.titre;
      const r = g.type ? await tmdb(`/search/${g.type}`, { query: q, ...(g.annee ? { [g.type === "movie" ? "year" : "first_air_date_year"]: g.annee } : {}) }) : await tmdb("/search/multi", { query: q });
      let c = (r.results || []).filter((x) => !x.media_type || x.media_type === "movie" || x.media_type === "tv").slice(0, 5).map((x) => versTitre(x, g.type));
      if (!c.length && g.type) { const r2 = await tmdb("/search/multi", { query: q }); c = r2.results.filter((x) => x.media_type === "movie" || x.media_type === "tv").slice(0, 5).map((x) => versTitre(x)); }
      g.candidats = c;
      const n = normTitre(q);
      const exact = c.find((x) => normTitre(x.titre) === n || normTitre(x.titreOriginal) === n);
      g.choix = exact || c[0] || null;
      g.sur = !!exact && (!g.annee || exact.annee === String(g.annee));
    } catch (e) { if (e.message === "cle") throw e; g.candidats = []; g.choix = null; g.sur = false; }
  };
  const travail = async () => { while (i < I.groupes.length && !I.stop) { const g = I.groupes[i++]; await un(g); I.fait++; const b = document.getElementById("bar"); if (b) { b.style.width = Math.round(100 * I.fait / I.groupes.length) + "%"; document.getElementById("pr").textContent = `${I.fait} / ${I.groupes.length}`; } } };
  try { await Promise.all([travail(), travail(), travail(), travail()]); }
  catch (e) { $app.innerHTML = `<div class="contenu">${erreurTmdb(e)}</div>`; return; }
  if (I.stop) I.groupes = I.groupes.filter((g) => g.candidats);
  I.etape = "verif"; if (route().v === "import") vueImport();
}
async function ecrireImport() {
  const I = S.imp;
  const ops = []; const titres = new Map(); const parVu = new Map();
  let nbVus = 0;
  for (const g of I.groupes) {
    if (!g.choix) continue;
    const t = g.choix; titres.set(t.key, t);
    const uids = [...new Set(g.profils.flatMap((p) => I.assoc[p] || []))];
    for (const uid of uids) {
      const ex = vuDe(uid, t.key) || {};
      let statut = t.type === "tv" ? (ex.statut === "vu" || ex.statut === "abandonne" ? ex.statut : "en_cours") : "vu";
      const data = { statut, source: ex.source || (I.netflix ? "netflix" : "fichier"), majLe: serverTimestamp() };
      const date = g.date && (!ex.vuLe || g.date > ex.vuLe) ? g.date : ex.vuLe || g.date || null;
      if (date) data.vuLe = date;
      if (t.type === "tv") { const s = Math.max(ex.derniereSaison || 0, g.saison || 0); if (s) data.derniereSaison = s; }
      const cv = uid + "|" + t.key; const avant = parVu.get(cv);
      if (avant) { if (data.vuLe && (!avant.vuLe || data.vuLe > avant.vuLe)) avant.vuLe = data.vuLe; if (data.derniereSaison > (avant.derniereSaison || 0)) avant.derniereSaison = data.derniereSaison; }
      else { parVu.set(cv, data); ops.push([doc(db, "films_users", uid, "vus", t.key), data]); nbVus++; }
    }
  }
  for (const t of titres.values()) { if (S.titres.get(t.key)?.genres) continue; const o = { ...t }; delete o.key; o.majLe = serverTimestamp(); ops.push([doc(db, "films_titres", t.key), o]); S.titres.set(t.key, { ...(S.titres.get(t.key) || {}), ...t }); }
  try {
    for (let j = 0; j < ops.length; j += 400) { const b = writeBatch(db); ops.slice(j, j + 400).forEach(([ref, data]) => b.set(ref, data, { merge: true })); await b.commit(); }
    I.bilan = `${titres.size} titres importés (${nbVus} visionnages enregistrés). Les réalisateurs et durées se complètent à l'ouverture de chaque fiche, ou depuis les réglages (« Compléter les fiches »).`;
  } catch (e) { I.bilan = "L'import s'est interrompu : " + esc(e.message) + ". Relancez-le : les titres déjà enregistrés ne seront pas dupliqués."; }
  I.etape = "fini"; vueImport();
}

// NOS VUS
function vueVus(r) {
  nav("vus");
  const V = S.vusP;
  if (r.p.get("anoter")) { V.sansNote = true; V.qui = S.user.uid; V.tri = "date"; history.replaceState(null, "", "#/vus"); }
  const qui = V.qui === "tous" ? S.membres : S.membres.filter((m) => m.uid === V.qui);
  const lignes = new Map();
  for (const m of qui) for (const [k, v] of (S.vus[m.uid] || new Map())) {
    if (!v.statut) continue;
    const a = lignes.get(k) || { k, date: "", notes: [], qui: [] };
    if ((v.vuLe || "") > a.date) a.date = v.vuLe || "";
    if (v.note) a.notes.push(v.note);
    a.qui.push(`${m.nom}${v.note ? " " + v.note : ""}`);
    lignes.set(k, a);
  }
  const nq = normTitre(V.q);
  let liste = [...lignes.values()].filter((x) => {
    const t = S.titres.get(x.k) || {};
    if (V.type && deCle(x.k).type !== V.type) return false;
    if (V.genre && !(t.genres || (t.genreIds || []).map(nomGenre)).includes(V.genre)) return false;
    if (V.sansNote && vuDe(S.user.uid, x.k)?.note) return false;
    if (V.sansNote && !vuDe(S.user.uid, x.k)) return false;
    if (nq && !normTitre(t.titre).includes(nq) && !normTitre(t.titreOriginal).includes(nq) && !(t.realisateurs || []).some((n) => normTitre(n).includes(nq))) return false;
    return true;
  });
  const moy = (x) => x.notes.length ? x.notes.reduce((a, b) => a + b, 0) / x.notes.length : 0;
  const tris = { date: (a, b) => b.date.localeCompare(a.date), note: (a, b) => moy(b) - moy(a) || b.date.localeCompare(a.date), titre: (a, b) => normTitre(S.titres.get(a.k)?.titre).localeCompare(normTitre(S.titres.get(b.k)?.titre)), annee: (a, b) => (S.titres.get(b.k)?.annee || "").localeCompare(S.titres.get(a.k)?.annee || "") };
  liste.sort(tris[V.tri] || tris.date);
  const genres = [...new Set([...lignes.keys()].flatMap((k) => { const t = S.titres.get(k); return t?.genres || (t?.genreIds || []).map(nomGenre).filter(Boolean); }))].sort();
  const opt = (l, v) => l.map(([val, txt]) => `<option value="${esc(val)}" ${String(v) === String(val) ? "selected" : ""}>${esc(txt)}</option>`).join("");
  const ligne = (x) => {
    const t = S.titres.get(x.k) || { titre: "?", type: deCle(x.k).type };
    const img = IMG(t.poster, "w92"); const mon = vuDe(S.user.uid, x.k);
    return `<div class="ligne" style="align-items:center;flex-wrap:wrap"><a href="#/t/${esc(x.k)}" style="display:flex;gap:10px;min-width:0;flex:1;color:var(--texte)"><div style="width:40px;height:60px;flex-shrink:0;border-radius:4px;background:#2a2320 center/cover no-repeat;${img ? `background-image:url('${esc(img)}')` : ""}"></div><div class="t"><b>${esc(t.titre)}</b><span>${typeTxt(t.type || deCle(x.k).type)}${t.annee ? " · " + esc(t.annee) : ""}${x.date ? " · vu le " + dateFr(x.date) : ""}</span><span>${esc(x.qui.join(" · "))}</span></div></a>
      ${V.sansNote && mon ? `<div class="notes" style="flex:1 0 100%;margin-top:4px">${Array.from({ length: 10 }, (_, i) => `<button data-n="${i + 1}" data-k="${esc(x.k)}" aria-label="${i + 1} sur 10">${i + 1}</button>`).join("")}</div>` : `<span class="d">${x.notes.length ? `<span style="font-family:'Bebas Neue';font-size:22px">${virg(moy(x))}</span>` : ""}</span>`}</div>`;
  };
  const grille = V.vue === "grille" && !V.sansNote;
  $app.innerHTML = `<div class="contenu"><div class="entete" style="margin-right:52px"><h1>Nos vus</h1><a href="#/stats" class="btn2" style="display:flex;align-items:center;min-height:40px;font-size:13px">Statistiques</a></div>
    <div class="puces">${S.membres.length > 1 ? `<button class="puce ${V.qui === "tous" ? "on" : ""}" data-q="tous">Nous deux</button>` : ""}${S.membres.map((m) => `<button class="puce ${V.qui === m.uid ? "on" : ""}" data-q="${esc(m.uid)}">${esc(m.nom)}</button>`).join("")}</div>
    <label class="champ">Chercher<input type="search" id="vq" value="${esc(V.q)}" placeholder="Titre ou réalisateur" autocomplete="off"></label>
    <div class="deux">
      <label class="champ">Type<select id="vt">${opt([["", "Films et séries"], ["movie", "Films"], ["tv", "Séries"]], V.type)}</select></label>
      <label class="champ">Genre<select id="vg">${opt([["", "Tous"], ...genres.map((g) => [g, g])], V.genre)}</select></label>
      <label class="champ">Trier par<select id="vtri">${opt([["date", "Vus récemment"], ["note", "Mieux notés"], ["titre", "Titre"], ["annee", "Année de sortie"]], V.tri)}</select></label>
      <label style="display:flex;gap:8px;align-items:flex-end;font-size:14px;padding-bottom:10px"><input type="checkbox" id="vsn" ${V.sansNote ? "checked" : ""} style="width:20px;height:20px">Sans ma note</label>
    </div>
    <div class="entete"><p class="discret">${liste.length.toLocaleString("fr-FR")} titre${liste.length > 1 ? "s" : ""}${V.sansNote ? " · touchez une note pour l'enregistrer" : ""}</p>${V.sansNote ? "" : `<div class="bascule" style="padding:3px"><button data-vue="liste" class="${grille ? "" : "on"}" aria-label="Afficher en liste" style="min-height:34px;padding:0 10px">${svg(ico.liste, 18)}</button><button data-vue="grille" class="${grille ? "on" : ""}" aria-label="Afficher en grille d'affiches" style="min-height:34px;padding:0 10px">${svg(ico.grille, 18)}</button></div>`}</div>
    <div id="liste" class="${grille ? "grille" : ""}" style="${grille ? "" : "display:flex;flex-direction:column;gap:8px"}">${liste.slice(0, V.n).map((x) => grille ? affiche(S.titres.get(x.k) || { key: x.k, titre: "?" }, { note: x.notes.length ? virg(moy(x)) : "" }) : ligne(x)).join("") || `<p class="discret">Rien avec ces filtres.</p>`}</div>
    ${liste.length > V.n ? `<button class="btn2" id="plus">Voir plus</button>` : ""}</div>`;
  const re = () => { V.n = 60; vueVus(route()); };
  $app.querySelectorAll("[data-vue]").forEach((b) => b.onclick = () => { V.vue = b.dataset.vue; lsSet("ns-vue-vus", V.vue); vueVus(route()); });
  $app.querySelectorAll("[data-q]").forEach((b) => b.onclick = () => { V.qui = b.dataset.q; re(); });
  document.getElementById("vt").onchange = (e) => { V.type = e.target.value; re(); };
  document.getElementById("vg").onchange = (e) => { V.genre = e.target.value; re(); };
  document.getElementById("vtri").onchange = (e) => { V.tri = e.target.value; re(); };
  document.getElementById("vsn").onchange = (e) => { V.sansNote = e.target.checked; re(); };
  const vq = document.getElementById("vq"); let tm; vq.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { V.q = vq.value; re(); setTimeout(() => { const n = document.getElementById("vq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 0); }, 350); };
  const plus = document.getElementById("plus"); if (plus) plus.onclick = () => { V.n += 60; vueVus(route()); };
  $app.querySelectorAll("[data-n]").forEach((b) => b.onclick = async () => {
    b.closest(".ligne").style.opacity = ".4";
    await setDoc(doc(db, "films_users", S.user.uid, "vus", b.dataset.k), { note: +b.dataset.n, majLe: serverTimestamp() }, { merge: true });
    toast(`Noté ${b.dataset.n}/10.`);
  });
}

// STATISTIQUES
function vueStats() {
  nav("vus");
  const St = S.stats;
  const qui = St.qui === "tous" ? S.membres : S.membres.filter((m) => m.uid === St.qui);
  const vus = new Map();
  for (const m of qui) for (const [k, v] of (S.vus[m.uid] || [])) { if (!v.statut) continue; if (St.an !== "tout" && !(v.vuLe || "").startsWith(St.an)) continue; vus.set(k, v); }
  const annees = [...new Set(S.membres.flatMap((m) => [...(S.vus[m.uid] || new Map()).values()].map((v) => (v.vuLe || "").slice(0, 4)).filter(Boolean)))].sort().reverse();
  const films = [...vus.keys()].filter((k) => deCle(k).type === "movie" && vus.get(k).statut === "vu");
  const series = [...vus.keys()].filter((k) => deCle(k).type === "tv");
  const minutes = films.reduce((s, k) => s + (S.titres.get(k)?.duree || 0), 0);
  const sansDuree = films.filter((k) => !S.titres.get(k)?.duree).length;
  const compte = (liste) => { const c = new Map(); liste.forEach((x) => c.set(x, (c.get(x) || 0) + 1)); return [...c.entries()].sort((a, b) => b[1] - a[1]); };
  const genres = compte([...vus.keys()].flatMap((k) => { const t = S.titres.get(k); return t?.genres || (t?.genreIds || []).map(nomGenre).filter(Boolean); })).slice(0, 6);
  const reals = compte(films.flatMap((k) => S.titres.get(k)?.realisateurs || [])).filter((x) => x[1] > 1).slice(0, 6);
  const notes = [...vus.values()].map((v) => v.note).filter(Boolean);
  const max = genres[0]?.[1] || 1;
  $app.innerHTML = `<div class="contenu"><a class="lien-retour" href="#/vus">${svg(ico.retour, 18)}Nos vus</a><h1>Statistiques</h1>
    <div class="puces">${S.membres.length > 1 ? `<button class="puce ${St.qui === "tous" ? "on" : ""}" data-q="tous">Nous deux</button>` : ""}${S.membres.map((m) => `<button class="puce ${St.qui === m.uid ? "on" : ""}" data-q="${esc(m.uid)}">${esc(m.nom)}</button>`).join("")}</div>
    <div class="puces"><button class="puce ${St.an === "tout" ? "on" : ""}" data-a="tout">Depuis toujours</button>${annees.map((a) => `<button class="puce ${St.an === a ? "on" : ""}" data-a="${a}">${a}</button>`).join("")}</div>
    <div class="chiffres"><div><b>${Math.round(minutes / 60).toLocaleString("fr-FR")}</b><span>heures de films</span></div><div><b>${films.length}</b><span>films</span></div><div><b>${series.length}</b><span>séries</span></div></div>
    ${sansDuree ? `<p class="discret" id="compl-etat">${S.completion.actif ? `Fiches en cours de complétion : ${S.completion.reste} restantes. Les heures et les réalisateurs se mettent à jour à la fin.` : `${sansDuree} film${sansDuree > 1 ? "s" : ""} sans durée connue : la complétion reprend à chaque ouverture de l'appli.`}</p>` : ""}
    <a href="#/vus" style="font-size:13px">Voir la liste de tout ce qu'on a vu</a>
    ${notes.length ? `<p class="discret">${notes.length} note${notes.length > 1 ? "s" : ""} données · moyenne ${virg(notes.reduce((a, b) => a + b, 0) / notes.length)}/10</p>` : ""}
    <h2>Genres préférés</h2>${genres.length ? genres.map(([g, n]) => `<div class="barre"><span>${esc(g)}</span><div><i style="width:${Math.round(100 * n / max)}%"></i></div><span style="width:auto;color:var(--doux)">${n}</span></div>`).join("") : `<p class="discret">Pas encore de données.</p>`}
    <h2>Réalisateurs les plus vus</h2>${reals.length ? reals.map(([r, n]) => `<div class="qui"><span>${esc(r)}</span><span>${n} films</span></div>`).join("") : `<p class="discret">Aucun réalisateur vu plus d'une fois${films.length ? " (ou fiches à compléter)" : ""}.</p>`}
  </div>`;
  $app.querySelectorAll("[data-q]").forEach((b) => b.onclick = () => { St.qui = b.dataset.q; vueStats(); });
  $app.querySelectorAll("[data-a]").forEach((b) => b.onclick = () => { St.an = b.dataset.a; vueStats(); });
}

// RÉGLAGES
async function vueReglages() {
  nav("");
  const admin = (S.user.email || "").toLowerCase() === ADMIN_EMAIL;
  const aCompleter = [...new Set(S.membres.flatMap((m) => [...(S.vus[m.uid] || new Map()).keys()]))].filter((k) => { const t = S.titres.get(k); return !t || !t.genres; });
  $app.innerHTML = `<div class="contenu">${retour()}<h1>Réglages</h1>
    <div class="carte"><b>Clé TMDB</b><p class="discret">Clé gratuite créée sur themoviedb.org (Paramètres › API). Collez la « clé d'API » ou le « jeton d'accès en lecture ». Elle n'est visible que des membres de Nos séances.</p>
      <input type="text" id="cle" value="${esc(S.reglages.tmdb || "")}" autocomplete="off" spellcheck="false" placeholder="Clé TMDB"><button class="btn" id="okcle">Enregistrer et tester</button><div id="rescle"></div></div>
    <div class="carte"><b>Nos abonnements</b><p class="discret">Pour savoir ce qui est inclus, en France.</p><div class="puces" id="abos">${S.reglages.tmdb ? '<span class="discret">Chargement…</span>' : '<span class="discret">Enregistrez d\'abord la clé TMDB.</span>'}</div></div>
    <div class="carte"><b>Membres</b>${S.membres.map((m) => `<div class="qui"><span>${esc(m.nom)}</span><span>${esc(m.email || "")}</span></div>`).join("")}${admin ? `<div id="ajout"></div>` : ""}</div>
    ${aCompleter.length && S.reglages.tmdb ? `<div class="carte"><b>Compléter les fiches</b><p class="discret">${aCompleter.length} titres vus sans genre, durée ni réalisateur (utile pour les statistiques et le filtre « moins de 2 h »).</p><button class="btn2" id="compl">Compléter maintenant</button><div class="progres" hidden id="pc"><i></i></div></div>` : ""}
    ${(() => { const n = {}; for (const m of S.membres) for (const v of (S.vus[m.uid] || new Map()).values()) if (v.source === "netflix" || v.source === "fichier") n[v.source] = (n[v.source] || 0) + 1; return Object.keys(n).length ? `<div class="carte"><b>Annuler un import</b><p class="discret">Efface les visionnages ajoutés par un import (pour vous deux), afin de réimporter des listes corrigées. Les titres que vous avez notés sont conservés.</p>${Object.entries(n).map(([src, c]) => `<button class="btn2" data-annule="${src}">Effacer ${c} visionnage${c > 1 ? "s" : ""} importé${c > 1 ? "s" : ""} ${src === "netflix" ? "de Netflix" : "depuis un fichier"}</button>`).join("")}</div>` : ""; })()}
    <div class="carte"><b>Récapitulatif du lundi</b><p class="discret">Chaque lundi matin, un e-mail avec vos envies disponibles sur vos abonnements et les nouvelles saisons de vos séries${S.moi.email ? ", envoyé à " + esc(S.moi.email) : ""}.</p><label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="recap" ${S.moi.recap === false ? "" : "checked"} style="width:20px;height:20px">Recevoir le récapitulatif</label></div>
    <div class="carte"><b>Synchronisation</b><p class="discret">L'appli garde une copie de vos données sur cet appareil et ne relit que ce qui a changé. Si un titre effacé sur un autre appareil apparaît encore ici, relancez une synchronisation complète.</p><button class="btn2" id="resync">Synchroniser tout maintenant</button></div>
    <div class="carte"><b>Sauvegarde</b><p class="discret">Tout ce qui est enregistré (vus, notes, envies), pour le garder ou l'ouvrir dans un tableur.</p><div class="btns"><button class="btn2" id="expcsv">Exporter en CSV</button><button class="btn2" id="expjson">Exporter en JSON</button></div></div>
    <div class="carte"><a href="#/import">Importer un historique</a><a href="${MP_URL}">Ouvrir le Marque-page</a><button class="btn2" id="dec">Se déconnecter</button></div>
    <div class="credits"><img src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg" alt="TMDB">Cette appli utilise l'API TMDB sans être approuvée ni certifiée par TMDB. Plateformes : JustWatch.</div></div>`;
  document.getElementById("dec").onclick = () => signOut(auth);
  document.getElementById("okcle").onclick = async () => {
    const v = document.getElementById("cle").value.trim(); const z = document.getElementById("rescle");
    const avant = S.reglages.tmdb; S.reglages.tmdb = v;
    try { await tmdb("/configuration"); await setDoc(doc(db, "films_config", "reglages"), { tmdb: v }, { merge: true }); z.innerHTML = `<p class="discret" style="color:var(--or)">Clé valide et enregistrée.</p>`; localStorage.removeItem("ns-genres"); chargerGenres().catch(() => { }); setTimeout(vueReglages, 800); }
    catch (e) { S.reglages.tmdb = avant; z.innerHTML = e.message === "cle" ? `<div class="erreur">TMDB refuse cette clé. Vérifiez qu'elle est complète.</div>` : `<div class="erreur">Test impossible (${esc(e.message)}).</div>`; }
  };
  if (S.reglages.tmdb) {
    try {
      const r = await tmdb("/watch/providers/movie", { watch_region: "FR" });
      const liste = r.results.sort((a, b) => (a.display_priorities?.FR ?? 99) - (b.display_priorities?.FR ?? 99)).slice(0, 40);
      let choisis = abosIds();
      if (!S.reglages.abonnements) { choisis = liste.filter((p) => /^(netflix|amazon prime video|disney plus)/i.test(p.provider_name)).map((p) => p.provider_id); }
      const z = document.getElementById("abos");
      const dessiner = () => { z.innerHTML = liste.map((p) => `<button class="puce ${choisis.includes(p.provider_id) ? "on" : ""}" data-pv="${p.provider_id}">${esc(p.provider_name)}</button>`).join("") + `<button class="btn" id="okabos" style="width:100%">Enregistrer les abonnements</button>`;
        z.querySelectorAll("[data-pv]").forEach((b) => b.onclick = () => { const id = +b.dataset.pv; choisis = choisis.includes(id) ? choisis.filter((x) => x !== id) : [...choisis, id]; dessiner(); });
        document.getElementById("okabos").onclick = async () => { const a = liste.filter((p) => choisis.includes(p.provider_id)).map((p) => ({ id: p.provider_id, nom: p.provider_name })); await setDoc(doc(db, "films_config", "reglages"), { abonnements: a }, { merge: true }); S.reglages.abonnements = a; toast("Abonnements enregistrés."); }; };
      dessiner();
      if (!S.reglages.abonnements) z.insertAdjacentHTML("afterbegin", `<p class="discret" style="width:100%">Proposition : Netflix, Prime Video et Disney+. Ajustez puis enregistrez.</p>`);
    } catch (e) { document.getElementById("abos").innerHTML = erreurTmdb(e); }
  }
  if (admin) {
    try {
      const us = await getDocs(collection(db, "users"));
      const ids = new Set(S.membres.map((m) => m.uid));
      const cand = us.docs.filter((d) => !ids.has(d.id) && ["admin", "famille"].includes(d.data().role));
      const z = document.getElementById("ajout");
      z.innerHTML = cand.length ? `<p class="discret">Ajouter un compte de la famille (Marque-page) :</p><div class="puces">${cand.map((d) => `<button class="puce" data-add="${esc(d.id)}">${esc(d.data().nom || d.data().email)}</button>`).join("")}</div>` : `<p class="discret">Pour ajouter quelqu'un, il lui faut d'abord un compte « famille » sur le Marque-page.</p>`;
      z.querySelectorAll("[data-add]").forEach((b) => b.onclick = async () => { const d = us.docs.find((x) => x.id === b.dataset.add).data(); await setDoc(doc(db, "films_membres", b.dataset.add), { nom: d.nom || d.email, email: (d.email || "").toLowerCase(), ajouteLe: serverTimestamp() }); toast(`${d.nom || d.email} a maintenant accès.`); location.reload(); });
    } catch { }
  }
  $app.querySelectorAll("[data-annule]").forEach((b) => b.onclick = async () => {
    const src = b.dataset.annule;
    const cibles = [];
    for (const m of S.membres) for (const [k, v] of (S.vus[m.uid] || new Map())) if (v.source === src && !v.note) cibles.push({ ref: doc(db, "films_users", m.uid, "vus", k), uid: m.uid, k });
    if (!cibles.length) return toast("Rien à effacer.");
    if (!confirm(`Effacer ${cibles.length} visionnages importés ${src === "netflix" ? "de Netflix" : "depuis un fichier"} ? Les titres notés sont gardés.`)) return;
    b.disabled = true; b.textContent = "Effacement…";
    try { for (let j = 0; j < cibles.length; j += 400) { const lot = writeBatch(db); cibles.slice(j, j + 400).forEach((r) => lot.delete(r.ref)); await lot.commit(); cibles.slice(j, j + 400).forEach((r) => S.vus[r.uid]?.delete(r.k)); } toast(`${cibles.length} visionnages effacés.`); }
    catch (e) { toast("Effacement interrompu : " + e.message); }
    setTimeout(vueReglages, 800);
  });
  const telecharger = (nom, contenu, type) => { const u = URL.createObjectURL(new Blob([contenu], { type })); const a = document.createElement("a"); a.href = u; a.download = nom; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
  const lignesExport = () => {
    const L = [];
    const base = (k) => { const t = S.titres.get(k) || {}; const { type, id } = deCle(k); return { titre: t.titre || "", titre_original: t.titreOriginal || "", type: typeTxt(type), annee: t.annee || "", genres: (t.genres || []).join(", "), realisateurs: (t.realisateurs || []).join(", "), tmdb: `${type}/${id}` }; };
    for (const m of S.membres) for (const [k, v] of (S.vus[m.uid] || new Map())) L.push({ liste: "vu", personne: m.nom, ...base(k), statut: STATUTS[v.statut] || "", vu_le: v.vuLe || "", derniere_saison: v.derniereSaison || "", note: v.note || "", source: v.source || "" });
    for (const k of S.envies.keys()) L.push({ liste: "mes envies", personne: S.moi.nom, ...base(k) });
    for (const [k, e] of S.communs) L.push({ liste: "à voir ensemble", personne: nomDe(e.proposePar), ...base(k) });
    return L;
  };
  const jour = aujourdhui();
  document.getElementById("expcsv").onclick = () => {
    const L = lignesExport(); const cols = ["liste", "personne", "titre", "titre_original", "type", "annee", "statut", "vu_le", "derniere_saison", "note", "genres", "realisateurs", "source", "tmdb"];
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    telecharger(`nos-seances-${jour}.csv`, "\uFEFF" + [cols.join(";"), ...L.map((l) => cols.map((c) => q(l[c])).join(";"))].join("\r\n"), "text/csv;charset=utf-8");
  };
  document.getElementById("expjson").onclick = () => telecharger(`nos-seances-${jour}.json`, JSON.stringify({ exporteLe: new Date().toISOString(), membres: S.membres.map((m) => ({ nom: m.nom })), lignes: lignesExport() }, null, 1), "application/json");
  const c = document.getElementById("compl");
  if (c) c.onclick = async () => {
    c.disabled = true; const pc = document.getElementById("pc"); pc.hidden = false; let n = 0, i = 0;
    const travail = async () => { while (i < aCompleter.length) { const k = aCompleter[i++]; const { type, id } = deCle(k); try { await details(type, id); } catch (e) { if (e.message === "cle") return; } n++; pc.firstChild.style.width = Math.round(100 * n / aCompleter.length) + "%"; } };
    await Promise.all([travail(), travail(), travail(), travail()]);
    toast(`${n} fiches complétées.`); setTimeout(vueReglages, 600);
  };
}
