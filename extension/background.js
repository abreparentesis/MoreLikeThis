// Service worker: unico punto que toca la red de Exa y que conoce la API key.
// La key se lee de chrome.storage.local y se inyecta en la cabecera x-api-key.
// El panel nunca ve la key; solo pide "llama a esta ruta con este body".

const EXA_ORIGIN = "https://api.exa.ai";

// Allowlist de rutas: el panel no puede forzar una URL arbitraria.
const ALLOWED_PATHS = [
  "/search",
  "/contents", // resumen de funcion de la URL de origen (describe-luego-busca)
  "/findSimilar",
  "/research/v0/tasks", // POST crear; GET /research/v0/tasks/{id} consultar
];

function pathAllowed(path) {
  return ALLOWED_PATHS.some((p) => path === p || path.startsWith(p + "/"));
}

async function getApiKey() {
  const { exaApiKey } = await chrome.storage.local.get("exaApiKey");
  return (exaApiKey || "").trim();
}

async function callExa({ method = "POST", path, body }) {
  if (!pathAllowed(path)) {
    return { ok: false, error: "BAD_PATH", message: `Ruta no permitida: ${path}` };
  }
  const apiKey = await getApiKey();
  if (!apiKey) {
    return { ok: false, error: "NO_API_KEY", message: "Falta la API key de Exa." };
  }

  const init = {
    method,
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "x-api-key": apiKey,
    },
  };
  if (method !== "GET" && body !== undefined) {
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(EXA_ORIGIN + path, init);
  } catch (e) {
    return { ok: false, error: "NETWORK", message: String(e && e.message ? e.message : e) };
  }

  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const apiMsg =
      (data && (data.error || data.message || (data.errors && data.errors[0]))) || res.statusText;
    return { ok: false, error: "HTTP_" + res.status, status: res.status, message: String(apiMsg) };
  }
  return { ok: true, status: res.status, data };
}

// Abrir el panel lateral al pulsar el icono de la barra de herramientas.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

// Puente de mensajes desde el panel / opciones.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "exa") {
    callExa(msg).then(sendResponse);
    return true; // respuesta asincrona
  }
  if (msg && msg.type === "hasApiKey") {
    getApiKey().then((k) => sendResponse({ ok: true, hasKey: Boolean(k) }));
    return true;
  }
  return false;
});
