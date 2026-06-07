"use strict";

// ---------- Estado ----------
const state = {
  level: 2, // 1 Rapida · 2 Contexto · 3 Completa · 4 Profunda · 5 Deep research
  numResults: 10,
  excludeSource: true, // ocultar la propia pagina/repo de los resultados
  category: "general", // autodetectada, con override manual; se envia a /search
  tab: null, // { url, title, favicon, domain }
  busy: false,
  lastSearchedUrl: null,
};

// Precios de referencia (leidos de exa.ai/pricing el 2026-06-07). Se autocalibran
// con perRequestPrices / perPagePrices si la respuesta los trae.
const PRICES = {
  base: 0.007, // search fast/auto, <=10 resultados
  deep: 0.012, // search type=deep
  deepReasoning: 0.015, // search type=deep-reasoning
  extra: 0.001, // por resultado por encima de 10
  summary: 0.001, // por resumen IA
};

// El nivel mapea a tipos reales de /search (la idea original "simple -> deep research").
// El nivel 5 cambia al endpoint /research (agentico, asincrono).
const LEVELS = {
  1: { type: "fast", contents: null, hint: "Busqueda rapida por tema (type=fast). Lo mas barato." },
  2: { type: "auto", contents: { highlights: true }, hint: "type=auto + snippet relevante (highlights)." },
  3: {
    type: "auto",
    contents: { highlights: true, text: { maxCharacters: 800, verbosity: "compact" } },
    hint: "type=auto + texto de la pagina + highlights.",
  },
  4: {
    type: "deep",
    contents: { highlights: true, summary: true },
    hint: "type=deep + resumen IA por resultado. Mas caro.",
  },
  5: { research: true, hint: "Endpoint /research (agentico, asincrono): ~30-60s y mas caro. Pide confirmacion." },
};

// ---------- Utilidades ----------
const $ = (sel) => document.querySelector(sel);

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtUsd(v) {
  return "$" + Number(v).toFixed(3);
}

function detectCategory(url) {
  const h = domainOf(url);
  if (h === "arxiv.org" || h.endsWith(".arxiv.org")) return "research paper";
  if (h === "github.com" || h.endsWith(".github.com")) return "github";
  return "general";
}

const CATEGORY_LABEL = {
  general: "General",
  "research paper": "Paper",
  github: "GitHub",
  company: "Empresa",
  news: "Noticias",
  "personal site": "Personal",
};

// Tile de respaldo cuando no hay favicon, para no llamar a servicios externos.
function monogram(letter) {
  const el = document.createElement("span");
  el.textContent = (letter || "?").slice(0, 1).toUpperCase();
  el.style.cssText =
    "display:grid;place-items:center;font-weight:700;font-size:11px;color:#fff;background:linear-gradient(135deg,#706bf5,#4338ca);border-radius:4px;width:100%;height:100%";
  return el;
}

function setFavicon(imgEl, src, domain) {
  if (src) {
    imgEl.src = src;
    imgEl.style.display = "";
    imgEl.onerror = () => {
      const m = monogram(domain);
      m.className = imgEl.className;
      m.style.width = imgEl.width ? imgEl.width + "px" : getComputedStyle(imgEl).width;
      m.style.height = getComputedStyle(imgEl).height;
      imgEl.replaceWith(m);
    };
  } else {
    const m = monogram(domain);
    m.className = imgEl.className;
    m.style.width = getComputedStyle(imgEl).width;
    m.style.height = getComputedStyle(imgEl).height;
    imgEl.replaceWith(m);
  }
}

// ---------- Mensajeria con el service worker ----------
function exa({ method = "POST", path, body }) {
  return chrome.runtime.sendMessage({ type: "exa", method, path, body });
}

// ---------- Coste ----------
function loadStoredPrices() {
  chrome.storage.local.get("exaPrices").then(({ exaPrices }) => {
    if (exaPrices && typeof exaPrices === "object") Object.assign(PRICES, exaPrices);
    updateEstimate();
  });
}

function calibratePrices(costDollars) {
  if (!costDollars) return;
  const per = costDollars.perRequestPrices || {};
  const page = costDollars.perPagePrices || {};
  let changed = false;
  if (typeof per.neuralSearch_1_25_results === "number") {
    PRICES.base = per.neuralSearch_1_25_results;
    changed = true;
  }
  if (typeof page.contentSummary === "number") {
    PRICES.summary = page.contentSummary;
    changed = true;
  }
  if (changed) chrome.storage.local.set({ exaPrices: { ...PRICES } });
}

