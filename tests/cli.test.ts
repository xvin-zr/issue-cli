import { spawnSync } from "node:child_process";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, FileSystem, Path, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { decodeJsonString } from "../src/schema-json.ts";

const cliEntryPath = new URL("../index.ts", import.meta.url).pathname;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

const runTestEffect = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.runPromise(
    Effect.scoped(effect).pipe(Effect.provide(BunServices.layer)) as Effect.Effect<A, E, never>,
  );

const makeTempDir = Effect.fn("cli-test.makeTempDir")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "issue-cli-" });

  return yield* fs.realPath(tempDir);
});

const runCli = Effect.fn("cli-test.runCli")(function* (
  args: Array<string>,
  options: {
    readonly cwd: string;
    readonly stdin?: string;
  },
) {
  const result = spawnSync("bun", ["run", cliEntryPath, ...args], {
    cwd: options.cwd,
    env: process.env,
    input: options.stdin === undefined ? undefined : encoder.encode(options.stdin),
    encoding: "buffer",
  });

  return {
    exitCode: result.status,
    stdout: decoder.decode(result.stdout).trim(),
    stderr: decoder.decode(result.stderr).trim(),
  };
});

const parseJson = (value: string) => decodeJsonString(Schema.Json, value) as Record<string, unknown>;

describe("my-issue init", () => {
  it("creates the canonical .issues root and returns a success envelope", async () => {
    const { cwd, root, result, rootExists } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const result = yield* runCli(["init"], { cwd });
        const rootExists = yield* fs.exists(root);

        return { cwd, root, result, rootExists };
      }),
    );

    expect(result.exitCode).toBe(0);
    expect(parseJson(result.stdout)).toEqual({
      success: true,
      data: {
        root,
      },
    });
    expect(rootExists).toBe(true);
  });

  it("fails with a stable business error when already initialized", async () => {
    const { root, result } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        yield* fs.makeDirectory(root);
        const result = yield* runCli(["init"], { cwd });

        return { root, result };
      }),
    );

    expect(result.exitCode).toBe(1);
    expect(parseJson(result.stdout)).toEqual({
      success: false,
      error: {
        code: "ALREADY_INITIALIZED",
        message: "Issue workspace already initialized.",
        details: {
          root,
        },
      },
    });
  });
});

describe("root discovery", () => {
  it("walks upward to find the nearest root and returns a root-not-found business error when absent", async () => {
    const { missingRootCwd, missingResult, root, initResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const missingRootCwd = yield* makeTempDir();
        const missingResult = yield* runCli(["get", "product/roadmap"], { cwd: missingRootCwd });

        const rootCwd = yield* makeTempDir();
        const root = path.join(rootCwd, ".issues");
        const nestedCwd = path.join(rootCwd, "nested", "child");
        yield* fs.makeDirectory(root);
        yield* fs.makeDirectory(nestedCwd, { recursive: true });
        const initResult = yield* runCli(["create", "product/roadmap", "--meta", '{"title":"Roadmap"}'], {
          cwd: nestedCwd,
          stdin: "# Body\n",
        });

        return { missingRootCwd, missingResult, root, initResult };
      }),
    );

    expect(missingResult.exitCode).toBe(1);
    expect(parseJson(missingResult.stdout)).toEqual({
      success: false,
      error: {
        code: "ROOT_NOT_FOUND",
        message: "No .issues root found from the current working directory.",
        details: {
          cwd: missingRootCwd,
        },
      },
    });

    expect(initResult.exitCode).toBe(0);
    expect(parseJson(initResult.stdout)).toMatchObject({
      success: true,
      data: {
        root,
        issue: {
          id: "product/roadmap",
        },
      },
    });
  });
});

