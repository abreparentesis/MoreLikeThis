"use strict";

const keyInput = document.getElementById("api-key");
const statusEl = document.getElementById("status");

// Cargar la key guardada al abrir.
chrome.storage.local.get("exaApiKey").then(({ exaApiKey }) => {
  if (exaApiKey) keyInput.value = exaApiKey;
});

document.getElementById("toggle-vis").addEventListener("click", () => {
  const showing = keyInput.type === "text";
  keyInput.type = showing ? "password" : "text";
  document.getElementById("toggle-vis").textContent = showing ? "Ver" : "Ocultar";
});

function flash(msg) {
  statusEl.textContent = msg;
  statusEl.classList.add("show");
  setTimeout(() => statusEl.classList.remove("show"), 1800);
}

document.getElementById("save").addEventListener("click", async () => {
  const value = keyInput.value.trim();
  await chrome.storage.local.set({ exaApiKey: value });
  flash(value ? "Guardado" : "Key borrada");
});

keyInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("save").click();
});