function computeEstimate() {
  const n = state.numResults;
  if (state.level === 5) return { text: "variable" };
  const L = LEVELS[state.level];
  const base = L.type === "deep" ? PRICES.deep : L.type === "deep-reasoning" ? PRICES.deepReasoning : PRICES.base;
  let c = base + Math.max(0, n - 10) * PRICES.extra;
  if (L.contents && L.contents.summary) c += n * PRICES.summary;
  return { text: "~" + fmtUsd(c), value: c };
}

function updateEstimate() {
  const est = computeEstimate();
  $("#cost-est").textContent = est.text;
  $("#cost-real").classList.add("hidden");
}

// ---------- Controles ----------
function syncLevelUI() {
  document.querySelectorAll(".seg").forEach((b) => {
    const on = Number(b.dataset.level) === state.level;
    b.setAttribute("aria-checked", on ? "true" : "false");
  });
  $("#level-hint").textContent = LEVELS[state.level].hint;
  $(".run-label").textContent = state.level === 5 ? "Investigar (deep)" : "Buscar alternativas";
}

// Punto unico de verdad para la categoria: estado + desplegable + badge siempre en sync.
function setCategory(cat) {
  state.category = cat;
  const sel = $("#category");
  if (sel && sel.value !== cat) sel.value = cat;
  const badge = $("#source-category");
  if (badge) badge.textContent = CATEGORY_LABEL[cat] || "General";
}

function savePrefs() {
  chrome.storage.local.set({
    panelPrefs: {
      level: state.level,
      numResults: state.numResults,
      excludeSource: state.excludeSource,
    },
  });
}

async function restorePrefs() {
  const { panelPrefs } = await chrome.storage.local.get("panelPrefs");
  if (panelPrefs) {
    if (panelPrefs.level) state.level = panelPrefs.level;
    if (panelPrefs.numResults) state.numResults = panelPrefs.numResults;
    if (typeof panelPrefs.excludeSource === "boolean") state.excludeSource = panelPrefs.excludeSource;
  }
  $("#num-results").value = state.numResults;
  $("#exclude-source").checked = state.excludeSource;
}

// ---------- Pestana activa ----------
async function loadActiveTab() {
  let tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs || !tabs[0]) tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs && tabs[0];
  if (!tab) return null;
  return {
    url: tab.url || "",
    title: tab.title || "",
    favicon: tab.favIconUrl || "",
    domain: domainOf(tab.url || ""),
  };
}

function isWebUrl(url) {
  return /^https?:\/\//i.test(url || "");
}

function renderSource() {
  const t = state.tab;
  $("#source-title").textContent = t.title || t.domain || "Pestana activa";
  $("#source-domain").textContent = t.domain;
  setFavicon($("#source-favicon"), t.favicon, t.domain);
  const badge = $("#source-category");
  badge.textContent = CATEGORY_LABEL[state.category] || "General";
}

// ---------- Render de resultados ----------
function showSkeletons(n = 4) {
  const wrap = $("#results");
  wrap.innerHTML = "";
  for (let i = 0; i < n; i++) {
    const sk = document.createElement("div");
    sk.className = "skeleton";
    sk.innerHTML =
      '<div class="sk-line w-70"></div><div class="sk-line w-40"></div><div class="sk-line w-90"></div><div class="sk-line sk-bar"></div>';
    wrap.appendChild(sk);
  }
}

function renderState({ kind, title, body, actionLabel, onAction, spinner }) {
  const wrap = $("#results");
  wrap.innerHTML = "";
  const el = document.createElement("div");
  el.className = "state" + (kind === "error" ? " state-error" : "");
  const glyph = spinner
    ? '<div class="spinner"></div>'
    : '<div class="state-glyph">' +
      (kind === "error"
        ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>'
        : '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>') +
      "</div>";
  el.innerHTML =
    glyph + "<h3>" + escapeHtml(title) + "</h3><p>" + escapeHtml(body || "") + "</p>";
  if (actionLabel) {
    const btn = document.createElement("button");
    btn.className = "btn btn-primary";
    btn.textContent = actionLabel;
    btn.addEventListener("click", onAction);
    el.appendChild(btn);
  }
  wrap.appendChild(el);
}

