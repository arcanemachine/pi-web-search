# pi-web-search Reference

Tools, search backends, settings, limits, and error codes for `@arcanemachine/pi-web-search`.

## Tools

All four tools return bounded Markdown in `content` and structured metadata in `details`, capped below Pi's 50 KB ceiling.

### `search_web`

Searches the effective backend list in order.

| Parameter      | Type                                   | Default  | Notes                                                       |
| -------------- | -------------------------------------- | -------- | ----------------------------------------------------------- |
| `query`        | `string`                               | Required | 1–500 characters after trimming (`searchMaxQueryChars`)     |
| `limit`        | `integer`                              | `5`      | Clamped to `searchMaxLimitResults` (default `10`)           |
| `region`       | `string`                               | —        | Region code such as `us-en` (1–64 chars)                    |
| `safeSearch`   | `"on" \| "off"`                        | `"on"`   | Maps to each backend's safe-search option                   |
| `timeRange`    | `"day" \| "week" \| "month" \| "year"` | —        | Maps to each backend's recency or publication-date filter   |
| `forceRefresh` | `boolean`                              | `false`  | Bypasses completed search cache entries, not the rate limit |

- Backends run in order; the next backend runs only after an operational error. `no_results` and local rate limiting never trigger fallback.
- If every backend fails, the last non-`backend_unavailable` error is returned (or the last error if all were `backend_unavailable`), and the other failures appear as warnings.

### `read_url_content`

Fetches a static HTTP(S) URL, normalizes it into a cached snapshot, and returns one character-bounded page.

| Parameter      | Type               | Default  | Notes                                                          |
| -------------- | ------------------ | -------- | -------------------------------------------------------------- |
| `url`          | `string`           | Required | Absolute HTTP(S) URL, max 2,048 chars, no embedded credentials |
| `mode`         | `"main" \| "full"` | `"main"` | `"main"` extracts primary content; `"full"` uses the body      |
| `selector`     | `string`           | —        | CSS root selector (HTML only, max 500 chars)                   |
| `offset`       | `integer`          | `0`      | 0-based Unicode character offset in normalized content         |
| `maxChars`     | `integer`          | `12000`  | Clamped to `readMaxLimitChars` (default `40000`)               |
| `forceRefresh` | `boolean`          | `false`  | Bypasses the document snapshot cache                           |

- Continuation is stateless: repeat `url`, `mode`, and `selector`, setting `offset` to the returned `nextOffset`.
- Offsets past the end clamp to the document end and return an empty page with a warning.
- HTML is parsed with `jsdom` (scripts are not executed), stripped of non-content elements (`script`, `style`, `nav`, `footer`, `aside`, `form`, etc.), and converted to Markdown with `node-html-markdown`.
- In `"main"` mode without `selector`, extraction checks `main`, `[role="main"]`, and `article`; preserves nested-`<section>` bodies; otherwise tries Mozilla Readability before falling back to `body`.
- Plain text, Markdown, XML, and JSON are normalized natively (JSON is pretty-printed).

### `find_text_in_url_content`

Searches the same normalized snapshot as `read_url_content` for literal text.

| Parameter       | Type               | Default  | Notes                                                                          |
| --------------- | ------------------ | -------- | ------------------------------------------------------------------------------ |
| `url`           | `string`           | Required | Absolute HTTP(S) URL, max 2,048 chars, no embedded credentials                 |
| `query`         | `string`           | Required | Literal text to match, max `findMaxQueryChars` (default `500`)                 |
| `mode`          | `"main" \| "full"` | `"main"` | Same extraction mode as `read_url_content`                                     |
| `selector`      | `string`           | —        | CSS root selector (HTML only, max 500 chars)                                   |
| `offset`        | `integer`          | `0`      | 0-based Unicode character offset; matches start at or after                    |
| `beforeLines`   | `integer`          | `0`      | Context lines before each match (clamped to `findMaxContextLines`)             |
| `afterLines`    | `integer`          | `0`      | Context lines after each match (clamped to `findMaxContextLines`)              |
| `maxMatches`    | `integer`          | `1000`   | Clamped to `findMaxLimitMatches` (default `1000`)                              |
| `maxQuoteChars` | `integer`          | `40000`  | Clamped to `findMaxLimitQuoteChars` (default `40000`); must be >= query length |
| `caseSensitive` | `boolean`          | `false`  | Case-insensitive matching uses JavaScript Unicode behavior                     |
| `forceRefresh`  | `boolean`          | `false`  | Bypasses the document snapshot cache                                           |