describe("my-issue create/get", () => {
  it("treats a missing issue id as a missing positional argument even when options are present", async () => {
    const result = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        yield* fs.makeDirectory(path.join(cwd, ".issues"));

        return yield* runCli(["create", "--meta", '{"title":"Roadmap"}'], { cwd });
      }),
    );

    expect(result.exitCode).toBe(1);
    expect(parseJson(result.stdout)).toEqual({
      success: false,
      error: {
        code: "INVALID_ARGUMENT",
        message: "Expected an issue ID.",
        details: {
          command: "create",
        },
      },
    });
  });

  it("creates an issue from stdin, derives title when needed, and reads it back in json and markdown forms", async () => {
    const { root, roadmapPath, createResult, storedMarkdown, getJsonResult, getMarkdownResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const roadmapPath = path.join(root, "product", "roadmap.md");
        yield* fs.makeDirectory(root);

        const createResult = yield* runCli(["create", "product/roadmap"], {
          cwd,
          stdin: "# Roadmap\n\nPlan the next release.\n",
        });
        const storedMarkdown = yield* fs.readFileString(roadmapPath);
        const getJsonResult = yield* runCli(["get", "product/roadmap"], { cwd });
        const getMarkdownResult = yield* runCli(["get", "product/roadmap", "--format", "markdown"], { cwd });

        return { root, roadmapPath, createResult, storedMarkdown, getJsonResult, getMarkdownResult };
      }),
    );

    expect(createResult.exitCode).toBe(0);
    expect(parseJson(createResult.stdout)).toMatchObject({
      success: true,
      data: {
        issue: {
          id: "product/roadmap",
          title: "Roadmap",
          body: "# Roadmap\n\nPlan the next release.\n",
          version: 1,
        },
      },
    });

    expect(storedMarkdown).toContain("title: Roadmap");
    expect(storedMarkdown).toContain("version: 1");

    expect(getJsonResult.exitCode).toBe(0);
    expect(parseJson(getJsonResult.stdout)).toMatchObject({
      success: true,
      data: {
        root,
        issue: {
          id: "product/roadmap",
          title: "Roadmap",
          body: "# Roadmap\n\nPlan the next release.\n",
          version: 1,
        },
      },
    });

    expect(getMarkdownResult.exitCode).toBe(0);
    expect(getMarkdownResult.stdout).toBe(storedMarkdown.trim());
    expect(roadmapPath.endsWith("/product/roadmap.md")).toBe(true);
  });

  it("supports body input from --file and explicit structured metadata", async () => {
    const result = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const bodyPath = path.join(cwd, "body.md");
        yield* fs.makeDirectory(root);
        yield* fs.writeFileString(bodyPath, "Plain body without heading.\n");

        return yield* runCli(
          [
            "create",
            "engineering/platform",
            "--meta",
            '{"title":"Platform","status":"draft","labels":["backend","infra"]}',
            "--file",
            bodyPath,
          ],
          { cwd },
        );
      }),
    );

    expect(result.exitCode).toBe(0);
    expect(parseJson(result.stdout)).toMatchObject({
      success: true,
      data: {
        issue: {
          id: "engineering/platform",
          title: "Platform",
          metadata: {
            status: "draft",
            labels: ["backend", "infra"],
          },
        },
      },
    });
  });

  it("rejects invalid ids, duplicate creates, and missing-title creates with stable business errors", async () => {
    const { invalidId, missingTitle, firstCreate, duplicateCreate } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        yield* fs.makeDirectory(path.join(cwd, ".issues"));

        const invalidId = yield* runCli(["create", ".issues/raw-path"], {
          cwd,
          stdin: "# Nope\n",
        });
        const missingTitle = yield* runCli(["create", "product/no-title"], {
          cwd,
          stdin: "No heading here.\n",
        });
        const firstCreate = yield* runCli(["create", "product/existing"], {
          cwd,
          stdin: "# Existing\n",
        });
        const duplicateCreate = yield* runCli(["create", "product/existing"], {
          cwd,
          stdin: "# Existing\n",
        });

        return { invalidId, missingTitle, firstCreate, duplicateCreate };
      }),
    );

    expect(invalidId.exitCode).toBe(1);
    expect(parseJson(invalidId.stdout)).toEqual({
      success: false,
      error: {
        code: "INVALID_ISSUE_ID",
        message: "Issue ID must use kebab-case path segments and must not include .issues.",
        details: {
          id: ".issues/raw-path",
        },
      },
    });

    expect(missingTitle.exitCode).toBe(1);
    expect(parseJson(missingTitle.stdout)).toEqual({
      success: false,
      error: {
        code: "MISSING_TITLE",
        message: "Issue title is required and could not be derived from the body.",
        details: {
          id: "product/no-title",
        },
      },
    });

    expect(firstCreate.exitCode).toBe(0);
    expect(duplicateCreate.exitCode).toBe(1);
    expect(parseJson(duplicateCreate.stdout)).toEqual({
      success: false,
      error: {
        code: "ISSUE_ALREADY_EXISTS",
        message: "Issue already exists.",
        details: {
          id: "product/existing",
        },
      },
    });
  });
});