function pickSnippet(r) {
  if (r.summary) return r.summary;
  if (Array.isArray(r.highlights) && r.highlights.length) return r.highlights[0];
  if (r.reason) return r.reason; // resultados de /research
  if (r.text) return r.text.slice(0, 220).trim() + (r.text.length > 220 ? "…" : "");
  return "";
}

function renderResults(results, { showScore = true } = {}) {
  const wrap = $("#results");
  wrap.innerHTML = "";
  if (!results || !results.length) {
    renderState({
      kind: "empty",
      title: "Sin resultados",
      body: "Exa no devolvio similares para esta pagina. Prueba a desactivar el filtro de dominio o cambiar el nivel.",
    });
    return;
  }
  results.forEach((r, i) => {
    const domain = domainOf(r.url);
    const card = document.createElement("div");
    card.className = "result";
    card.style.animationDelay = Math.min(i * 35, 350) + "ms";

    const head = document.createElement("div");
    head.className = "result-head";
    const fav = document.createElement("img");
    fav.className = "result-favicon";
    fav.alt = "";
    head.appendChild(fav);

    const headText = document.createElement("div");
    headText.style.minWidth = "0";
    headText.style.flex = "1";
    const titleEl = document.createElement("a");
    titleEl.className = "result-title";
    titleEl.textContent = r.title || domain || r.url;
    titleEl.addEventListener("click", (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: r.url });
    });
    const domEl = document.createElement("div");
    domEl.className = "result-domain";
    domEl.textContent = domain;
    headText.append(titleEl, domEl);
    head.appendChild(headText);
    card.appendChild(head);

    const snippet = pickSnippet(r);
    if (snippet) {
      const p = document.createElement("p");
      p.className = "result-snippet";
      p.textContent = snippet;
      card.appendChild(p);
    }

    const foot = document.createElement("div");
    foot.className = "result-foot";
    const score = document.createElement("div");
    score.className = "score";
    if (showScore && typeof r.score === "number") {
      const pct = Math.round(r.score * 100);
      score.innerHTML =
        '<div class="score-bar"><div class="score-fill" style="width:' +
        pct +
        '%"></div></div><span class="score-val">' +
        pct +
        "%</span>";
    } else {
      // /search por tema suele devolver score null: dejamos el hueco limpio.
      score.innerHTML = "";
    }
    foot.appendChild(score);

    const actions = document.createElement("div");
    actions.className = "result-actions";
    const openBtn = document.createElement("button");
    openBtn.className = "act";
    openBtn.title = "Abrir en pestana nueva";
    openBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg>';
    openBtn.addEventListener("click", () => chrome.tabs.create({ url: r.url }));
    const copyBtn = document.createElement("button");
    copyBtn.className = "act";
    copyBtn.title = "Copiar enlace";
    copyBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(r.url);
        copyBtn.classList.add("copied");
        const old = copyBtn.title;
        copyBtn.title = "Copiado";
        setTimeout(() => {
          copyBtn.classList.remove("copied");
          copyBtn.title = old;
        }, 1200);
      } catch {}
    });
    actions.append(openBtn, copyBtn);
    foot.appendChild(actions);
    card.appendChild(foot);

    wrap.appendChild(card);
    setFavicon(fav, r.favicon, domain);
  });
}

function showRealCost(costDollars) {
  if (!costDollars || typeof costDollars.total !== "number") return;
  const el = $("#cost-real");
  el.textContent = fmtUsd(costDollars.total) + " real";
  el.classList.remove("hidden");
  calibratePrices(costDollars);
}

// ---------- Busqueda por tema (/search) ----------
// Deriva un query del titulo de la pestana para encontrar ALTERNATIVAS funcionales,
// no el mismo proyecto (que es lo que devolvia findSimilar sobre la URL exacta).
const SUMMARY_PROMPT =
  "Describe en una sola frase concisa que tipo de herramienta o proyecto es y que problema resuelve, " +
  "pensado para buscar herramientas similares. No incluyas el nombre propio del proyecto.";