- Matching is literal and non-overlapping. Overlapping context windows are coalesced while `matchCount` keeps the occurrence count.
- Each match includes quote text, heading breadcrumb, line range, and half-open character offsets `[startOffset, endOffset)` compatible with `read_url_content`.
- When bounded, pass the returned `nextOffset` as `offset` with the same selection arguments to continue.

### `summarize_url_content`

Answers a question or summarizes one normalized static document using an isolated model request.

| Parameter      | Type               | Default  | Notes                                                          |
| -------------- | ------------------ | -------- | -------------------------------------------------------------- |
| `url`          | `string`           | Required | Absolute HTTP(S) URL, max 2,048 chars, no embedded credentials |
| `objective`    | `string`           | Overview | Summary goal or question (max 4,000 chars)                     |
| `mode`         | `"main" \| "full"` | `"main"` | Same extraction mode as `read_url_content`                     |
| `selector`     | `string`           | —        | CSS root selector (HTML only, max 500 chars)                   |
| `forceRefresh` | `boolean`          | `false`  | Bypasses the document snapshot cache                           |

- Enabled by default (`summarizationEnabled: true`). Setting `summarizationEnabled: false` removes `summarize_url_content` from Pi's active tools after `/reload` (direct calls return `backend_unavailable`).
- Uses `summarizerModel` when set, otherwise the active Pi model. A configured model that is missing or lacks auth fails rather than falling back.
- The nested model receives a heading index plus up to 12,000 initial characters and may inspect the rest of the snapshot only through private `read_document` (default 80 lines, max 200 lines) and `grep_document` tools.
- Internal limits: 120-second total timeout, max 6 model calls, max 8 document tool calls, max 3 correction retries, max 2,048 output tokens per call, max 12,000-character summary.
- Generated summaries are never cached (the underlying document snapshot still uses the document cache). References in summaries are best-effort.

## Search backends

### Automatic backend order

When `backends` is omitted:

| Available keys     | Effective order                  |
| ------------------ | -------------------------------- |
| None               | `["duckduckgo"]`                 |
| Exa only           | `["duckduckgo", "exa"]`          |
| Brave only         | `["duckduckgo", "brave"]`        |
| Both Exa and Brave | `["duckduckgo", "exa", "brave"]` |

An explicit `backends` array replaces automatic selection.

### DuckDuckGo (`duckduckgo`)

- Sends a form POST to `https://html.duckduckgo.com/html` (default region `us-en`, no pagination beyond the first page, 2 MiB response limit).
- If the HTML endpoint returns `blocked` or `parse_failed`, automatically retries once against `https://lite.duckduckgo.com/lite/` within the remaining `searchTimeoutMs` budget.
- Blocked responses (HTTP 202, HTTP 403, or challenge pages) default to `retryAfterMs: 60000` when no `Retry-After` header is sent.

### Exa (`exa`)

- Sends a JSON POST to `https://api.exa.ai/search` with `type: "lite"`, `numResults` capped at 100, and a 500-character highlight budget (2 MiB response limit).
- `region` maps to `userLocation` (2-letter country prefix), `safeSearch` maps to `moderation`, and `timeRange` maps to `startPublishedDate` (filters by publication date, so undated pages may be omitted).
- Key precedence: `exaApiKey` in settings > `exa` API-key entry in `~/.pi/agent/auth.json` > `EXA_API_KEY`.

### Brave (`brave`)

- Sends a GET request to `https://api.search.brave.com/res/v1/web/search` (`result_filter=web`, `count` capped at 20, 2 MiB response limit).
- Queries over 400 Unicode characters or 50 whitespace-delimited words fail locally with `invalid_request` (allowing a later configured backend to run).
- `region` in `xx-yy` form maps to `country` and `search_lang`; `safeSearch: "on"` maps to `moderate`; `timeRange` maps to `freshness` (`pd`, `pw`, `pm`, `py`).
- Key precedence: `braveApiKey` in settings > `brave` API-key entry in `~/.pi/agent/auth.json` > `BRAVE_SEARCH_API_KEY`.

