#!/usr/bin/env python3
"""Prueba en vivo del pipeline describir-luego-buscar contra la API real de Exa.

Replica lo que hace la extensión: pide a /contents un resumen de funcion de la URL
y luego busca alternativas con /search por ese resumen. Sirve para depurar la
relevancia sin abrir Chrome.

La API key se inyecta desde el vault de Phase, nunca se escribe en disco ni en el
codigo. Uso:

    phase run --app-id 075a8ab8-78d4-4f75-9fdd-a94ba7d1712e --env Development \\
        --path /global -- python3 scripts/exa_smoke.py https://github.com/owner/repo

Si ya hiciste `phase init` en el repo, basta:

    phase run --path /global -- python3 scripts/exa_smoke.py <url>
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

KEY = os.environ.get("EXA_API_KEY")
SUMMARY_PROMPT = (
    "Describe en una sola frase concisa que tipo de herramienta o proyecto es y que "
    "problema resuelve, para buscar herramientas similares. No incluyas el nombre propio."
)


def detect_category(url):
    host = re.sub(r"^https?://(www\.)?", "", url).split("/")[0]
    if host == "arxiv.org" or host.endswith(".arxiv.org"):
        return "research paper"
    if host == "github.com" or host.endswith(".github.com"):
        return "github"
    return None


def call(path, body):
    req = urllib.request.Request(
        "https://api.exa.ai" + path,
        data=json.dumps(body).encode(),
        headers={"x-api-key": KEY, "content-type": "application/json", "accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as r:  # nosec B310 (host fijo https)
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or "{}")


def short_repo(url):
    m = re.match(r"https?://(?:www\.)?github\.com/([^/]+)/([^/]+)", url or "")
    return (m.group(1) + "/" + m.group(2)) if m else url


def main():
    if not KEY:
        sys.exit("Falta EXA_API_KEY. Ejecuta el script con `phase run ... -- python3 ...`.")
    url = sys.argv[1] if len(sys.argv) > 1 else "https://github.com/joshcirre/instruckt"
    print("URL:", url)

    s1, d1 = call("/contents", {"urls": [url], "summary": {"query": SUMMARY_PROMPT}})
    summ = ""
    if s1 == 200 and d1.get("results"):
        summ = (d1["results"][0].get("summary") or "").strip()
    pre_cost = (d1.get("costDollars") or {}).get("total", 0)
    print(f"[contents HTTP {s1}, ${pre_cost}] tema =>", repr(summ) or "(vacio)")
    if not summ:
        sys.exit("No se pudo derivar el tema.")

    cat = detect_category(url)
    body = {"query": summ, "type": "auto", "numResults": 8, "contents": {"highlights": True}}
    if cat:
        body["category"] = cat
    s2, d2 = call("/search", body)
    search_cost = (d2.get("costDollars") or {}).get("total", 0)
    print(f"\n[search HTTP {s2}, category={cat}, ${search_cost}] resultados:")
    for x in d2.get("results", []):
        hl = (x.get("highlights") or [""])[0][:70].replace("\n", " ")
        print(f"  {short_repo(x.get('url', '')):<36} {hl}")
    print(f"\nCoste real total: ${round(pre_cost + search_cost, 4)}")


if __name__ == "__main__":
    main()