// Intenta sacar una descripcion util del titulo de la pestana. Devuelve null si el
// titulo no aporta descripcion (p. ej. un repo de GitHub sin "About"): nunca usamos
// el nombre del proyecto como query, porque eso devuelve el propio proyecto.
function titleQuery() {
  let t = (state.tab.title || "").trim();
  const dom = state.tab.domain || "";
  if (dom.endsWith("github.com")) {
    t = t.replace(/^github\s*[-–·]\s*/i, ""); // "GitHub - ..."
    t = t.replace(/\s*[·\-–]\s*github\s*$/i, ""); // "... · GitHub"
    t = t.replace(/^[\w.-]+\/[\w.-]+\s*[:·–-]\s*/, "").trim(); // "owner/repo: ..."
    if (!t || /^[\w.-]+\/[\w.-]+$/.test(t)) return null; // sin descripcion -> usar contenido
  } else if (dom.includes("arxiv.org")) {
    t = t.replace(/^\[?\d{4}\.\d{4,5}\]?\s*/, "").trim();
  }
  // quita el nombre del repo si se hubiera colado en el texto
  const repo = ghRepo(state.tab.url);
  if (repo) {
    const name = repo.split("/")[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp("\\b" + name + "\\b", "ig"), "").trim();
  }
  return t.split(/\s+/).filter(Boolean).length >= 3 ? t : null;
}

// Resuelve el query a buscar. Si el titulo no basta, pide a Exa un resumen de
// funcion de la propia URL (lee el README/pagina). Devuelve { q, cost }.
async function resolveQuery() {
  const fromTitle = titleQuery();
  if (fromTitle) return { q: fromTitle, cost: 0 };

  renderState({
    kind: "empty",
    title: "Analizando la pagina…",
    body: "Resumiendo de que va para buscar alternativas reales.",
    spinner: true,
  });
  const resp = await exa({
    method: "POST",
    path: "/contents",
    body: { urls: [state.tab.url], summary: { query: SUMMARY_PROMPT } },
  });
  let q = "";
  let cost = 0;
  if (resp && resp.ok) {
    const r = (resp.data && resp.data.results && resp.data.results[0]) || {};
    q = (r.summary || "").trim();
    cost = (resp.data && resp.data.costDollars && resp.data.costDollars.total) || 0;
  }
  if (!q) q = (state.tab.title || state.tab.domain || "").trim();
  return { q, cost };
}

function buildContentsFor(level, query) {
  const L = LEVELS[level];
  if (!L || !L.contents) return undefined;
  const c = { ...L.contents };
  if (c.summary) c.summary = { query: "En que consiste y a quien sirve, en relacion a: " + query };
  return c;
}

function normUrl(u) {
  return (u || "").replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
}

function ghRepo(u) {
  try {
    const host = new URL(u).hostname.replace(/^www\./, "");
    if (host !== "github.com") return null;
    const seg = new URL(u).pathname.split("/").filter(Boolean);
    return seg.length >= 2 ? (seg[0] + "/" + seg[1]).toLowerCase() : null;
  } catch {
    return null;
  }
}

// Quita la propia pagina y (en GitHub) el mismo repo de los resultados.
function filterSource(results) {
  const src = normUrl(state.tab.url);
  const srcRepo = ghRepo(state.tab.url);
  return results.filter((r) => {
    if (normUrl(r.url) === src) return false;
    if (srcRepo && ghRepo(r.url) === srcRepo) return false;
    return true;
  });
}

function showQueryLine(q) {
  const el = $("#query-line");
  if (!el) return;
  el.textContent = "Tema: " + q;
  el.classList.remove("hidden");
}

async function runSearch() {
  const { q: query, cost: preCost } = await resolveQuery();
  const L = LEVELS[state.level];
  const body = { query, type: L.type, numResults: state.numResults };
  if (state.category && state.category !== "general") body.category = state.category;
  const contents = buildContentsFor(state.level, query);
  if (contents) body.contents = contents;

  showQueryLine(query);
  showSkeletons();
  const resp = await exa({ method: "POST", path: "/search", body });
  if (!handleErrors(resp)) return;

  const data = resp.data || {};
  let results = data.results || [];
  if (state.excludeSource) results = filterSource(results);
  state.lastSearchedUrl = state.tab.url;
  renderResults(results, { showScore: true });
  const searchCost = (data.costDollars && data.costDollars.total) || 0;
  showRealCost(Object.assign({}, data.costDollars, { total: preCost + searchCost }));
}

