import { Effect, Schema } from "effect";
import {
  IssueValidationResultSchema,
} from "./issue-validation.ts";
import { IssueMetadataSchema, IssueSchema } from "./markdown.ts";
import {
  initializeIssueWorkspace,
  type IssueSummary,
  openIssueStore,
} from "./issue-workspace.ts";
import type { DeletedIssueSummary } from "./issue-workspace.ts";

export const WorkspaceRootResultSchema = Schema.Struct({
  root: Schema.String,
});

export const IssueResultSchema = Schema.Struct({
  root: Schema.String,
  issue: IssueSchema,
});

export const DeletedIssueSummarySchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  version: Schema.Number,
  metadata: IssueMetadataSchema,
  deletedAt: Schema.String,
});

export const DeleteIssueResultSchema = Schema.Struct({
  root: Schema.String,
  deleted: DeletedIssueSummarySchema,
});

export const IssueSummarySchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  version: Schema.Number,
  excerpt: Schema.String,
});

export const ListIssuesResultSchema = Schema.Struct({
  root: Schema.String,
  issues: Schema.Array(IssueSummarySchema),
});

export const SearchIssuesResultSchema = Schema.Struct({
  root: Schema.String,
  issues: Schema.Array(IssueSummarySchema),
});

export const ValidateIssuesResultSchema = Schema.Struct({
  root: Schema.String,
  target: Schema.String,
  issues: Schema.Array(IssueValidationResultSchema),
});

export const initWorkspace = Effect.fn("issue-service.initWorkspace")(function* (
  cwd: string,
) {
  const root = yield* initializeIssueWorkspace(cwd);
  return { root };
});

export const createIssue = Effect.fn("issue-service.createIssue")(function* (
  cwd: string,
  id: string,
  metadata: typeof IssueMetadataSchema.Type,
  body: string,
) {
  const store = yield* openIssueStore(cwd);
  const issue = yield* store.create({
    id,
    metadata,
    body,
  });

  return {
    root: store.root,
    issue,
  };
});

export const getIssue = Effect.fn("issue-service.getIssue")(function* (
  cwd: string,
  id: string,
) {
  const store = yield* openIssueStore(cwd);
  const issue = yield* store.issue(id);
  const result = yield* issue.read();

  return {
    root: store.root,
    ...result,
  };
});

export const listIssues = Effect.fn("issue-service.listIssues")(function* (
  cwd: string,
) {
  const store = yield* openIssueStore(cwd);
  const issues: ReadonlyArray<IssueSummary> = yield* store.list();

  return {
    root: store.root,
    issues,
  };
});

export const searchIssues = Effect.fn("issue-service.searchIssues")(function* (
  cwd: string,
  query: string,
  options: {
    readonly regex: boolean;
    readonly limit: number | undefined;
  },
) {
  const store = yield* openIssueStore(cwd);
  const issues: ReadonlyArray<IssueSummary> = yield* store.search({
    query,
    regex: options.regex,
    limit: options.limit,
  });

  return {
    root: store.root,
    issues,
  };
});

export const validateIssueById = Effect.fn("issue-service.validateIssueById")(
  function* (cwd: string, id: string) {
    const store = yield* openIssueStore(cwd);
    const issue = yield* store.issue(id);
    const result = yield* issue.validate();

    return {
      root: store.root,
      target: id,
      issues: [result],
    };
  },
);

export const validateAllIssues = Effect.fn("issue-service.validateAllIssues")(
  function* (cwd: string) {
    const store = yield* openIssueStore(cwd);
    const issues = yield* store.validateAll();

    return {
      root: store.root,
      target: "all",
      issues,
    };
  },
);

export const updateIssueMetadata = Effect.fn(
  "issue-service.updateIssueMetadata",
)(function* (
  cwd: string,
  id: string,
  expectedVersion: number,
  setFields: Record<string, Schema.Json>,
  unsetFields: ReadonlyArray<string>,
) {
  const store = yield* openIssueStore(cwd);
  const document = yield* store.issue(id);
  const issue = yield* document.updateMetadata({
    expectedVersion,
    setFields,
    unsetFields,
  });

  return {
    root: store.root,
    issue,
  };
});

export const updateIssueBody = Effect.fn("issue-service.updateIssueBody")(
  function* (
    cwd: string,
    id: string,
    expectedVersion: number,
    body: string,
  ) {
    const store = yield* openIssueStore(cwd);
    const document = yield* store.issue(id);
    const issue = yield* document.updateBody({
      expectedVersion,
      body,
    });

    return {
      root: store.root,
      issue,
    };
  },
);

export const deleteIssue = Effect.fn("issue-service.deleteIssue")(function* (
  cwd: string,
  id: string,
  expectedVersion: number,
) {
  const store = yield* openIssueStore(cwd);
  const issue = yield* store.issue(id);
  const deleted: DeletedIssueSummary = yield* issue.delete({
    expectedVersion,
  });

  return {
    root: store.root,
    deleted,
  };
});
