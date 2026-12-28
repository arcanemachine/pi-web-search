import { Type, type Static, type TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { JSDOM } from "jsdom";
import {
  operationalError,
  type OperationalError,
  type ToolOperation,
} from "../contracts.js";

function StringEnum<const Values extends readonly string[]>(values: Values) {
  return Type.String({ enum: [...values] });
}

export const WEB_URL_CHOICE_GUIDELINE =
  "For a static URL, prefer summarize_url_content for understanding/synthesis; use read_url_content for exact text, quotes, code, or pagination; use find_text_in_url_content for literal matches (web URLs only, not local files).";

export const WEB_JS_SHELL_GUIDELINE =
  "If static extraction returns a JS-rendered shell, use a JS-capable browser (e.g. Playwright).";

export const WEB_PAGINATION_GUIDELINE =
  "Continue read_url_content/find_text_in_url_content via offset=nextOffset (same URL, mode, selector).";

export const SearchWebParams = Type.Object(
  {
    query: Type.String({
      minLength: 1,
      maxLength: 500,
      description: "Search query",
    }),
    limit: Type.Optional(
      Type.Integer({
        minimum: 1,
        description: "Max results",
      }),
    ),
    region: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 64,
        description: "Region code (e.g. us-en)",
      }),
    ),
    safeSearch: Type.Optional(
      Type.String({
        enum: ["on", "off"],
        description: "Default: on",
      }),
    ),
    timeRange: Type.Optional(
      Type.String({
        enum: ["day", "week", "month", "year"],
      }),
    ),
    forceRefresh: Type.Optional(
      Type.Boolean({
        description: "Bypass cache (not rate limits)",
      }),
    ),
  },
  { additionalProperties: false },
);

export const ReadUrlContentParams = Type.Object(
  {
    url: Type.String({
      minLength: 1,
      maxLength: 2_048,
      description: "HTTP(S) URL",
    }),
    mode: Type.Optional(
      Type.String({
        enum: ["main", "full"],
        description: "main (default) or full",
      }),
    ),
    selector: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 500,
        description: "CSS root selector",
      }),
    ),
    offset: Type.Optional(
      Type.Integer({
        minimum: 0,
        maximum: Number.MAX_SAFE_INTEGER,
        description: "0-based char offset",
      }),
    ),
    maxChars: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: Number.MAX_SAFE_INTEGER,
        description: "Max chars",
      }),
    ),
    forceRefresh: Type.Optional(
      Type.Boolean({
        description: "Bypass cache",
      }),
    ),
  },
  { additionalProperties: false },
);

export const SummarizeUrlContentParams = Type.Object(
  {
    url: Type.String({
      minLength: 1,
      maxLength: 2_048,
      description: "HTTP(S) URL",
    }),
    objective: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 4_000,
        description: "Summary goal/question",
      }),
    ),
    mode: Type.Optional(
      Type.String({
        enum: ["main", "full"],
        description: "main (default) or full",
      }),
    ),
    selector: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 500,
        description: "CSS root selector",
      }),
    ),
    forceRefresh: Type.Optional(
      Type.Boolean({
        description: "Bypass cache",
      }),
    ),
  },
  { additionalProperties: false },
);

export const FindTextInUrlContentParams = Type.Object(
  {
    url: Type.String({
      minLength: 1,
      maxLength: 2_048,
      description: "HTTP(S) URL",
    }),
    query: Type.String({
      minLength: 1,
      maxLength: 10_000,
      description: "Literal text to find",
    }),
    mode: Type.Optional(
      Type.String({
        enum: ["main", "full"],
        description: "main (default) or full",
      }),
    ),
    beforeLines: Type.Optional(
      Type.Integer({
        minimum: 0,
        description: "Context lines before (default 0)",
      }),
    ),
    afterLines: Type.Optional(
      Type.Integer({
        minimum: 0,
        description: "Context lines after (default 0)",
      }),
    ),
    maxMatches: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: Number.MAX_SAFE_INTEGER,
        description: "Max matches",
      }),
    ),
    maxQuoteChars: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: Number.MAX_SAFE_INTEGER,
        description: "Max quote chars",
      }),
    ),
    caseSensitive: Type.Optional(Type.Boolean()),
    selector: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 500,
        description: "CSS root selector",
      }),
    ),
    offset: Type.Optional(
      Type.Integer({
        minimum: 0,
        maximum: Number.MAX_SAFE_INTEGER,
        description: "0-based char offset",
      }),
    ),
    forceRefresh: Type.Optional(
      Type.Boolean({
        description: "Bypass cache",
      }),
    ),
  },
  { additionalProperties: false },
);