describe("my-issue mutations", () => {
  it("updates metadata with merge semantics and returns the full updated issue", async () => {
    const { root, created, updateResult, getResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        yield* fs.makeDirectory(root);

        const createResult = yield* runCli(
          [
            "create",
            "product/roadmap",
            "--meta",
            '{"title":"Roadmap","status":"draft","owner":"alice","labels":["planning"]}',
          ],
          {
            cwd,
            stdin: "# Roadmap\n\nPlan the next release.\n",
          },
        );
        const updateResult = yield* runCli(
          [
            "update-meta",
            "product/roadmap",
            "--expect-version",
            "1",
            "--set",
            'status="in-review"',
            "--set",
            "priority=2",
            "--set",
            'labels=["planning","q2"]',
            "--unset",
            "owner",
          ],
          { cwd },
        );
        const getResult = yield* runCli(["get", "product/roadmap"], { cwd });

        return {
          root,
          created: parseJson(createResult.stdout),
          updateResult,
          getResult,
        };
      }),
    );

    expect(updateResult.exitCode).toBe(0);
    expect(parseJson(updateResult.stdout)).toMatchObject({
      success: true,
      data: {
        root,
        issue: {
          id: "product/roadmap",
          title: "Roadmap",
          version: 2,
          body: "# Roadmap\n\nPlan the next release.\n",
          metadata: {
            status: "in-review",
            priority: 2,
            labels: ["planning", "q2"],
          },
        },
      },
    });

    const updated = parseJson(updateResult.stdout);
    expect(
      ((updated.data as { issue: { updatedAt: string } }).issue.updatedAt),
    ).not.toBe(((created.data as { issue: { updatedAt: string } }).issue.updatedAt));

    expect(getResult.exitCode).toBe(0);
    expect(parseJson(getResult.stdout)).toMatchObject({
      success: true,
      data: {
        issue: {
          metadata: {
            status: "in-review",
            priority: 2,
            labels: ["planning", "q2"],
          },
        },
      },
    });
  });

  it("updates only the body content and preserves metadata and title", async () => {
    const { root, created, updateResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const bodyPath = path.join(cwd, "updated-body.md");
        yield* fs.makeDirectory(root);
        yield* fs.writeFileString(bodyPath, "# Replacement heading\n\nUpdated roadmap body.\n");

        const createResult = yield* runCli(
          [
            "create",
            "product/roadmap",
            "--meta",
            '{"title":"Canonical Title","status":"draft","owner":"alice"}',
          ],
          {
            cwd,
            stdin: "# Original heading\n\nOriginal roadmap body.\n",
          },
        );
        const updateResult = yield* runCli(
          ["update-body", "product/roadmap", "--expect-version", "1", "--file", bodyPath],
          { cwd },
        );

        return {
          root,
          created: parseJson(createResult.stdout),
          updateResult,
        };
      }),
    );

    expect(updateResult.exitCode).toBe(0);
    expect(parseJson(updateResult.stdout)).toMatchObject({
      success: true,
      data: {
        root,
        issue: {
          id: "product/roadmap",
          title: "Canonical Title",
          version: 2,
          body: "# Replacement heading\n\nUpdated roadmap body.\n",
          metadata: {
            status: "draft",
            owner: "alice",
          },
        },
      },
    });

    const updated = parseJson(updateResult.stdout);
    expect(
      ((updated.data as { issue: { updatedAt: string } }).issue.updatedAt),
    ).not.toBe(((created.data as { issue: { updatedAt: string } }).issue.updatedAt));
  });

  it("hard deletes an issue with explicit confirmation and returns a deleted summary", async () => {
    const { root, deleteResult, issueExists } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const issuePath = path.join(root, "product", "roadmap.md");
        yield* fs.makeDirectory(root);

        yield* runCli(
          [
            "create",
            "product/roadmap",
            "--meta",
            '{"title":"Roadmap","status":"draft","owner":"alice"}',
          ],
          {
            cwd,
            stdin: "# Roadmap\n\nPlan the next release.\n",
          },
        );

        const deleteResult = yield* runCli(
          ["delete", "product/roadmap", "--expect-version", "1", "--yes"],
          { cwd },
        );
        const issueExists = yield* fs.exists(issuePath);

        return { root, deleteResult, issueExists };
      }),
    );

    expect(deleteResult.exitCode).toBe(0);
    expect(parseJson(deleteResult.stdout)).toMatchObject({
      success: true,
      data: {
        root,
        deleted: {
          id: "product/roadmap",
          title: "Roadmap",
          version: 1,
          metadata: {
            status: "draft",
            owner: "alice",
          },
        },
      },
    });
    expect(
      (parseJson(deleteResult.stdout).data as { deleted: { deletedAt: string } }).deleted.deletedAt,
    ).toEqual(expect.any(String));
    expect(issueExists).toBe(false);
  });

  it("returns stable business errors for stale versions, reserved metadata edits, and missing delete confirmation", async () => {
    const { staleUpdate, reservedFieldUpdate, missingConfirmation } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        yield* fs.makeDirectory(path.join(cwd, ".issues"));

        yield* runCli(
          [
            "create",
            "product/roadmap",
            "--meta",
            '{"title":"Roadmap","status":"draft","owner":"alice"}',
          ],
          {
            cwd,
            stdin: "# Roadmap\n\nPlan the next release.\n",
          },
        );

        const staleUpdate = yield* runCli(
          ["update-body", "product/roadmap", "--expect-version", "2", "--stdin"],
          {
            cwd,
            stdin: "# Roadmap\n\nConflicting body.\n",
          },
        );
        const reservedFieldUpdate = yield* runCli(
          ["update-meta", "product/roadmap", "--expect-version", "1", "--unset", "title"],
          { cwd },
        );
        const missingConfirmation = yield* runCli(
          ["delete", "product/roadmap", "--expect-version", "1"],
          { cwd },
        );

        return { staleUpdate, reservedFieldUpdate, missingConfirmation };
      }),
    );

    expect(staleUpdate.exitCode).toBe(1);
    expect(parseJson(staleUpdate.stdout)).toEqual({
      success: false,
      error: {
        code: "VERSION_MISMATCH",
        message: "Expected issue version does not match the stored version.",
        details: {
          id: "product/roadmap",
          expectedVersion: 2,
          actualVersion: 1,
        },
      },
    });

    expect(reservedFieldUpdate.exitCode).toBe(1);
    expect(parseJson(reservedFieldUpdate.stdout)).toEqual({
      success: false,
      error: {
        code: "INVALID_METADATA_UPDATE_ON_RESERVED_FIELDS",
        message: "Reserved fields cannot be removed through metadata updates.",
        details: {
          id: "product/roadmap",
          field: "title",
        },
      },
    });

    expect(missingConfirmation.exitCode).toBe(1);
    expect(parseJson(missingConfirmation.stdout)).toEqual({
      success: false,
      error: {
        code: "DELETE_CONFIRMATION_REQUIRED",
        message: "Delete requires --yes in non-interactive usage.",
        details: {},
      },
    });
  });
});