### SearXNG (`searxng`)

- Sends a GET request to `<searxngUrl>/search?format=json&categories=general` (2 MiB response limit).
- Requires a running SearXNG instance with `json` enabled under `search.formats` (otherwise SearXNG returns HTTP 403).
- Readiness check for the default URL:

```bash
curl -fsS 'http://127.0.0.1:8080/search?q=pi&format=json' >/dev/null && echo "SearXNG JSON API ready"
```

- Inside a container, `127.0.0.1` refers to the container itself, not the host.

### Storing keys in `auth.json`

`~/.pi/agent/auth.json` supports `exa` and `brave` API-key entries:

```json
{
  "exa": {
    "type": "api_key",
    "key": "your-exa-api-key"
  },
  "brave": {
    "type": "api_key",
    "key": "!pass show brave-search"
  }
}
```

In `auth.json`, `key` may be a literal string, an environment variable template (`"${EXA_API_KEY}"`), or a `!command` whose stdout is the key. Keys in `settings.json` (`exaApiKey`, `braveApiKey`) are read literally.

## Configuration

Settings live under `"pi-web-search"` in `~/.pi/agent/settings.json` (global) and `<project>/.pi/settings.json` (project, only if Pi trusts it). Project properties override matching global properties. Unknown, negative, non-integer, or inconsistent settings throw a configuration error. Run `/reload` or restart Pi after changes.

### Backend and summarizer settings

| Setting                   | Default                   | Notes                                                                     |
| ------------------------- | ------------------------- | ------------------------------------------------------------------------- |
| `backends`                | Automatic (see above)     | Non-empty array of unique `"duckduckgo"`, `"searxng"`, `"brave"`, `"exa"` |
| `searxngUrl`              | `"http://127.0.0.1:8080"` | HTTP(S) base URL; fallback env `SEARXNG_URL`                              |
| `braveApiKey`             | —                         | Overrides `auth.json` `brave` and `BRAVE_SEARCH_API_KEY`                  |
| `exaApiKey`               | —                         | Overrides `auth.json` `exa` and `EXA_API_KEY`                             |
| `summarizationEnabled`    | `true`                    | `false` disables `summarize_url_content` and removes it from active tools |
| `summarizerModel`         | Active Pi model           | `provider/model` string (max 500 chars)                                   |
| `summarizerThinkingLevel` | Provider default          | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, or `max`              |

`summarizerThinkingLevel` does not inherit the parent session's thinking level. It maps to `reasoningEffort` for `openai-codex-responses`, `openai-responses`, `azure-openai-responses`, and `openai-completions` (`off` maps to `none` on `openai-codex-responses`, and is left out on the others). Unsupported APIs, levels that the model's `thinkingLevelMap` sets to `null`, and models without reasoning (except with `off`) fail before calling the model.

### Search numeric settings

All numeric settings must be positive integers.

| Setting                    | Default   | Max          | Notes                                                     |
| -------------------------- | --------- | ------------ | --------------------------------------------------------- |
| `searchTimeoutMs`          | `10000`   | `120000`     | Total budget across DuckDuckGo retries and fallback chain |
| `searchCacheTtlSeconds`    | `120`     | `86400`      | Process-local search cache TTL                            |
| `searchRateLimitPerMinute` | `10`      | `600`        | Sustained logical outbound searches per minute            |
| `searchRateLimitBurst`     | `3`       | `100`        | Token bucket burst capacity                               |
| `searchMaxResults`         | `5`       | `25`         | Default `limit`; must be `<= searchMaxLimitResults`       |
| `searchMaxLimitResults`    | `10`      | `25`         | Hard cap for `limit`                                      |
| `searchMaxQueryChars`      | `500`     | `500`        | Max query characters after trimming                       |
| `searchMaxTitleChars`      | `300`     | `10000`      | Truncation cap per result title                           |
| `searchMaxUrlChars`        | `2048`    | `10000`      | Truncation cap per result URL                             |
| `searchMaxSnippetChars`    | `1000`    | `10000`      | Truncation cap per result snippet                         |
| `searchMaxOutputBytes`     | `24576`   | `50176`      | Output cap; must be `<= searchCacheMaxBytes`              |
| `searchCacheMaxEntries`    | `100`     | `10000`      | Max cached search responses                               |
| `searchCacheMaxBytes`      | `2097152` | `1073741824` | Max bytes in search cache (default 2 MiB)                 |

