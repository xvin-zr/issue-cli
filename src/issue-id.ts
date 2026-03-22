import { Effect, Path, Schema } from "effect";
import { BusinessError } from "./result.ts";

export const IssueIdSegmentSchema = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    expected: "a kebab-case issue id segment",
  }),
);

export const IssueIdSegmentsSchema = Schema.Array(IssueIdSegmentSchema).check(Schema.isMinLength(1));

export const validateIssueId = Effect.fn("issue-id.validateIssueId")(function* (id: string) {
  if (id.startsWith(".issues/") || id === ".issues") {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ISSUE_ID",
      message: "Issue ID must use kebab-case path segments and must not include .issues.",
      details: {
        id,
      },
    });
  }

  const segments = yield* Effect.try({
    try: () => Schema.decodeUnknownSync(IssueIdSegmentsSchema)(id.split("/")),
    catch: () =>
      BusinessError.makeUnsafe({
        code: "INVALID_ISSUE_ID",
        message: "Issue ID must use kebab-case path segments and must not include .issues.",
        details: {
          id,
        },
      }),
  });

  return segments.join("/");
});

export const issuePathFromId = Effect.fn("issue-id.issuePathFromId")(function* (root: string, id: string) {
  const path = yield* Path.Path;
  const normalizedId = yield* validateIssueId(id);

  return path.join(root, ...normalizedId.split("/")) + ".md";
});