describe("my-issue list", () => {
  it("returns json by default with issues sorted by updatedAt desc and excerpts capped at 150 characters", async () => {
    const { root, listResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        yield* fs.makeDirectory(root);

        const olderBody = `${"A".repeat(170)}\nsecond line\n`;
        const newerBody = `${"B".repeat(180)}\nnewer line\n`;

        yield* runCli(["create", "product/older", "--meta", '{"title":"Older Issue"}'], {
          cwd,
          stdin: olderBody,
        });
        yield* runCli(["create", "product/newer", "--meta", '{"title":"Newer Issue"}'], {
          cwd,
          stdin: newerBody,
        });
        yield* runCli(
          ["update-meta", "product/older", "--expect-version", "1", "--set", 'status="freshened"'],
          { cwd },
        );
        const listResult = yield* runCli(["list"], { cwd });

        return { root, listResult };
      }),
    );

    expect(listResult.exitCode).toBe(0);
    expect(parseJson(listResult.stdout)).toEqual({
      success: true,
      data: {
        root,
        issues: [
          {
            id: "product/older",
            title: "Older Issue",
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            version: 2,
            excerpt: "A".repeat(150),
          },
          {
            id: "product/newer",
            title: "Newer Issue",
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            version: 1,
            excerpt: "B".repeat(150),
          },
        ],
      },
    });
  });

  it("supports a text format for terminal browsing", async () => {
    const listResult = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        yield* fs.makeDirectory(path.join(cwd, ".issues"));
        yield* runCli(
          ["create", "product/roadmap", "--meta", '{"title":"Roadmap"}'],
          { cwd, stdin: "# Roadmap\n\nPlan the next release with a concise summary.\n" },
        );

        return yield* runCli(["list", "--format", "text"], { cwd });
      }),
    );

    expect(listResult.exitCode).toBe(0);
    expect(listResult.stdout).toContain("product/roadmap");
    expect(listResult.stdout).toContain("Roadmap");
    expect(listResult.stdout).toContain("# Roadmap Plan the next release with a concise summary.");
  });
});