### Document, read, and find numeric settings

| Setting                      | Default    | Max          | Notes                                                             |
| ---------------------------- | ---------- | ------------ | ----------------------------------------------------------------- |
| `documentTimeoutMs`          | `15000`    | `120000`     | Total HTTP fetch + body read timeout                              |
| `documentCacheTtlSeconds`    | `300`      | `86400`      | Snapshot cache TTL; fallback env `CACHE_TTL_MINUTES` (minutes)    |
| `documentMaxDownloadBytes`   | `5242880`  | `104857600`  | Max downloaded bytes (default 5 MiB)                              |
| `documentMaxNormalizedBytes` | `2097152`  | `52428800`   | Max normalized snapshot bytes; must be `<= documentCacheMaxBytes` |
| `documentCacheMaxEntries`    | `50`       | `10000`      | Max cached snapshots                                              |
| `documentCacheMaxBytes`      | `10485760` | `1073741824` | Max bytes in document cache (default 10 MiB)                      |
| `readMaxChars`               | `12000`    | `40000`      | Default `read_url_content` page size; `<= readMaxLimitChars`      |
| `readMaxLimitChars`          | `40000`    | `40000`      | Hard cap for `read_url_content` `maxChars`                        |
| `findMaxQueryChars`          | `500`      | `10000`      | Max literal query chars                                           |
| `findMaxContextLines`        | `20`       | `1000`       | Hard cap for `beforeLines` and `afterLines`                       |
| `findMaxMatches`             | `1000`     | `1000`       | Default `maxMatches`; `<= findMaxLimitMatches`                    |
| `findMaxLimitMatches`        | `1000`     | `1000`       | Hard cap for `maxMatches`                                         |
| `findMaxQuoteChars`          | `40000`    | `40000`      | Default `maxQuoteChars`; `<= findMaxLimitQuoteChars`              |
| `findMaxLimitQuoteChars`     | `40000`    | `40000`      | Hard cap for `maxQuoteChars`                                      |

### Environment variable fallbacks

Used only when the corresponding setting (and `auth.json` entry, for API keys) is absent:

- `SEARXNG_URL` → `searxngUrl`
- `CACHE_TTL_MINUTES` → `documentCacheTtlSeconds` (must resolve to a positive integer number of seconds)
- `BRAVE_SEARCH_API_KEY` → `braveApiKey`
- `EXA_API_KEY` → `exaApiKey`

## Limits, caching, and error codes

- **Rate limiter:** Continuous token bucket per Pi process (default 10/min, burst 3). Cache hits and identical in-flight calls are exempt. Subagents run in separate processes with separate buckets.
- **Caching:** Process-local TTL/LRU caches for search results and normalized document snapshots. Operational errors are not cached.
- **Document fetch & normalization limits:** HTTP(S) only, no embedded credentials, max 5 redirects, 50,000-line internal safety cap on normalized snapshots, 48 KiB output budget for document tools.
- **Client-rendered shells:** Pages with common SPA root markers (`#__next`, `#app`, `#root`, `[data-reactroot]`, `[ng-version]`), scripts, and under 200 characters of body text emit a `client_rendered_shell` warning.
- **Statuses:** `ok`, `no_results`, `no_match`, `error`.
- **Error codes:** `invalid_request`, `backend_unavailable` (missing/rejected key or disabled/missing summarizer model), `rate_limited` (local bucket or HTTP 429; includes `retryAfterMs` when known), `timeout`, `blocked` (HTTP 202/401/403/451 or challenge page), `fetch_failed`, `backend_failed`, `parse_failed`, `generation_failed` (summarizer failed to produce a valid bounded answer).
