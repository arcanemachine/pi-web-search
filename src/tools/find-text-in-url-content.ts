import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  errorOutcome,
  InvariantError,
  type Diagnostic,
  type FindTextOutcomeData,
  type OutcomeEnvelope,
} from "../contracts.js";
import { matchSnapshot } from "../documents/match.js";
import { normalizeDocumentOptions } from "../documents/types.js";
import {
  FindTextInUrlContentParams,
  type FindTextInUrlContentParams as FindTextInput,
  validateFindTextInUrlContentRequest,
  WEB_JS_SHELL_GUIDELINE,
  WEB_PAGINATION_GUIDELINE,
  WEB_URL_CHOICE_GUIDELINE,
} from "./schemas.js";
import {
  boundedDocumentWarnings,
  clampWarning,
  documentProvenance,
  formatDocumentOutcome,
  wasFormatTruncated,
  type DocumentToolRuntime,
} from "./document-shared.js";
import { renderToolCall, renderToolResult } from "./rendering.js";

export function registerFindTextInUrlContentTool(
  pi: ExtensionAPI,
  getRuntime: () => DocumentToolRuntime,
): void {
  const effective = getRuntime().config;
  pi.registerTool({
    name: "find_text_in_url_content",
    label: "Find Text in URL Content",
    description: `Find literal text in a static URL snapshot (bounds: ${effective.findMaxMatches} matches, ${effective.findMaxQuoteChars} quote chars; returns nextOffset).`,
    promptGuidelines: [
      WEB_URL_CHOICE_GUIDELINE,
      WEB_PAGINATION_GUIDELINE,
      WEB_JS_SHELL_GUIDELINE,
    ],
    parameters: FindTextInUrlContentParams,

    renderCall(args, theme) {
      return renderToolCall("find_text_in_url_content", args, theme);
    },

    renderResult(result, { expanded }, theme) {
      return renderToolResult(
        "find_text_in_url_content",
        result,
        expanded,
        theme,
      );
    },

    async execute(_toolCallId, params, signal, _onUpdate, _ctx) {
      const runtime = getRuntime();
      const validation = validateFindTextInUrlContentRequest(params);
      if (validation) {
        return formatDocumentOutcome(
          errorOutcome("find_text_in_url_content", validation),
        );
      }
      const input = params as FindTextInput;
      const query = input.query.trim();
      if ([...query].length > runtime.config.findMaxQueryChars) {
        return formatDocumentOutcome(
          errorOutcome("find_text_in_url_content", {
            code: "invalid_request",
            message: `query exceeds the configured maximum of ${runtime.config.findMaxQueryChars} characters`,
            retryable: false,
          }),
        );
      }
      const options = normalizeDocumentOptions(
        input.url,
        input.mode === "full" ? "full" : "main",
        input.selector,
      );
      const requestedBefore = input.beforeLines ?? 0;
      const requestedAfter = input.afterLines ?? 0;
      const requestedMatches =
        input.maxMatches ?? runtime.config.findMaxMatches;
      const requestedQuoteChars =
        input.maxQuoteChars ?? runtime.config.findMaxQuoteChars;
      const requestedOffset = input.offset ?? 0;
      const beforeLines = Math.min(
        requestedBefore,
        runtime.config.findMaxContextLines,
      );
      const afterLines = Math.min(
        requestedAfter,
        runtime.config.findMaxContextLines,
      );
      const maxMatches = Math.min(
        requestedMatches,
        runtime.config.findMaxLimitMatches,
      );
      const maxQuoteChars = Math.min(
        requestedQuoteChars,
        runtime.config.findMaxLimitQuoteChars,
      );
      const caseSensitive = input.caseSensitive ?? false;
      if (maxQuoteChars < [...query].length) {
        return formatDocumentOutcome(
          errorOutcome("find_text_in_url_content", {
            code: "invalid_request",
            message:
              "maxQuoteChars must be large enough to contain the literal query",
            retryable: false,
          }),
        );
      }
      const warnings: Diagnostic[] = [];
      for (const warning of [
        clampWarning("beforeLines", requestedBefore, beforeLines),
        clampWarning("afterLines", requestedAfter, afterLines),
        clampWarning("maxMatches", requestedMatches, maxMatches),
        clampWarning("maxQuoteChars", requestedQuoteChars, maxQuoteChars),
      ]) {
        if (warning) warnings.push(warning);
      }
      const snapshotResult = await runtime.service.getSnapshot(
        options,
        input.forceRefresh ?? false,
        signal,
      );
      if (snapshotResult.error) {
        return formatDocumentOutcome(
          errorOutcome("find_text_in_url_content", snapshotResult.error),
        );
      }
      const snapshot = snapshotResult.snapshot;
      if (!snapshot) {
        throw new InvariantError(
          "Document snapshot result is missing a snapshot",
        );
      }
      const startOffset = Math.min(requestedOffset, snapshot.characterCount);
      if (startOffset !== requestedOffset) {
        warnings.push({
          code: "offset_clamped",
          message: `offset=${requestedOffset} was clamped to ${startOffset}`,
          source: "local",
        });
      }

      let pageChars = maxQuoteChars;
      let pageMatches = maxMatches;
      while (pageChars >= 1 && pageMatches >= 1) {
        const page = matchSnapshot(
          snapshot,
          query,
          caseSensitive,
          beforeLines,
          afterLines,
          startOffset,
          pageMatches,
          pageChars,
        );
        if (page.totalMatches === 0) {
          return formatDocumentOutcome({
            operation: "find_text_in_url_content",
            status: "no_match",
            summary: "No literal matches found in the normalized snapshot",
            data: {
              query,
              matches: [],
              totalMatches: 0,
              offset: startOffset,
              totalChars: snapshot.characterCount,
            },
            warnings: boundedDocumentWarnings([
              ...warnings,
              ...snapshot.warnings,
            ]),
            provenance: documentProvenance(snapshot, snapshotResult.cache),
            bounds: {
              truncated: snapshot.truncated,
              returnedItems: 0,
              totalItems: 0,
              maxBytes: 48 * 1_024,
            },
          });
        }
        if (page.consumedMatches === 0) {
          throw new InvariantError("Unable to create bounded document matches");
        }

        const outcome: OutcomeEnvelope<FindTextOutcomeData> = {
          operation: "find_text_in_url_content",
          status: "ok",
          summary: `Returned ${page.consumedMatches} of ${page.totalMatches} literal matches`,
          data: {
            query,
            matches: page.matches,
            totalMatches: page.totalMatches,
            offset: startOffset,
            totalChars: snapshot.characterCount,
            ...(page.nextOffset === undefined
              ? {}
              : { nextOffset: page.nextOffset }),
          },
          warnings: boundedDocumentWarnings([
            ...warnings,
            ...snapshot.warnings,
          ]),
          provenance: documentProvenance(snapshot, snapshotResult.cache),
          bounds: {
            truncated: snapshot.truncated || page.truncated,
            returnedItems: page.consumedMatches,
            totalItems: page.totalMatches,
            maxBytes: 48 * 1_024,
          },
        };
        const formatted = formatDocumentOutcome(outcome);
        if (!wasFormatTruncated(formatted)) return formatted;
        if (pageChars > 1)
          pageChars = Math.max(1, Math.floor(pageChars * 0.75));
        if (pageMatches > 1) {
          pageMatches = Math.max(1, Math.floor(pageMatches * 0.75));
        } else if (pageChars === 1) {
          throw new InvariantError(
            "Document match metadata exceeds the protocol output budget",
          );
        }
      }

      throw new InvariantError("Unable to create bounded document matches");
    },
  });
}
