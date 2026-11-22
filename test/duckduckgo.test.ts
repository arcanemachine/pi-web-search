import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SearchRequest } from "../src/contracts.js";
import { DuckDuckGoBackend } from "../src/search/duckduckgo.js";

const request: SearchRequest = {
  query: '--exact "quoted"; echo nope — 世界\nnext',
  limit: 2,
  safeSearch: "on",
};

function htmlResponse(body: string, init: ResponseInit = {}): Response {
  return new Response(body, {
    ...init,
    headers: { "content-type": "text/html; charset=UTF-8", ...init.headers },
  });
}

const html = `<html><body><form class="header__form" action="/html/" method="post"><input name="q"></form><div id="links"><div class="links_main"><h2 class="result__title"><a href="https://example.com/docs">Docs</a></h2><div class="result__snippet">Reference</div></div></div></body></html>`;
const emptyHtml = `<html><body><form class="header__form" action="/html/" method="post"><input name="q" value="query"></form><div id="links"></div></body></html>`;

function backend(
  fetch: typeof globalThis.fetch,
  now = () => 100,
): DuckDuckGoBackend {
  return new DuckDuckGoBackend({ fetch, now });
}

describe("DuckDuckGo backend", () => {
  it("sends the native POST request and maps all form options", async () => {
    let endpoint: string | undefined;
    let method: string | undefined;
    let headers: Headers | undefined;
    let body: URLSearchParams | undefined;
    const outcome = await backend((async (input, init) => {
      endpoint = input.toString();
      method = init?.method;
      headers = new Headers(init?.headers);
      body = init?.body as URLSearchParams;
      return htmlResponse(html);
    }) as typeof fetch).search(
      {
        ...request,
        region: "  DE-de ",
        safeSearch: "off",
        timeRange: "month",
      },
      { timeoutMs: 1_000 },
    );

    assert.equal(outcome.status, "ok");
    assert.equal(endpoint, "https://html.duckduckgo.com/html");
    assert.equal(method, "POST");
    assert.equal(
      headers?.get("content-type"),
      "application/x-www-form-urlencoded",
    );
    assert.equal(headers?.get("dnt"), "1");
    assert.match(headers?.get("user-agent") ?? "", /^Mozilla\//);
    assert.equal(headers?.get("accept"), "text/html,application/xhtml+xml");
    assert.equal(body?.get("q"), request.query);
    assert.equal(body?.get("b"), "");
    assert.equal(body?.get("df"), "m");
    assert.equal(body?.get("kf"), "-1");
    assert.equal(body?.get("kh"), "1");
    assert.equal(body?.get("kl"), "DE-de");
    assert.equal(body?.get("kp"), "-2");
    assert.equal(body?.get("k1"), "-1");
    assert.equal(outcome.provenance?.backend, "duckduckgo");
    assert.equal(outcome.data?.results.length, 1);
  });

  it("defaults region and safe search and maps every freshness value", async () => {
    const bodies: URLSearchParams[] = [];
    const search = backend((async (_input, init) => {
      bodies.push(init?.body as URLSearchParams);
      return htmlResponse(emptyHtml);
    }) as typeof fetch);
    await search.search(
      { ...request, region: undefined, safeSearch: undefined },
      { timeoutMs: 1_000 },
    );
    for (const [timeRange, expected] of [
      ["day", "d"],
      ["week", "w"],
      ["month", "m"],
      ["year", "y"],
    ] as const) {
      await search.search({ ...request, timeRange }, { timeoutMs: 1_000 });
      assert.equal(bodies.at(-1)?.get("df"), expected);
    }
    assert.equal(bodies[0].get("kl"), "us-en");
    assert.equal(bodies[0].get("kp"), "1");
    assert.equal(bodies[0].get("df"), "");
  });

  for (const [status, code, retryable] of [
    [202, "blocked", true],
    [403, "blocked", true],
    [429, "rate_limited", true],
    [500, "backend_failed", true],
    [418, "backend_failed", false],
  ] as const) {
    it(`classifies HTTP ${status}`, async () => {
      const outcome = await backend(
        (async () =>
          new Response("ignored", {
            status,
            headers: status === 429 ? { "retry-after": "3" } : undefined,
          })) as typeof fetch,
      ).search(request, { timeoutMs: 1_000 });
      assert.equal(outcome.error?.code, code);
      assert.equal(outcome.error?.retryable, retryable);
      if (status === 429) assert.equal(outcome.error?.retryAfterMs, 3_000);
      if (status === 202 || status === 403)
        assert.equal(outcome.error?.retryAfterMs, 60_000);
    });
  }

  it("uses an HTTP-date Retry-After value", async () => {
    const date = new Date(10_000).toUTCString();
    const outcome = await backend(
      (async () =>
        new Response("", {
          status: 429,
          headers: { "retry-after": date },
        })) as typeof fetch,
      () => 0,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(outcome.error?.retryAfterMs, 10_000);
  });

  it("maps known network failures without exposing thrown details", async () => {
    for (const [code, message] of [
      ["ECONNREFUSED", "DuckDuckGo endpoint refused the connection"],
      ["ENOTFOUND", "DuckDuckGo hostname could not be resolved"],
      ["EAI_AGAIN", "DuckDuckGo hostname could not be resolved"],
      ["EHOSTUNREACH", "DuckDuckGo endpoint was unreachable"],
      ["ENETUNREACH", "DuckDuckGo endpoint was unreachable"],
      ["ECONNRESET", "DuckDuckGo connection was reset"],
    ] as const) {
      const outcome = await backend((async () => {
        throw new Error("secret", { cause: { code } });
      }) as typeof fetch).search(request, { timeoutMs: 1_000 });
      assert.equal(outcome.error?.message, message, code);
    }

    const marker = "SECRET_DDG_NETWORK_DETAIL";
    const unknown = await backend((async () => {
      throw new Error(marker, { cause: new Error(marker) });
    }) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(unknown.error?.message, "DuckDuckGo request failed");
    assert.doesNotMatch(JSON.stringify(unknown), new RegExp(marker));
  });

  it("accepts missing and XHTML content types for valid HTML", async () => {
    for (const headers of [
      undefined,
      { "content-type": "application/xhtml+xml; charset=UTF-8" },
    ]) {
      const outcome = await backend(
        (async () =>
          new Response(new TextEncoder().encode(html), {
            headers,
          })) as typeof fetch,
      ).search(request, {
        timeoutMs: 1_000,
      });
      assert.equal(outcome.status, "ok");
    }
  });

  it("handles no-results, invalid HTML, blocks, content types, and sizes", async () => {
    const empty = await backend((async () =>
      htmlResponse(emptyHtml)) as typeof fetch).search(request, {
      timeoutMs: 1_000,
    });
    assert.equal(empty.status, "no_results");

    const invalid = await backend((async () =>
      htmlResponse(
        "<html><body><h1>unrelated</h1></body></html>",
      )) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(invalid.error?.code, "parse_failed");
    assert.equal(invalid.error?.retryable, true);
    assert.match(
      invalid.error?.message ?? "",
      /lite\.duckduckgo\.com retry also failed/,
    );

    const blocked = await backend((async () =>
      htmlResponse(
        '<html><body><div id="anomaly-modal">verify you are human</div></body></html>',
      )) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(blocked.error?.code, "blocked");
    assert.equal(blocked.error?.retryable, true);
    assert.equal(blocked.error?.retryAfterMs, 60_000);

    const nonHtml = await backend(
      (async () =>
        new Response("{}", {
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(nonHtml.error?.code, "parse_failed");

    const declared = await backend((async () =>
      htmlResponse("ok", {
        headers: { "content-length": String(2 * 1024 * 1024 + 1) },
      })) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(declared.error?.code, "parse_failed");

    const actual = await backend((async () =>
      htmlResponse("x".repeat(2 * 1024 * 1024 + 1))) as typeof fetch).search(
      request,
      { timeoutMs: 1_000 },
    );
    assert.equal(actual.error?.code, "parse_failed");
  });

  it("times out while fetching and while reading the body", async () => {
    const fetchTimeout = await backend(
      (async (_input, init) =>
        await new Promise<Response>((_resolve, reject) => {
          const abort = () =>
            reject(init?.signal?.reason ?? new Error("aborted"));
          init?.signal?.addEventListener("abort", abort, { once: true });
        })) as typeof fetch,
    ).search(request, { timeoutMs: 10 });
    assert.equal(fetchTimeout.error?.code, "timeout");

    let signal: AbortSignal | undefined;
    const readTimeout = await backend((async (_input, init) => {
      signal = init?.signal ?? undefined;
      const response = {
        status: 200,
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: () =>
          new Promise<string>((_resolve, reject) => {
            const abort = () => reject(signal?.reason ?? new Error("aborted"));
            signal?.addEventListener("abort", abort, { once: true });
          }),
      } as Response;
      return response;
    }) as typeof fetch).search(request, { timeoutMs: 10 });
    assert.equal(readTimeout.error?.code, "timeout");
  });

  it("propagates parent cancellation", async () => {
    const controller = new AbortController();
    const execution = backend(
      (async (_input, init) =>
        await new Promise<Response>((_resolve, reject) => {
          const abort = () =>
            reject(init?.signal?.reason ?? new Error("aborted"));
          init?.signal?.addEventListener("abort", abort, { once: true });
        })) as typeof fetch,
    ).search(request, {
      timeoutMs: 1_000,
      signal: controller.signal,
    });
    controller.abort(new Error("cancelled by test"));
    await assert.rejects(execution, /cancelled by test/);
  });

  it("falls back to the lite endpoint after a block", async () => {
    const endpoints: string[] = [];
    const outcome = await backend((async (input) => {
      const url = input.toString();
      endpoints.push(url);
      if (url === "https://lite.duckduckgo.com/lite/") {
        return htmlResponse(
          `<html><body><form action="/lite/"><input name="q"></form><table><tr><td><a class="result-link" href="https://example.com/lite">Lite Result</a></td></tr><tr><td class="result-snippet">From lite</td></tr></table></body></html>`,
        );
      }
      return new Response("blocked", { status: 202 });
    }) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(outcome.status, "ok");
    assert.equal(outcome.data?.results[0]?.title, "Lite Result");
    assert.deepEqual(endpoints, [
      "https://html.duckduckgo.com/html",
      "https://lite.duckduckgo.com/lite/",
    ]);
    assert.ok(outcome.warnings?.some((w) => w.code === "backend_fallback"));
    assert.equal(outcome.provenance?.backend, "duckduckgo");
  });

  it("falls back to the lite endpoint after a parse failure", async () => {
    const outcome = await backend((async (input) => {
      if (input.toString() === "https://lite.duckduckgo.com/lite/") {
        return htmlResponse(
          '<html><body><form action="/lite/"><input name="q"></form></body></html>',
        );
      }
      return htmlResponse("<html><body><h1>unrelated</h1></body></html>");
    }) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(outcome.status, "no_results");
    assert.ok(outcome.warnings?.some((w) => w.code === "backend_fallback"));
  });

  it("returns one actionable blocked error when both endpoints are blocked", async () => {
    const outcome = await backend(
      (async () => new Response("blocked", { status: 202 })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(outcome.error?.code, "blocked");
    assert.equal(outcome.error?.retryable, true);
    assert.equal(outcome.error?.retryAfterMs, 60_000);
    assert.match(
      outcome.error?.message ?? "",
      /lite\.duckduckgo\.com retry also failed/,
    );
  });
});