describe("my-issue search", () => {
  it("searches id, title, and body with deterministic ranking using substring matching by default", async () => {
    const { root, searchResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        yield* fs.makeDirectory(root);

        yield* runCli(
          ["create", "login/platform", "--meta", '{"title":"Platform Access"}'],
          { cwd, stdin: "Body without the keyword.\n" },
        );
        yield* runCli(
          ["create", "product/roadmap", "--meta", '{"title":"login experience"}'],
          { cwd, stdin: "Body without the keyword.\n" },
        );
        yield* runCli(
          ["create", "support/playbook", "--meta", '{"title":"Support Playbook"}'],
          { cwd, stdin: "Troubleshoot login failures from the support console.\n" },
        );

        const searchResult = yield* runCli(["search", "login"], { cwd });

        return { root, searchResult };
      }),
    );

    expect(searchResult.exitCode).toBe(0);
    expect(parseJson(searchResult.stdout)).toEqual({
      success: true,
      data: {
        root,
        issues: [
          {
            id: "login/platform",
            title: "Platform Access",
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            version: 1,
            excerpt: "Body without the keyword.",
          },
          {
            id: "product/roadmap",
            title: "login experience",
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            version: 1,
            excerpt: "Body without the keyword.",
          },
          {
            id: "support/playbook",
            title: "Support Playbook",
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            version: 1,
            excerpt: "Troubleshoot login failures from the support console.",
          },
        ],
      },
    });
  });

  it("supports regex search and limit with updatedAt desc tie-breaking inside the same rank", async () => {
    const { root, searchResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        yield* fs.makeDirectory(root);

        yield* runCli(
          ["create", "alpha/one", "--meta", '{"title":"Alpha One"}'],
          { cwd, stdin: "Reference ticket REF-101 is tracked here.\n" },
        );
        yield* runCli(
          ["create", "beta/two", "--meta", '{"title":"Beta Two"}'],
          { cwd, stdin: "Reference ticket REF-202 is tracked here.\n" },
        );
        yield* runCli(
          ["update-meta", "alpha/one", "--expect-version", "1", "--set", 'status="freshened"'],
          { cwd },
        );

        const searchResult = yield* runCli(["search", "REF-[0-9]{3}", "--regex", "--limit", "1"], { cwd });

        return { root, searchResult };
      }),
    );

    expect(searchResult.exitCode).toBe(0);
    expect(parseJson(searchResult.stdout)).toEqual({
      success: true,
      data: {
        root,
        issues: [
          {
            id: "alpha/one",
            title: "Alpha One",
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            version: 2,
            excerpt: "Reference ticket REF-101 is tracked here.",
          },
        ],
      },
    });
  });
});

