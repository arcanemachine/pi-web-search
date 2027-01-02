# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 3.3.2 - 2027-01-01

- Ignore the settings of a project that you don't trust. Before, such a project could send your searches to its own server.
- Stop showing wrong match numbers, such as "matches 501-502 of 2", when `find_text_in_url_content` starts at an offset.
- Mention `auth.json` in the messages about a missing Brave or Exa key.

## 3.3.1 - 2026-12-28

### Changed

- Consolidate tool prompt guidelines, remove redundant tool snippets, and tighten tool/parameter descriptions and the nested summarizer prompt to reduce injected prompt size.

## 3.3.0 - 2026-12-21

### Added

- Read Brave and Exa API keys from `~/.pi/agent/auth.json` (`brave` and `exa` API-key credentials, including literal, environment-template, and `!command` values) when settings omit them, with settings still taking precedence and environment variables remaining the lowest-priority fallback.

## 3.2.1 - 2026-12-21

### Changed

- Cap Exa highlight excerpts with a 500-character highlight budget to reduce snippet noise and response size.
- Report which search fields were truncated in bounds metadata and visible output.

## 3.2.0 - 2026-12-21

### Added

- Add Exa Search backend using the `lite` search type with highlights, configured through `exaApiKey` or the lower-priority `EXA_API_KEY` environment variable.
- Automatically include Exa after DuckDuckGo when no explicit `backends` list is configured and an Exa key is available; when both Exa and Brave keys are present, the default order is `duckduckgo`, `exa`, `brave`.
- Map region, safe-search, and recency options to Exa equivalents, with `timeRange` applied as a best-effort publication-date filter.

## 3.1.0 - 2026-11-22

### Fixed

- Classify DuckDuckGo block pages that carry result-shell markup as `blocked` instead of a non-retryable `parse_failed`, and default every blocked error to `retryAfterMs: 60000` so the retry guidance is actionable.
- Attach diagnostics to `parse_failed` errors (HTTP status, content type, parsed result counts, response preview) and mark them retryable.

### Changed

- After a blocked or unparseable `html.duckduckgo.com` response, retry once against `lite.duckduckgo.com` before failing.
- `searchTimeoutMs` is now a total budget shared by the DuckDuckGo endpoint ladder and every later configured backend, keeping a 10-second default.

## 3.0.2 - 2026-11-22

### Fixed

- Declare `@sinclair/typebox` as a peer dependency with a `*` range so Pi no longer warns about host-provided extension packages and duplicate runtime modules.

## 3.0.1 - 2026-11-03

### Fixed

- Pass the parent session ID with summarizer model requests so providers that require one, such as OpenCode Go, no longer reject them.

## 3.0.0 - 2026-09-20

### Changed

- Replaced process-local read cursors with stateless Unicode character-offset continuation.
- Unified URL, mode, and selector handling across reading, literal finding, and summarization.
- Added full-mode literal finding and renamed find quote limits to `maxQuoteChars` and `findMaxQuoteChars`.
- Made overfetching friendly by returning document ends instead of treating them as errors.
- Removed cursor state, cursor-specific errors, and the old `grepMax*` configuration names.

## 2.1.0 - 2026-09-11

### Changed

- When no explicit backend order is configured, automatically add Brave after DuckDuckGo when a Brave API key is available; explicit backend lists remain authoritative and SearXNG remains opt-in.

## 2.0.1 - 2026-09-11

### Fixed

- Use Pi's wildcard optional peer metadata for the coding-agent runtime.

## 2.0.0 - 2026-09-06

### Changed

- Renamed `grep_url_content` to `find_text_in_url_content` so the web-page text search tool is distinct from Pi's local-file tools.

## 1.0.3 - 2026-09-06

### Changed

- Search response bodies are streamed and bounded before parsing, backend results honor requested limits, and failed fallback chains preserve the meaningful primary error with visible retry guidance and backend diagnostics.
- Search and literal-find query schemas now advertise their hard length limits.
- Document-tool failures now show the same retry guidance as search failures.

## 1.0.2 - 2026-09-03

### Changed

- Brave API keys can be configured with `braveApiKey`, with `BRAVE_SEARCH_API_KEY` retained as a lower-priority environment fallback.
- `grep_url_content` guidance now distinguishes web-page text searches from local-file searches.
- Tool call rows now show each tool's full registered name.
- Grep returns ordinary match sets without false truncation, uses numeric offsets for oversized results, and defaults to no surrounding context lines.
- Document output formatting allows complete ordinary multi-match results while retaining byte and pathological-result bounds.

## 1.0.1 - 2026-09-01

### Changed

- DuckDuckGo is now the only default backend; SearXNG and Brave run only when explicitly configured.
- README setup instructions now describe the default backend behavior and optional fallbacks clearly.

## 1.0.0 - 2026-09-01

### Added

- Native DuckDuckGo HTML search with region, safe-search, recency, result limits, and structured errors.
- Optional SearXNG and Brave search backends with ordered fallback.
- Bounded static page reading and literal search through `read_url_content` and `grep_url_content`.
- Optional bounded page summaries through `summarize_url_content`.

### Changed

- Search and document operations use bounded caches, rate limits, cancellation, provenance, and model-visible output limits.
- Search results are returned as structured title, URL, and snippet fields.
- Configuration errors list the supported search backends.

### Removed

- The external DuckDuckGo command and its Python/runtime setup.
