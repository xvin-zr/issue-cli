import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { issuePathFromId, validateIssueId } from "../src/issue-id.ts";
import { BusinessError } from "../src/result.ts";

const runEffect = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.runPromise(
    Effect.scoped(effect).pipe(Effect.provide(BunServices.layer)) as Effect.Effect<A, E, never>,
  );

describe("issue-id", () => {
  it("accepts kebab-case path segments and maps them to markdown paths", async () => {
    const result = await runEffect(
      Effect.gen(function* () {
        const id = yield* validateIssueId("product/roadmap-item");
        const path = yield* issuePathFromId("/workspace/.issues", id);

        return {
          id,
          path,
        };
      }),
    );

    expect(result).toEqual({
      id: "product/roadmap-item",
      path: "/workspace/.issues/product/roadmap-item.md",
    });
  });

  it("rejects ids under the reserved .issues path", async () => {
    const error = await runEffect(Effect.flip(validateIssueId(".issues/raw-path")));

    expect(error).toBeInstanceOf(BusinessError);
    expect(error).toMatchObject({
      code: "INVALID_ISSUE_ID",
      message: "Issue ID must use kebab-case path segments and must not include .issues.",
      details: {
        id: ".issues/raw-path",
      },
    });
  });
});