// ---------- /research (deep) ----------
function confirmResearch() {
  renderState({
    kind: "empty",
    title: "Modo deep research",
    body:
      "Esto usa el endpoint /research de Exa (agentico, asincrono): tarda ~30-60s y cuesta bastante mas que findSimilar. Consume de tu cuota de forma variable.",
    actionLabel: "Continuar igualmente",
    onAction: runResearch,
  });
  $("#cost-est").textContent = "variable";
}

async function runResearch() {
  if (state.busy) return; // evita doble lanzamiento del endpoint caro
  state.busy = true;
  setRunBusy(true);
  const n = state.numResults;
  const { q: query } = await resolveQuery();
  showQueryLine(query);
  const instructions =
    "Encuentra " +
    n +
    " alternativas o competidores reales a la pagina " +
    state.tab.url +
    ' (tema: "' +
    query +
    '"). Es decir, herramientas o proyectos DISTINTOS que resuelven el mismo problema, no el mismo proyecto ni sus forks. Para cada uno devuelve titulo, url y una frase explicando por que es una alternativa relevante.';
  const schema = {
    type: "object",
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            url: { type: "string" },
            reason: { type: "string" },
          },
          required: ["title", "url", "reason"],
        },
      },
    },
    required: ["results"],
  };

  renderState({ kind: "empty", title: "Investigando…", body: "Creando la tarea de research.", spinner: true });
  const created = await exa({
    method: "POST",
    path: "/research/v0/tasks",
    body: { model: "exa-research", instructions, output: { schema, inferSchema: false } },
  });
  if (!handleErrors(created)) return;
  const taskId = created.data && (created.data.id || created.data.taskId);
  if (!taskId) {
    renderState({ kind: "error", title: "No se pudo crear la tarea", body: "Exa no devolvio un id de tarea." });
    return;
  }
  pollResearch(taskId, 0);
}

async function pollResearch(taskId, attempt) {
  const MAX = 40; // ~100s
  if (attempt >= MAX) {
    renderState({
      kind: "error",
      title: "La investigacion tarda demasiado",
      body: "La tarea sigue en marcha en Exa. Puedes seguir esperando sin crear una nueva.",
      actionLabel: "Seguir esperando",
      onAction: () => {
        state.busy = true;
        setRunBusy(true);
        pollResearch(taskId, 0);
      },
    });
    state.busy = false;
    setRunBusy(false);
    return;
  }
  renderState({
    kind: "empty",
    title: "Investigando…",
    body: "Exa esta analizando y comparando fuentes (intento " + (attempt + 1) + ").",
    spinner: true,
  });
  const resp = await exa({ method: "GET", path: "/research/v0/tasks/" + encodeURIComponent(taskId) });
  if (!handleErrors(resp)) return;
  const task = resp.data || {};
  const status = task.status;
  if (status === "completed") {
    const payload = task.data || {};
    const list = Array.isArray(payload) ? payload : payload.results || [];
    renderResults(list, { showScore: false });
    showRealCost(task.costDollars);
    state.busy = false;
    setRunBusy(false);
    return;
  }
  if (status === "failed") {
    renderState({ kind: "error", title: "La investigacion fallo", body: "Exa no pudo completar la tarea." });
    state.busy = false;
    setRunBusy(false);
    return;
  }
  setTimeout(() => pollResearch(taskId, attempt + 1), 2500);
}

// ---------- Errores ----------
function handleErrors(resp) {
  if (resp && resp.ok) return true;
  state.busy = false;
  setRunBusy(false);
  const code = resp && resp.error;
  if (code === "NO_API_KEY") {
    showView("no-key");
    return false;
  }
  let title = "Algo fallo";
  let body = (resp && resp.message) || "Error desconocido.";
  if (code === "HTTP_401" || code === "HTTP_403") {
    title = "API key invalida";
    body = "Revisa tu clave de Exa en ajustes.";
    renderState({ kind: "error", title, body, actionLabel: "Abrir ajustes", onAction: openOptions });
    return false;
  }
  if (code === "HTTP_429") {
    title = "Limite alcanzado";
    body = "Has superado el limite de peticiones o tu cuota mensual. Espera o revisa tu plan.";
  } else if (code === "NETWORK") {
    title = "Sin conexion";
    body = "No se pudo contactar con api.exa.ai.";
  }
  renderState({ kind: "error", title, body, actionLabel: "Reintentar", onAction: () => runActiveSearch() });
  return false;
}

