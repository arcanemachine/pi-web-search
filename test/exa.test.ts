import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SearchRequest } from "../src/contracts.js";
import { ExaBackend } from "../src/search/exa.js";

const request: SearchRequest = {
  query: "pi extension",
  limit: 5,
  region: "us-en",
  safeSearch: "on",
  timeRange: "month",
};

const fixedNow = Date.parse("2026-01-15T00:00:00.000Z");

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });
}

function backend(
  fetch: typeof globalThis.fetch,
  key = "fake-exa-key",
  now = () => fixedNow,
): ExaBackend {
  return new ExaBackend(key, { fetch, now });
}

describe("Exa Search backend", () => {
  it("maps results and sends the documented lite request", async () => {
    let requestedUrl: string | undefined;
    let method: string | undefined;
    let headers: Headers | undefined;
    let body: Record<string, unknown> | undefined;
    const exa = backend((async (input, init) => {
      requestedUrl = input.toString();
      method = init?.method;
      headers = new Headers(init?.headers);
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({
        results: [
          {
            title: "Docs",
            url: "https://example.com/docs",
            highlights: ["First highlight.", "Second highlight."],
          },
        ],
      });
    }) as typeof fetch);

    const outcome = await exa.search(request, { timeoutMs: 1_000 });

    assert.equal(outcome.status, "ok");
    assert.deepEqual(outcome.data?.results, [
      {
        title: "Docs",
        url: "https://example.com/docs",
        snippet: "First highlight. … Second highlight.",
        engine: "exa",
      },
    ]);
    assert.equal(requestedUrl, "https://api.exa.ai/search");
    assert.equal(method, "POST");
    assert.deepEqual(body, {
      query: "pi extension",
      type: "lite",
      numResults: 5,
      contents: { highlights: { maxCharacters: 500 } },
      moderation: true,
      userLocation: "US",
      startPublishedDate: "2025-12-16T00:00:00.000Z",
    });
    assert.equal(headers?.get("accept"), "application/json");
    assert.equal(headers?.get("content-type"), "application/json");
    assert.equal(headers?.get("x-api-key"), "fake-exa-key");
  });

  it("honors the requested result limit before returning the outcome", async () => {
    const exa = backend((async () =>
      jsonResponse({
        results: [
          {
            title: "First",
            url: "https://example.com/1",
            highlights: ["One"],
          },
          {
            title: "Second",
            url: "https://example.com/2",
            highlights: ["Two"],
          },
        ],
      })) as typeof fetch);

    const outcome = await exa.search(
      { ...request, limit: 1 },
      { timeoutMs: 1_000 },
    );

    assert.equal(outcome.data?.results.length, 1);
    assert.equal(outcome.data?.results[0]?.title, "First");
  });

  it("does not expose the API key in public outcome fields", async () => {
    const marker = "FAKE_EXA_SECRET_123";
    let outboundKey: string | null = null;
    const exa = backend(
      (async (_input, init) => {
        outboundKey = new Headers(init?.headers).get("x-api-key");
        return jsonResponse({
          results: [
            {
              title: "Docs",
              url: "https://example.com",
              highlights: ["Reference"],
            },
          ],
        });
      }) as typeof fetch,
      marker,
    );
    const outcome = await exa.search(request, { timeoutMs: 1_000 });
    assert.equal(outboundKey, marker);
    assert.doesNotMatch(JSON.stringify(outcome), new RegExp(marker));
  });

  it("reports a missing or blank key without making a request", async () => {
    let calls = 0;
    const fetch: typeof globalThis.fetch = (async () => {
      calls += 1;
      return jsonResponse({ results: [] });
    }) as typeof fetch;
    for (const key of [undefined, "", "   "]) {
      const outcome = await new ExaBackend(key, {
        fetch,
        now: () => fixedNow,
      }).search(request, { timeoutMs: 1_000 });
      assert.equal(outcome.error?.code, "backend_unavailable");
      assert.equal(outcome.error?.retryable, false);
      assert.match(outcome.summary, /EXA_API_KEY/);
    }
    assert.equal(calls, 0);
  });

  for (const [status, code, retryable, message] of [
    [401, "backend_unavailable", false, "Exa Search API rejected the API key"],
    [403, "blocked", false, "Exa Search API denied the request"],
    [404, "backend_failed", false, "Exa Search endpoint returned HTTP 404"],
    [
      400,
      "invalid_request",
      false,
      "Exa Search API rejected the request parameters",
    ],
    [
      422,
      "invalid_request",
      false,
      "Exa Search API rejected the request parameters",
    ],
    [500, "backend_failed", true, "Exa Search API returned HTTP 500"],
    [418, "backend_failed", false, "Exa Search API returned HTTP 418"],
  ] as const) {
    it(`maps HTTP ${status} safely`, async () => {
      const outcome = await backend(
        (async () => new Response("not returned", { status })) as typeof fetch,
      ).search(request, { timeoutMs: 1_000 });
      assert.equal(outcome.error?.code, code);
      assert.equal(outcome.error?.retryable, retryable);
      assert.equal(outcome.error?.message, message);
    });
  }

  it("parses Exa rate-limit reset before Retry-After", async () => {
    const outcome = await backend(
      (async () =>
        new Response("", {
          status: 429,
          headers: { "x-ratelimit-reset": "2, 999", "retry-after": "9" },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(outcome.error?.code, "rate_limited");
    assert.equal(outcome.error?.retryAfterMs, 2_000);
  });

  it("uses Retry-After seconds and date fallbacks", async () => {
    const seconds = await backend(
      (async () =>
        new Response("", {
          status: 429,
          headers: { "retry-after": "3" },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(seconds.error?.retryAfterMs, 3_000);

    const date = new Date(10_000).toUTCString();
    const dateOutcome = await backend(
      (async () =>
        new Response("", {
          status: 429,
          headers: { "retry-after": date },
        })) as typeof fetch,
      "fake",
      () => 0,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(dateOutcome.error?.retryAfterMs, 10_000);

    const invalid = await backend(
      (async () =>
        new Response("", {
          status: 429,
          headers: { "x-ratelimit-reset": "bad", "retry-after": "also-bad" },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(invalid.error?.retryAfterMs, undefined);
  });

  for (const [code, message] of [
    ["ECONNREFUSED", "Exa Search endpoint refused the connection"],
    ["ENOTFOUND", "Exa Search hostname could not be resolved"],
    ["EAI_AGAIN", "Exa Search hostname could not be resolved"],
    ["EHOSTUNREACH", "Exa Search endpoint was unreachable"],
    ["ENETUNREACH", "Exa Search endpoint was unreachable"],
    ["ECONNRESET", "Exa Search connection was reset"],
  ] as const) {
    it(`maps network cause ${code}`, async () => {
      const outcome = await backend((async () => {
        throw new Error("secret network detail", { cause: { code } });
      }) as typeof fetch).search(request, { timeoutMs: 1_000 });
      assert.equal(outcome.error?.code, "fetch_failed");
      assert.equal(outcome.error?.message, message);
    });
  }

  it("maps a direct network error code", async () => {
    const outcome = await backend((async () => {
      throw Object.assign(new Error("secret network detail"), {
        code: "ECONNREFUSED",
      });
    }) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(outcome.error?.code, "fetch_failed");
    assert.equal(
      outcome.error?.message,
      "Exa Search endpoint refused the connection",
    );
  });

  it("does not expose unknown network errors", async () => {
    const marker = "SECRET_EXA_NETWORK_DETAIL";
    const outcome = await backend((async () => {
      throw new Error(marker, { cause: new Error(marker) });
    }) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(outcome.error?.message, "Exa Search request failed");
    assert.doesNotMatch(JSON.stringify(outcome), new RegExp(marker));
  });

  it("rejects non-JSON, oversized, malformed, and unsafe payloads", async () => {
    const nonJson = await backend(
      (async () =>
        new Response("html", {
          headers: { "content-type": "text/html" },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(nonJson.error?.code, "parse_failed");

    const oversized = await backend(
      (async () =>
        new Response("{}", {
          headers: {
            "content-type": "application/json",
            "content-length": String(2 * 1024 * 1024 + 1),
          },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(oversized.error?.code, "parse_failed");

    const bodyOversized = await backend(
      (async () =>
        new Response("x".repeat(2 * 1024 * 1024 + 1), {
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(bodyOversized.error?.code, "parse_failed");
    assert.equal(
      bodyOversized.error?.message,
      "Exa Search response exceeded 2 MiB",
    );

    const malformedJson = await backend(
      (async () =>
        new Response("{", {
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000 });
    assert.equal(malformedJson.error?.code, "parse_failed");
    assert.equal(
      malformedJson.error?.message,
      "Exa Search returned malformed JSON",
    );

    const malformed = await backend((async () =>
      jsonResponse({ results: "wrong" })) as typeof fetch).search(request, {
      timeoutMs: 1_000,
    });
    assert.equal(malformed.error?.code, "parse_failed");

    const unsafe = await backend((async () =>
      jsonResponse({
        results: [{ title: "Bad", url: "javascript:alert(1)" }],
      })) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(unsafe.error?.code, "parse_failed");

    const badHighlights = await backend((async () =>
      jsonResponse({
        results: [
          {
            title: "Docs",
            url: "https://example.com",
            highlights: "not-an-array",
          },
        ],
      })) as typeof fetch).search(request, { timeoutMs: 1_000 });
    assert.equal(badHighlights.error?.code, "parse_failed");
  });

  it("accepts empty results as legitimate no-results", async () => {
    const outcome = await backend((async () =>
      jsonResponse({ results: [] })) as typeof fetch).search(request, {
      timeoutMs: 1_000,
    });
    assert.equal(outcome.status, "no_results");
  });

  it("maps request options and defensively clamps numResults", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const exa = backend((async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return jsonResponse({ results: [] });
    }) as typeof fetch);
    await exa.search(
      {
        ...request,
        limit: 999,
        safeSearch: "off",
        region: "DE-DE",
        timeRange: "year",
      },
      { timeoutMs: 1_000 },
    );
    await exa.search(
      { ...request, limit: 0, region: "not-a-region", timeRange: undefined },
      { timeoutMs: 1_000 },
    );
    assert.deepEqual(bodies[0], {
      query: "pi extension",
      type: "lite",
      numResults: 100,
      contents: { highlights: { maxCharacters: 500 } },
      moderation: false,
      userLocation: "DE",
      startPublishedDate: "2025-01-15T00:00:00.000Z",
    });
    assert.deepEqual(bodies[1], {
      query: "pi extension",
      type: "lite",
      numResults: 1,
      contents: { highlights: { maxCharacters: 500 } },
      moderation: true,
    });
  });

  it("times out and propagates parent cancellation", async () => {
    const timeout = await backend(
      (async (_input, init) =>
        await new Promise<Response>((_resolve, reject) => {
          const abort = () =>
            reject(init?.signal?.reason ?? new Error("aborted"));
          if (init?.signal?.aborted) abort();
          else init?.signal?.addEventListener("abort", abort, { once: true });
        })) as typeof fetch,
    ).search(request, { timeoutMs: 10 });
    assert.equal(timeout.error?.code, "timeout");

    const controller = new AbortController();
    const execution = backend(
      (async (_input, init) =>
        await new Promise<Response>((_resolve, reject) => {
          const abort = () =>
            reject(init?.signal?.reason ?? new Error("aborted"));
          if (init?.signal?.aborted) abort();
          else init?.signal?.addEventListener("abort", abort, { once: true });
        })) as typeof fetch,
    ).search(request, { timeoutMs: 1_000, signal: controller.signal });
    controller.abort(new Error("cancelled by test"));
    await assert.rejects(execution, /cancelled by test/);
  });
});
