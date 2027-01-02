# pi-web-search

<p align="center">
  <img src="https://raw.githubusercontent.com/arcanemachine/pi-web-search/main/logo.jpg" alt="pi-web-search logo" width="250" />
</p>

A [Pi](https://pi.dev) extension that lets Pi search the web and read web pages. It works right after installing with DuckDuckGo search, page reading, text search on a page, and page summaries. No API key or separate server is needed.

> Like this extension? See [my other Pi extensions](https://github.com/arcanemachine/pi-projects).

## Features

- **Web search out of the box:** Search through DuckDuckGo with no API key.
- **Optional fallback services:** Add an Exa or Brave key for automatic fallback when DuckDuckGo fails, or connect your own SearXNG server.
- **Read web pages:** Fetch HTML, plain text, Markdown, XML, or JSON pages without flooding your context window.
- **Find text on a page:** Look up exact text inside a long page and read around the matches.
- **Summarize pages:** Ask a question about a web page using your current model or a separate one.

## Installation

```bash
pi install npm:@arcanemachine/pi-web-search
```

Run `/reload` in Pi (or restart it). Requires Pi 1.10.0+ and Node.js 22.19.0+.

## Quick start

No settings, API key, or server are needed. Ask Pi in plain words:

> Search the web for RFC 9110 and summarize its introduction.

Pi searches DuckDuckGo, fetches the page, and summarizes it with your current model.

## Usage

### Search the web

> Search the web for TypeScript 5.8 release notes and return three results.

Pi returns titles, links, and short snippets. Snippets are only leads, so Pi reads or summarizes a page before relying on it.

### Read or search a web page

> Read https://www.rfc-editor.org/rfc/rfc9110.html and show the opening section.

> Find "Representation Metadata" in https://www.rfc-editor.org/rfc/rfc9110.html.

Pi fetches the page as clean text and reads long pages one section at a time. For a phrase, it returns matching lines with their headings.

### Summarize a web page

> Summarize what https://www.rfc-editor.org/rfc/rfc9110.html says about content negotiation.

The page is read outside your conversation, and only the answer gets into it. A long page takes up to 6 model calls.

### Optional search services

Pi tries DuckDuckGo first. If you have a key for Exa or Brave, Pi falls back to that service when a search fails, but not when it simply finds nothing.

**The fallback turns on by itself** if Pi finds such a key in its settings, in `~/.pi/agent/auth.json` or in an environment variable. To use only DuckDuckGo anyway, set `backends` to `["duckduckgo"]`.

| Service                                | What it adds                                              |
| -------------------------------------- | --------------------------------------------------------- |
| [Exa](https://exa.ai)                  | Fallback after DuckDuckGo. Has free monthly credits.      |
| [Brave](https://brave.com/search/api/) | Fallback after DuckDuckGo and Exa. Paid.                  |
| [SearXNG](https://docs.searxng.org)    | Your own search server. Used only if it is in `backends`. |

## Configuration

Add a `pi-web-search` block to `~/.pi/agent/settings.json`, then run `/reload`:

```json
{
  "pi-web-search": {
    "exaApiKey": "your-exa-api-key"
  }
}
```

The settings most people change:

- `backends`: The search services to use, in this order, such as `["duckduckgo", "searxng"]`.
- `exaApiKey` and `braveApiKey`: API keys. The environment variables are `EXA_API_KEY` and `BRAVE_SEARCH_API_KEY`.
- `searxngUrl`: Base URL of your SearXNG server (default `http://127.0.0.1:8080`).
- `summarizationEnabled`: Set to `false` to disable page summaries after `/reload` (default `true`).
- `summarizerModel`: Separate `provider/model` for summaries (defaults to your current model).

See the [full reference](https://github.com/arcanemachine/pi-web-search/blob/main/docs/reference.md) for all tools, options, settings, limits, and error codes.

A project can have its own `.pi/settings.json`, which wins over yours if you trust the project. Don't put keys in there if you share the project.

## Privacy

- **Searching** sends your query and IP address to the search service that is asked.
- **Opening a page** sends your IP address to that website.
- **Your model provider** gets what Pi finds and reads, as with everything in your session. A summary sends the page to the model that writes it.

## Limitations

- **Costs:** Exa and Brave can use up credits or cost money. Each summary makes up to 6 extra model calls.
- **No JavaScript:** Pages that need a browser come back empty or incomplete, and not always with a warning. Use a browser tool such as Playwright for them.
- **Rate limits:** DuckDuckGo sometimes blocks automated searches for a while. Pi also limits itself to 3 searches in quick succession and 10 per minute, and then has to wait.