describe("my-issue validate", () => {
  it("validates one stored issue and returns a machine-readable success report", async () => {
    const { root, issuePath, validateResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const issuePath = path.join(root, "product", "roadmap.md");
        yield* fs.makeDirectory(root);

        yield* runCli(
          ["create", "product/roadmap", "--meta", '{"title":"Roadmap","status":"draft"}'],
          { cwd, stdin: "# Roadmap\n\nPlan the next release.\n" },
        );
        const validateResult = yield* runCli(["validate", "product/roadmap"], { cwd });

        return { root, issuePath, validateResult };
      }),
    );

    expect(validateResult.exitCode).toBe(0);
    expect(parseJson(validateResult.stdout)).toEqual({
      success: true,
      data: {
        root,
        target: "product/roadmap",
        issues: [
          {
            id: "product/roadmap",
            path: issuePath,
            valid: true,
            problems: [],
          },
        ],
      },
    });
  });

  it("returns a stable validation failure envelope with explicit structural problems", async () => {
    const { root, brokenPath, validateResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const brokenPath = path.join(root, "product", "broken.md");
        yield* fs.makeDirectory(path.dirname(brokenPath), { recursive: true });
        yield* fs.writeFileString(
          brokenPath,
          [
            "---",
            "title:",
            "createdAt: not-a-timestamp",
            "updatedAt: 2026-03-20",
            "version: 0",
            "---",
            "Broken body",
            "",
          ].join("\n"),
        );
        const validateResult = yield* runCli(["validate", "product/broken"], { cwd });

        return { root, brokenPath, validateResult };
      }),
    );

    expect(validateResult.exitCode).toBe(1);
    expect(parseJson(validateResult.stdout)).toMatchObject({
      success: false,
      error: {
        code: "VALIDATION_FAILED",
        message: "Issue validation failed.",
        details: {
          root,
          target: "product/broken",
          issues: [
            {
              id: "product/broken",
              path: brokenPath,
              valid: false,
              problems: [
                {
                  code: "MISSING_TITLE",
                },
                {
                  code: "INVALID_TIMESTAMP",
                  details: {
                    field: "createdAt",
                  },
                },
                {
                  code: "INVALID_TIMESTAMP",
                  details: {
                    field: "updatedAt",
                  },
                },
                {
                  code: "INVALID_VERSION",
                },
              ],
            },
          ],
        },
      },
    });
  });

  it("scans the whole store with --all and reports invalid paths alongside valid documents", async () => {
    const { root, invalidPath, validPath, validateResult } = await runTestEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir();
        const root = path.join(cwd, ".issues");
        const invalidPath = path.join(root, "alpha", "Broken.md");
        const validPath = path.join(root, "zeta", "roadmap.md");
        yield* fs.makeDirectory(path.dirname(invalidPath), { recursive: true });
        yield* fs.writeFileString(
          invalidPath,
          [
            "---",
            "title: Broken Path",
            "createdAt: 2026-03-20T00:00:00.000Z",
            "updatedAt: 2026-03-20T00:00:00.000Z",
            "version: 1",
            "---",
            "Broken path body",
            "",
          ].join("\n"),
        );

        yield* runCli(
          ["create", "zeta/roadmap", "--meta", '{"title":"Roadmap"}'],
          { cwd, stdin: "# Roadmap\n\nPlan the next release.\n" },
        );
        const validateResult = yield* runCli(["validate", "--all"], { cwd });

        return { root, invalidPath, validPath, validateResult };
      }),
    );

    expect(validateResult.exitCode).toBe(1);
    expect(parseJson(validateResult.stdout)).toMatchObject({
      success: false,
      error: {
        code: "VALIDATION_FAILED",
        message: "Issue workspace validation failed.",
        details: {
          root,
          target: "all",
          issues: [
            {
              id: "alpha/Broken",
              path: invalidPath,
              valid: false,
              problems: [
                {
                  code: "INVALID_ISSUE_ID",
                },
              ],
            },
            {
              id: "zeta/roadmap",
              path: validPath,
              valid: true,
              problems: [],
            },
          ],
        },
      },
    });
  });
});
