# Exa API, snapshot del 2026-06-07

Leído en vivo de [exa.ai/docs](https://exa.ai/docs), el [OpenAPI spec oficial](https://github.com/exa-labs/openapi-spec) y [exa.ai/pricing](https://exa.ai/pricing). Los precios y los nombres de endpoint cambian, así que vuelve a verificar antes de fiarte de esto. Los docs migraron de `docs.exa.ai` a `exa.ai/docs` (redirección 307).

## Endpoints

| Endpoint | Entrada | Devuelve | Uso aquí |
|---|---|---|---|
| `POST /search` | un query de texto | resultados de búsqueda con `score` (a veces null) | **El motor principal.** Búsqueda por tema. |
| `POST /contents` | una o varias `urls` | `text` / `highlights` / `summary` por URL | Resumen de función de la URL de origen (paso "describir"). |
| `POST /findSimilar` | una `url` | webs similares con `score` 0-1 | Vecinos cercanos de la URL exacta. No se usa por defecto (devuelve la familia del proyecto). |
| `POST /answer` | un query | respuesta o resumen con citas | No se usa. |
| `POST /research/v0/tasks` | `instructions` | tarea asíncrona, informe o JSON estructurado | Modo Deep research (nivel 5). GET `/research/v0/tasks/{id}` para consultar. |

## Hallazgo clave: `findSimilar` no acepta `type` ni `category`

Verificado dos veces contra el requestBody del OpenAPI spec. `findSimilar` usa el schema `CommonRequest`; `type` y `category` solo existen en `/search`.

- `findSimilar` acepta: `url` (requerido), `excludeSourceDomain`, `numResults` (máx 100), `includeDomains`, `excludeDomains`, `startCrawlDate`/`endCrawlDate`, `startPublishedDate`/`endPublishedDate`, `includeText`, `excludeText`, `moderation`, `contents`.
- `excludeSourceDomain` SÍ es un campo real y vigente de `findSimilar` ("If true, excludes links from the same domain as the provided URL").
- Históricamente `findSimilar` tenía `category`; el spec actual lo ha quitado. Por eso no hay que fiarse de la memoria.

## Tipos de `/search`

Enum del OpenAPI spec: `neural`, `fast`, `auto`, `deep`, `deep-reasoning`, `instant`. (La página en prosa menciona `deep-lite`, pero no está en el enum del spec, tratar como no confirmado.)

- `fast`: baja latencia.
- `auto` (default): Exa elige el modo.
- `neural`: búsqueda semántica por embeddings.
- `deep`: investigación en profundidad con síntesis.
- `deep-reasoning`: añade razonamiento.
- `instant`: mínima latencia.

## Categorías de `/search`

Enum: `company`, `research paper`, `news`, `pdf`, `github`, `personal site`, `people`, `financial report`.

## Contents

- `text`: contenido en markdown (`verbosity`: compact/standard/full, `includeSections`/`excludeSections`).
- `highlights`: extractos relevantes al query (`query`, `maxCharacters`).
- `summary`: resumen IA, opcionalmente con `query` y `schema` JSON.
- `livecrawl`: deprecado a favor de `maxAgeHours`.

## Precios (leídos el 2026-06-07, vigentes desde el 3-mar-2026)

| Concepto | Precio | Por llamada |
|---|---|---|
| Search / neural / findSimilar (hasta 10 resultados, incluye text y highlights) | $7 / 1.000 | $0.007 |
| Resultados extra (>10) | $1 / 1.000 adicionales | ~$0.001 c/u |
| Deep | $12 / 1.000 | $0.012 |
| Deep-reasoning | $15 / 1.000 | $0.015 |
| Contents (por tipo: text / highlights / summary) | $1 / 1.000 páginas | $0.001 por página |
| Summaries IA | $1 / 1.000 | $0.001 |
| Research (agéntico) | modos fijos Low $0.025 / Med $0.10 / High $0.50 / X-high $2.00 por request, + ACU $0.0001, + búsquedas $0.007 c/u | variable |
| Free tier | 1.000 requests al mes | |

## Coste real por petición: `costDollars`

La respuesta trae un campo `costDollars`. Estructura completa del spec:

```
costDollars: {
  total,
  breakDown: [{ search, contents, breakdown: { neuralSearch, deepSearch, contentText, contentHighlight, contentSummary } }],
  perRequestPrices: { neuralSearch_1_25_results, neuralSearch_26_100_results, ... },
  perPagePrices: { contentText, contentHighlight, contentSummary }
}
```

Forma observada en vivo (más simple que el spec): `{"total": 0.007, "search": {"neural": 0.007}}` para `/search`, y `{"total": 0.001, "contents": {"summary": 0.001}}` para `/contents`. La extensión muestra `costDollars.total` como coste real y, cuando vienen, usa `perRequestPrices`/`perPagePrices` para autocalibrar el estimado.

## Campos útiles del result

`title`, `url`, `score` (0-1, suele venir null en `/search` por tema), `favicon` (la API ya lo da, no hace falta servicio externo), `publishedDate`, `author`, y con contents `highlights[]`, `text`, `summary`.
