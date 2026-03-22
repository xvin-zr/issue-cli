import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, FileSystem, Path } from "effect";
import { describe, expect, it } from "vitest";
import { openIssueStore } from "../src/issue-workspace.ts";
import { BusinessError } from "../src/result.ts";

const runIssueEffect = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.runPromise(
    Effect.scoped(effect).pipe(Effect.provide(BunServices.layer)) as Effect.Effect<A, E, never>,
  );

describe("IssueStore", () => {
  it("opens from a nested cwd, creates an issue, and reads it back through the store boundary", async () => {
    const result = await runIssueEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "issue-store-" });
        const root = path.join(cwd, ".issues");
        const nestedCwd = path.join(cwd, "nested", "child");

        yield* fs.makeDirectory(root);
        yield* fs.makeDirectory(nestedCwd, { recursive: true });

        const store = yield* openIssueStore(nestedCwd);
        const created = yield* store.create({
          id: "product/roadmap",
          metadata: {},
          body: "# Roadmap\n\nPlan the next release.\n",
        });
        const issue = yield* store.issue("product/roadmap");
        const read = yield* issue.read();

        return {
          root: store.root,
          created,
          read,
        };
      }),
    );

    expect(result.root).toBeDefined();
    expect(result.created).toMatchObject({
      id: "product/roadmap",
      title: "Roadmap",
      body: "# Roadmap\n\nPlan the next release.\n",
      version: 1,
    });
    expect(result.read.issue).toMatchObject({
      id: "product/roadmap",
      title: "Roadmap",
      body: "# Roadmap\n\nPlan the next release.\n",
      version: 1,
    });
  });

  it("updates metadata with merge semantics and rejects reserved field removals through the document handle", async () => {
    const result = await runIssueEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "issue-store-" });
        yield* fs.makeDirectory(path.join(cwd, ".issues"));

        const store = yield* openIssueStore(cwd);
        yield* store.create({
          id: "product/roadmap",
          metadata: {
            title: "Roadmap",
            status: "draft",
            owner: "alice",
            labels: ["planning"],
          },
          body: "# Roadmap\n\nPlan the next release.\n",
        });

        const issue = yield* store.issue("product/roadmap");
        const updated = yield* issue.updateMetadata({
          expectedVersion: 1,
          setFields: {
            status: "in-review",
            priority: 2,
            labels: ["planning", "q2"],
          },
          unsetFields: ["owner"],
        });
        const reservedFieldError = yield* Effect.flip(
          issue.updateMetadata({
            expectedVersion: 2,
            setFields: {},
            unsetFields: ["title"],
          }),
        );

        return {
          updated,
          reservedFieldError,
        };
      }),
    );

    expect(result.updated).toMatchObject({
      id: "product/roadmap",
      title: "Roadmap",
      version: 2,
      metadata: {
        status: "in-review",
        priority: 2,
        labels: ["planning", "q2"],
      },
    });
    expect(result.reservedFieldError).toBeInstanceOf(BusinessError);
    expect(result.reservedFieldError).toMatchObject({
      code: "INVALID_METADATA_UPDATE_ON_RESERVED_FIELDS",
      message: "Reserved fields cannot be removed through metadata updates.",
      details: {
        id: "product/roadmap",
        field: "title",
      },
    });
  });

  it("updates only the body content and rejects stale versions through the document handle", async () => {
    const result = await runIssueEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "issue-store-" });
        yield* fs.makeDirectory(path.join(cwd, ".issues"));

        const store = yield* openIssueStore(cwd);
        yield* store.create({
          id: "product/roadmap",
          metadata: {
            title: "Canonical Title",
            status: "draft",
            owner: "alice",
          },
          body: "# Original heading\n\nOriginal roadmap body.\n",
        });

        const issue = yield* store.issue("product/roadmap");
        const updated = yield* issue.updateBody({
          expectedVersion: 1,
          body: "# Replacement heading\n\nUpdated roadmap body.\n",
        });
        const staleVersionError = yield* Effect.flip(
          issue.updateBody({
            expectedVersion: 1,
            body: "# Replacement heading\n\nUpdated roadmap body again.\n",
          }),
        );

        return {
          updated,
          staleVersionError,
        };
      }),
    );

    expect(result.updated).toMatchObject({
      id: "product/roadmap",
      title: "Canonical Title",
      version: 2,
      body: "# Replacement heading\n\nUpdated roadmap body.\n",
      metadata: {
        status: "draft",
        owner: "alice",
      },
    });
    expect(result.staleVersionError).toBeInstanceOf(BusinessError);
    expect(result.staleVersionError).toMatchObject({
      code: "VERSION_MISMATCH",
      message: "Expected issue version does not match the stored version.",
      details: {
        id: "product/roadmap",
        expectedVersion: 1,
        actualVersion: 2,
      },
    });
  });

  it("acquires a document handle for a broken stored issue so validation can report problems at the boundary", async () => {
    const result = await runIssueEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "issue-store-" });
        const root = path.join(cwd, ".issues");
        const issueDirectory = path.join(root, "product");
        const issuePath = path.join(issueDirectory, "broken.md");

        yield* fs.makeDirectory(issueDirectory, { recursive: true });
        yield* fs.writeFileString(issuePath, "---\ntitle Roadmap\n---\n# Broken\n");

        const store = yield* openIssueStore(cwd);
        const issue = yield* store.issue("product/broken");

        return yield* issue.validate();
      }),
    );

    expect(result).toMatchObject({
      id: "product/broken",
      path: expect.any(String),
      valid: false,
      problems: [
        expect.objectContaining({
          code: "INVALID_FRONTMATTER",
        }),
      ],
    });
  });

  it("deletes an issue through the document handle and returns a deleted summary", async () => {
    const result = await runIssueEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "issue-store-" });
        const root = path.join(cwd, ".issues");
        yield* fs.makeDirectory(root);

        const store = yield* openIssueStore(cwd);
        yield* store.create({
          id: "product/roadmap",
          metadata: {
            title: "Roadmap",
            status: "draft",
            owner: "alice",
          },
          body: "# Roadmap\n\nPlan the next release.\n",
        });

        const issue = yield* store.issue("product/roadmap");
        const deleted = yield* issue.delete({
          expectedVersion: 1,
        });
        const existsAfterDelete = yield* fs.exists(path.join(root, "product", "roadmap.md"));

        return {
          deleted,
          existsAfterDelete,
        };
      }),
    );

    expect(result.deleted).toMatchObject({
      id: "product/roadmap",
      title: "Roadmap",
      version: 1,
      metadata: {
        status: "draft",
        owner: "alice",
      },
    });
    expect(result.deleted.deletedAt).toEqual(expect.any(String));
    expect(result.existsAfterDelete).toBe(false);
  });

  it("reports invalid workspace files through validateAll at the store boundary", async () => {
    const result = await runIssueEffect(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "issue-store-" });
        const root = path.join(cwd, ".issues");
        const invalidPath = path.join(root, "Product", "bad.txt");

        yield* fs.makeDirectory(path.dirname(invalidPath), { recursive: true });
        yield* fs.writeFileString(invalidPath, "not markdown");

        const store = yield* openIssueStore(cwd);
        return yield* store.validateAll();
      }),
    );

    expect(result).toEqual([
      expect.objectContaining({
        id: "Product/bad.txt",
        valid: false,
        problems: [
          expect.objectContaining({
            code: "INVALID_ISSUE_ID",
          }),
        ],
      }),
    ]);
  });
});
