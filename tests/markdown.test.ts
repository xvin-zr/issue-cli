import { describe, expect, it } from "vitest";
import { parseIssueMarkdown, renderIssueMarkdown } from "../src/markdown.ts";
import { BusinessError } from "../src/result.ts";

describe("markdown codec", () => {
  it("round-trips reserved fields and structured metadata through markdown", () => {
    const markdown = renderIssueMarkdown({
      title: "Roadmap",
      createdAt: "2026-03-20T00:00:00.000Z",
      updatedAt: "2026-03-20T01:00:00.000Z",
      version: 3,
      metadata: {
        status: "draft",
        labels: ["backend", "infra"],
        estimate: 5,
        active: true,
        owner: {
          name: "alice",
        },
      },
      body: "# Roadmap\n\nPlan the next release.\n",
    });

    expect(parseIssueMarkdown("product/roadmap", markdown)).toEqual({
      id: "product/roadmap",
      title: "Roadmap",
      createdAt: "2026-03-20T00:00:00.000Z",
      updatedAt: "2026-03-20T01:00:00.000Z",
      version: 3,
      metadata: {
        status: "draft",
        labels: ["backend", "infra"],
        estimate: 5,
        active: true,
        owner: {
          name: "alice",
        },
      },
      body: "# Roadmap\n\nPlan the next release.\n",
    });
  });

  it("fails with a stable business error when stored markdown is not parseable", () => {
    expect(() => parseIssueMarkdown("product/broken", "title: missing-frontmatter\n")).toThrowError(BusinessError);
    expect(() => parseIssueMarkdown("product/broken", "title: missing-frontmatter\n")).toThrowError(
      expect.objectContaining({
        code: "INTERNAL_ERROR",
        message: "Stored issue markdown is invalid.",
        details: {
          id: "product/broken",
        },
      }),
    );
  });
});