export type SearchWebParams = Static<typeof SearchWebParams>;
export type ReadUrlContentParams = Static<typeof ReadUrlContentParams>;
export type FindTextInUrlContentParams = Static<
  typeof FindTextInUrlContentParams
>;
export type SummarizeUrlContentParams = Static<
  typeof SummarizeUrlContentParams
>;

function invalid(message: string): OperationalError {
  return operationalError("invalid_request", message, false);
}

function schemaError(
  operation: ToolOperation,
  schema: TSchema,
  value: unknown,
): OperationalError | undefined {
  if (Value.Check(schema, value)) return undefined;
  return invalid(`${operation} arguments do not match the public schema`);
}

function validateSelector(
  value: string | undefined,
): OperationalError | undefined {
  if (value === undefined) return undefined;
  if (!value.trim()) return invalid("selector must not be blank");
  try {
    new JSDOM("<html><body></body></html>").window.document.querySelector(
      value,
    );
    return undefined;
  } catch {
    return invalid("selector must be a valid CSS selector");
  }
}

function validateHttpUrl(value: string): OperationalError | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid("url must be a valid absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return invalid("url must use HTTP or HTTPS");
  }
  if (url.username || url.password) {
    return invalid("url must not contain embedded credentials");
  }
  return undefined;
}

export function validateSearchWebRequest(
  value: unknown,
): OperationalError | undefined {
  const error = schemaError("search_web", SearchWebParams, value);
  if (error) return error;
  const request = value as SearchWebParams;
  const query = request.query.trim();
  if (!query) return invalid("query must not be blank");
  if ([...query].length > 500) {
    return invalid("query must not exceed 500 characters after trimming");
  }
  if (request.region !== undefined && !request.region.trim()) {
    return invalid("region must not be blank");
  }
  return undefined;
}

export function validateReadUrlContentRequest(
  value: unknown,
): OperationalError | undefined {
  const error = schemaError("read_url_content", ReadUrlContentParams, value);
  if (error) return error;
  const request = value as ReadUrlContentParams;
  const urlError = validateHttpUrl(request.url);
  if (urlError) return urlError;
  const selectorError = validateSelector(request.selector);
  if (selectorError) return selectorError;
  return undefined;
}

export function validateSummarizeUrlContentRequest(
  value: unknown,
): OperationalError | undefined {
  const error = schemaError(
    "summarize_url_content",
    SummarizeUrlContentParams,
    value,
  );
  if (error) return error;
  const request = value as SummarizeUrlContentParams;
  const urlError = validateHttpUrl(request.url);
  if (urlError) return urlError;
  if (request.objective !== undefined && !request.objective.trim()) {
    return invalid("objective must not be blank");
  }
  const selectorError = validateSelector(request.selector);
  if (selectorError) return selectorError;
  return undefined;
}

export function validateFindTextInUrlContentRequest(
  value: unknown,
): OperationalError | undefined {
  const error = schemaError(
    "find_text_in_url_content",
    FindTextInUrlContentParams,
    value,
  );
  if (error) return error;
  const request = value as FindTextInUrlContentParams;
  const urlError = validateHttpUrl(request.url);
  if (urlError) return urlError;
  const query = request.query.trim();
  if (!query) return invalid("query must not be blank");
  if ([...query].length > 10_000) {
    return invalid("query must not exceed 10000 characters after trimming");
  }
  const selectorError = validateSelector(request.selector);
  if (selectorError) return selectorError;
  return undefined;
}