// ---------- Orquestacion ----------
function setRunBusy(busy) {
  const btn = $("#run");
  btn.disabled = busy;
  $(".run-label").textContent = busy
    ? state.level === 5
      ? "Investigando…"
      : "Buscando…"
    : state.level === 5
    ? "Investigar (deep)"
    : "Buscar alternativas";
}

async function runActiveSearch() {
  if (state.busy) return;
  if (!isWebUrl(state.tab && state.tab.url)) {
    renderState({
      kind: "empty",
      title: "Abre una pagina web",
      body: "Coloca el navegador en una URL http/https y vuelve a intentarlo.",
    });
    return;
  }
  // El modo deep research siempre pasa por la confirmacion de coste.
  if (state.level === 5) {
    confirmResearch();
    return;
  }
  state.busy = true;
  setRunBusy(true);
  try {
    await runSearch();
  } catch (e) {
    renderState({ kind: "error", title: "Error inesperado", body: String(e && e.message ? e.message : e) });
  } finally {
    state.busy = false;
    setRunBusy(false);
  }
}

function openOptions() {
  chrome.runtime.openOptionsPage();
}

function showView(which) {
  $("#view-no-key").classList.toggle("hidden", which !== "no-key");
  $("#view-main").classList.toggle("hidden", which !== "main");
}

// ---------- Eventos ----------
function wireEvents() {
  $("#open-options").addEventListener("click", openOptions);
  $("#goto-options").addEventListener("click", openOptions);

  document.querySelectorAll(".seg").forEach((b) => {
    b.addEventListener("click", () => {
      state.level = Number(b.dataset.level);
      syncLevelUI();
      updateEstimate();
      savePrefs();
    });
  });

  $("#num-results").addEventListener("input", (e) => {
    let n = parseInt(e.target.value, 10);
    if (isNaN(n)) n = 10;
    n = Math.max(1, Math.min(25, n));
    state.numResults = n;
    updateEstimate();
    savePrefs();
  });
  $("#num-results").addEventListener("blur", (e) => {
    e.target.value = state.numResults;
  });

  $("#category").addEventListener("change", (e) => {
    setCategory(e.target.value);
  });

  $("#exclude-source").addEventListener("change", (e) => {
    state.excludeSource = e.target.checked;
    savePrefs();
  });

  $("#run").addEventListener("click", () => runActiveSearch());

  // Refrescar la barra de origen al cambiar de pestana (sin relanzar la busqueda).
  chrome.tabs.onActivated.addListener(refreshTab);
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === "complete" || info.title || info.url) refreshTab();
  });
}

async function refreshTab() {
  const tab = await loadActiveTab();
  if (!tab) return;
  state.tab = tab;
  setCategory(detectCategory(tab.url));
  renderSource();
}

// ---------- Init ----------
async function init() {
  wireEvents();
  await restorePrefs();
  loadStoredPrices();

  let hasKey = false;
  try {
    const r = await chrome.runtime.sendMessage({ type: "hasApiKey" });
    hasKey = Boolean(r && r.hasKey);
  } catch {
    hasKey = false;
  }
  if (!hasKey) {
    showView("no-key");
    return;
  }
  showView("main");

  const tab = await loadActiveTab();
  if (!tab) {
    renderState({ kind: "empty", title: "Sin pestana activa", body: "Abre una pagina web para empezar." });
    return;
  }
  state.tab = tab;
  setCategory(detectCategory(tab.url));

  renderSource();
  syncLevelUI();
  updateEstimate();

  // Al abrir el panel, lanza findSimilar sobre la pestana activa (niveles 1-4).
  // El modo deep research (5) nunca se lanza solo: requiere confirmacion explicita.
  if (isWebUrl(tab.url)) {
    if (state.level === 5) {
      renderState({
        kind: "empty",
        title: "Listo para investigar",
        body: "Pulsa Investigar para lanzar el modo deep research sobre esta pagina.",
      });
    } else {
      runActiveSearch();
    }
  } else {
    renderState({
      kind: "empty",
      title: "Abre una pagina web",
      body: "Coloca el navegador en una URL http/https para buscar similares.",
    });
  }
}

init();
