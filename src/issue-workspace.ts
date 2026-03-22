import * as BunServices from "@effect/platform-bun/BunServices";
import * as HashSet from "effect/HashSet";
import { Effect, FileSystem, Layer, Option, Path, Random, Schema, ServiceMap } from "effect";
import { issuePathFromId, validateIssueId } from "./issue-id.ts";
import { type IssueValidationResult, validateIssueDocument } from "./issue-validation.ts";
import {
  IssueMetadataSchema,
  IssueSchema,
  RESERVED_FIELDS,
  parseIssueMarkdown,
  renderIssueMarkdown,
} from "./markdown.ts";
import { BusinessError } from "./result.ts";
import { discoverRoot, initRoot } from "./root.ts";

/**
 * Issue 记录类型
 */
export type IssueRecord = typeof IssueSchema.Type;

/**
 * 创建 Issue 的输入参数
 */
export type CreateIssueInput = {
  /** Issue ID */
  readonly id: string;
  /** Issue 元数据 */
  readonly metadata: typeof IssueMetadataSchema.Type;
  /** Issue 正文内容（Markdown 格式） */
  readonly body: string;
};

/**
 * 更新 Issue 元数据的输入参数
 */
export type UpdateIssueMetadataInput = {
  /** Issue ID */
  readonly id: string;
  /** 期望的版本号（用于乐观锁） */
  readonly expectedVersion: number;
  /** 要设置的字段 */
  readonly setFields: Record<string, Schema.Json>;
  /** 要取消设置的字段 */
  readonly unsetFields: ReadonlyArray<string>;
};

/**
 * 更新 Issue 正文的输入参数
 */
export type UpdateIssueBodyInput = {
  /** Issue ID */
  readonly id: string;
  /** 期望的版本号（用于乐观锁） */
  readonly expectedVersion: number;
  /** 新的正文内容 */
  readonly body: string;
};

/**
 * 删除 Issue 的输入参数
 */
export type DeleteIssueInput = {
  /** Issue ID */
  readonly id: string;
  /** 期望的版本号（用于乐观锁） */
  readonly expectedVersion: number;
};

/**
 * 搜索 Issue 的输入参数
 */
export type SearchIssuesInput = {
  /** 搜索关键词 */
  readonly query: string;
  /** 是否使用正则表达式搜索 */
  readonly regex: boolean;
  /** 返回结果数量限制 */
  readonly limit: number | undefined;
};

/**
 * 读取 Issue 的结果
 */
export type IssueReadResult = {
  /** Markdown 格式的原始内容 */
  readonly markdown: string;
  /** 解析后的 Issue 记录 */
  readonly issue: IssueRecord;
};

/**
 * Issue 摘要信息
 */
export type IssueSummary = {
  /** Issue ID */
  readonly id: string;
  /** Issue 标题 */
  readonly title: string;
  /** 创建时间（ISO 8601 格式） */
  readonly createdAt: string;
  /** 更新时间（ISO 8601 格式） */
  readonly updatedAt: string;
  /** 版本号 */
  readonly version: number;
  /** 正文摘要 */
  readonly excerpt: string;
};

/**
 * 已删除 Issue 的摘要信息
 */
export type DeletedIssueSummary = {
  /** Issue ID */
  readonly id: string;
  /** Issue 标题 */
  readonly title: string;
  /** 创建时间（ISO 8601 格式） */
  readonly createdAt: string;
  /** 更新时间（ISO 8601 格式） */
  readonly updatedAt: string;
  /** 版本号 */
  readonly version: number;
  /** Issue 元数据 */
  readonly metadata: typeof IssueMetadataSchema.Type;
  /** 删除时间（ISO 8601 格式） */
  readonly deletedAt: string;
};

/**
 * Issue 文档操作句柄
 * 提供对单个 Issue 文档的 CRUD 操作
 */
export type IssueDocumentHandle = {
  /** Issue ID */
  readonly id: string;
  /** 读取完整的 Issue 内容 */
  readonly read: () => Effect.Effect<IssueReadResult, BusinessError>;
  /** 读取原始 Markdown 内容 */
  readonly readMarkdown: () => Effect.Effect<string, BusinessError>;
  /** 验证 Issue 文档的有效性 */
  readonly validate: () => Effect.Effect<IssueValidationResult, BusinessError>;
  /** 更新 Issue 元数据 */
  readonly updateMetadata: (
    input: Omit<UpdateIssueMetadataInput, "id">,
  ) => Effect.Effect<IssueRecord, BusinessError>;
  /** 更新 Issue 正文 */
  readonly updateBody: (input: Omit<UpdateIssueBodyInput, "id">) => Effect.Effect<IssueRecord, BusinessError>;
  /** 删除 Issue */
  readonly delete: (input: Omit<DeleteIssueInput, "id">) => Effect.Effect<DeletedIssueSummary, BusinessError>;
};

/**
 * Issue 存储句柄
 * 管理整个 Issue 工作区的操作
 */
export type IssueStoreHandle = {
  /** 工作区根目录路径 */
  readonly root: string;
  /** 创建新 Issue */
  readonly create: (input: CreateIssueInput) => Effect.Effect<IssueRecord, BusinessError>;
  /** 获取指定 Issue 的操作句柄 */
  readonly issue: (id: string) => Effect.Effect<IssueDocumentHandle, BusinessError>;
  /** 列出所有 Issue */
  readonly list: () => Effect.Effect<ReadonlyArray<IssueSummary>, BusinessError>;
  /** 搜索 Issue */
  readonly search: (input: SearchIssuesInput) => Effect.Effect<ReadonlyArray<IssueSummary>, BusinessError>;
  /** 验证所有 Issue */
  readonly validateAll: () => Effect.Effect<ReadonlyArray<IssueValidationResult>, BusinessError>;
};

/**
 * Issue 存储服务
 * 用于打开和管理 Issue 存储
 */
export class IssueStore extends ServiceMap.Service<IssueStore, {
  /** 打开指定目录的 Issue 存储 */
  readonly open: (cwd: string) => Effect.Effect<IssueStoreHandle, BusinessError>;
}>()("IssueStore") {}

/**
 * Issue 工作区接口
 * 提供完整的 Issue 管理功能
 */
export type IssueWorkspace = {
  /** 工作区根目录路径 */
  readonly root: string;
  /** 创建新 Issue */
  readonly create: (input: CreateIssueInput) => Effect.Effect<IssueRecord, BusinessError>;
  /** 获取指定 Issue 的完整内容 */
  readonly get: (id: string) => Effect.Effect<IssueReadResult, BusinessError>;
  /** 列出所有 Issue */
  readonly list: () => Effect.Effect<ReadonlyArray<IssueSummary>, BusinessError>;
  /** 搜索 Issue */
  readonly search: (input: SearchIssuesInput) => Effect.Effect<ReadonlyArray<IssueSummary>, BusinessError>;
  /** 验证指定 Issue */
  readonly validate: (id: string) => Effect.Effect<IssueValidationResult, BusinessError>;
  /** 验证所有 Issue */
  readonly validateAll: () => Effect.Effect<ReadonlyArray<IssueValidationResult>, BusinessError>;
  /** 更新 Issue 元数据 */
  readonly updateMetadata: (input: UpdateIssueMetadataInput) => Effect.Effect<IssueRecord, BusinessError>;
  /** 更新 Issue 正文 */
  readonly updateBody: (input: UpdateIssueBodyInput) => Effect.Effect<IssueRecord, BusinessError>;
  /** 删除 Issue */
  readonly delete: (input: DeleteIssueInput) => Effect.Effect<DeletedIssueSummary, BusinessError>;
};

const SystemManagedReservedFields = HashSet.make("createdAt", "updatedAt", "version");
const LIST_EXCERPT_LIMIT = 150;

const deriveTitle = (body: string) =>
  Option.fromNullishOr(body.match(/^#\s+(.+)$/m)?.[1]).pipe(
    Option.map((heading) => heading.trim()),
    Option.filter((heading) => heading.length > 0),
  );

const summarizeIssueBody = (body: string) => body.replace(/\s+/g, " ").trim().slice(0, LIST_EXCERPT_LIMIT);

const toIssueSummary = (issue: IssueRecord): IssueSummary => ({
  id: issue.id,
  title: issue.title,
  createdAt: issue.createdAt,
  updatedAt: issue.updatedAt,
  version: issue.version,
  excerpt: summarizeIssueBody(issue.body),
});

const compileSearchPattern = (query: string, regex: boolean) => {
  if (!regex) {
    return {
      matches: (value: string) => value.includes(query),
    };
  }

  try {
    const compiled = new RegExp(query);

    return {
      matches: (value: string) => compiled.test(value),
    };
  } catch {
    throw BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: "Search pattern must be a valid regular expression.",
      details: {
        option: "--regex",
        query,
      },
    });
  }
};

const toBusinessError = (error: unknown): BusinessError =>
  error instanceof BusinessError
    ? error
    : BusinessError.makeUnsafe({
        code: "INTERNAL_ERROR",
        message: "Unexpected internal error.",
        details: {},
      });

const getSearchRank = (
  issue: IssueRecord,
  matches: (value: string) => boolean,
): number | null => {
  if (matches(issue.id)) {
    return 0;
  }

  if (matches(issue.title)) {
    return 1;
  }

  if (matches(issue.body)) {
    return 2;
  }

  return null;
};

const ensureExpectedVersion = Effect.fn("issue-workspace.ensureExpectedVersion")(function* (
  id: string,
  expectedVersion: number,
  actualVersion: number,
) {
  if (expectedVersion !== actualVersion) {
    return yield* BusinessError.makeUnsafe({
      code: "VERSION_MISMATCH",
      message: "Expected issue version does not match the stored version.",
      details: {
        id,
        expectedVersion,
        actualVersion,
      },
    });
  }
});

/**
 * 工作区定位器服务
 * 负责初始化和发现 Issue 工作区根目录
 */
class WorkspaceLocator extends ServiceMap.Service<WorkspaceLocator, {
  /** 初始化工作区根目录 */
  readonly initRoot: (cwd: string) => Effect.Effect<string, BusinessError>;
  /** 发现工作区根目录 */
  readonly discoverRoot: (cwd: string) => Effect.Effect<string, BusinessError>;
}>()("IssueWorkspace/WorkspaceLocator") {}

/**
 * Issue ID 编解码器服务
 * 负责 Issue ID 的验证和路径转换
 */
class IssueIdCodec extends ServiceMap.Service<IssueIdCodec, {
  /** 验证 Issue ID 格式 */
  readonly validate: (id: string) => Effect.Effect<string, BusinessError>;
  /** 将 Issue ID 转换为文件路径 */
  readonly toPath: (root: string, id: string) => Effect.Effect<string, BusinessError>;
}>()("IssueWorkspace/IssueIdCodec") {}

/**
 * Issue Markdown 编解码器服务
 * 负责 Issue 文档的解析和渲染
 */
class IssueMarkdownCodec extends ServiceMap.Service<IssueMarkdownCodec, {
  /** 解析 Markdown 内容为 Issue 记录 */
  readonly parse: (id: string, markdown: string) => IssueRecord;
  /** 将 Issue 记录渲染为 Markdown 字符串 */
  readonly render: (issue: Omit<IssueRecord, "id">) => string;
}>()("IssueWorkspace/IssueMarkdownCodec") {}

/**
 * 时钟服务
 * 提供当前时间戳
 */
class Clock extends ServiceMap.Service<Clock, {
  /** 获取当前 ISO 8601 格式时间戳 */
  readonly now: () => string;
}>()("IssueWorkspace/Clock") {}


/**
 * Issue 文档存储服务
 * 负责单个 Issue 文档的底层读写操作
 */
class IssueDocumentStore extends ServiceMap.Service<IssueDocumentStore, {
  /** 检查 Issue 文件是否存在 */
  readonly exists: (issuePath: string) => Effect.Effect<boolean>;
  /** 读取 Issue 原始 Markdown 内容 */
  readonly readMarkdown: (issuePath: string, id: string) => Effect.Effect<string, BusinessError>;
  /** 读取并解析 Issue 文档 */
  readonly read: (issuePath: string, id: string) => Effect.Effect<IssueReadResult, BusinessError>;
  /** 写入 Issue 文档（原子操作） */
  readonly write: (
    issuePath: string,
    id: string,
    issue: Omit<IssueRecord, "id">,
  ) => Effect.Effect<IssueRecord, BusinessError>;
  /** 删除 Issue 文档 */
  readonly remove: (issuePath: string, id: string) => Effect.Effect<void, BusinessError>;
}>()("IssueWorkspace/IssueDocumentStore") {}

/**
 * Issue 存储扫描器服务
 * 负责扫描工作区中的所有 Issue 文件
 */
class IssueStoreScanner extends ServiceMap.Service<IssueStoreScanner, {
  /** 列出工作区中的所有文件路径 */
  readonly listWorkspaceFiles: (root: string) => Effect.Effect<ReadonlyArray<string>, BusinessError>;
}>()("IssueWorkspace/IssueStoreScanner") {}

const WorkspaceLocatorLive = Layer.effect(WorkspaceLocator)(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    return WorkspaceLocator.of({
      initRoot: (cwd) =>
        initRoot(cwd).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
        ),
      discoverRoot: (cwd) =>
        discoverRoot(cwd).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
        ),
    });
  }),
);

const IssueIdCodecLive = Layer.effect(IssueIdCodec)(
  Effect.gen(function* () {
    const path = yield* Path.Path;

    return IssueIdCodec.of({
      validate: validateIssueId,
      toPath: (root, id) =>
        issuePathFromId(root, id).pipe(
          Effect.provideService(Path.Path, path),
        ),
    });
  }),
);

const IssueMarkdownCodecLive = Layer.succeed(IssueMarkdownCodec)({
  parse: parseIssueMarkdown,
  render: renderIssueMarkdown,
});

const ClockLive = Layer.succeed(Clock)({
  now: () => new Date().toISOString(),
});

const BaseIssueDocumentStoreLive = Layer.effect(IssueDocumentStore)(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const markdown = yield* IssueMarkdownCodec;

    const readMarkdown = Effect.fn("IssueDocumentStore.readMarkdown")(function* (issuePath: string, id: string) {
      return yield* Effect.mapError(fs.readFileString(issuePath), () =>
        BusinessError.makeUnsafe({
          code: "ISSUE_NOT_FOUND",
          message: "Issue not found.",
          details: { id },
        }),
      );
    });

    return IssueDocumentStore.of({
      exists: (issuePath) =>
        Effect.match(fs.exists(issuePath), {
          onFailure: () => false,
          onSuccess: (exists) => exists,
        }),
      read: Effect.fn("IssueDocumentStore.read")(function* (issuePath: string, id: string) {
        const content = yield* readMarkdown(issuePath, id);

        return {
          markdown: content,
          issue: markdown.parse(id, content),
        };
      }),
      readMarkdown,
      write: Effect.fn("IssueDocumentStore.write")(function* (
        issuePath: string,
        id: string,
        issue: Omit<IssueRecord, "id">,
      ) {
        const content = markdown.render(issue);
        const tempPath = `${issuePath}.${yield* Random.nextUUIDv4}.tmp`;

        yield* Effect.mapError(fs.makeDirectory(path.dirname(issuePath), { recursive: true }), (error) =>
          BusinessError.makeUnsafe({
            code: "INTERNAL_ERROR",
            message: "Failed to create issue directories.",
            details: {
              id,
              reason: error.message,
            },
          }),
        );
        yield* Effect.mapError(fs.writeFileString(tempPath, content), (error) =>
          BusinessError.makeUnsafe({
            code: "INTERNAL_ERROR",
            message: "Failed to write issue temp file.",
            details: {
              id,
              reason: error.message,
            },
          }),
        );
        yield* Effect.mapError(fs.rename(tempPath, issuePath), (error) =>
          BusinessError.makeUnsafe({
            code: "INTERNAL_ERROR",
            message: "Failed to atomically store issue.",
            details: {
              id,
              reason: error.message,
            },
          }),
        );

        return markdown.parse(id, content);
      }),
      remove: Effect.fn("IssueDocumentStore.remove")(function* (issuePath: string, id: string) {
        yield* Effect.mapError(fs.remove(issuePath), (error) =>
          BusinessError.makeUnsafe({
            code: "INTERNAL_ERROR",
            message: "Failed to delete issue.",
            details: {
              id,
              reason: error.message,
            },
          }),
        );
      }),
    });
  }),
);

const IssueDocumentStoreLive = BaseIssueDocumentStoreLive.pipe(Layer.provide(IssueMarkdownCodecLive));

const IssueStoreScannerLive = Layer.effect(IssueStoreScanner)(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    function listWorkspaceFiles(directory: string): Effect.Effect<Array<string>, BusinessError> {
      return Effect.gen(function* () {
        const entries = yield* Effect.mapError(fs.readDirectory(directory), (error) =>
          BusinessError.makeUnsafe({
            code: "INTERNAL_ERROR",
            message: "Failed to scan issue workspace.",
            details: {
              root: directory,
              reason: error.message,
            },
          }),
        );

        const collected = yield* Effect.forEach(
          entries,
          Effect.fn("IssueStoreScanner.listWorkspaceFiles.scanEntry")(function* (entry: string) {
            const entryPath = path.isAbsolute(entry) ? entry : path.join(directory, entry);
            const stats = yield* Effect.mapError(fs.stat(entryPath), (error) =>
              BusinessError.makeUnsafe({
                code: "INTERNAL_ERROR",
                message: "Failed to inspect issue workspace entry.",
                details: {
                  path: entryPath,
                  reason: error.message,
                },
              }),
            );

            if (stats.type === "Directory") {
              return yield* listWorkspaceFiles(entryPath);
            }

            if (stats.type === "File") {
              return [entryPath];
            }

            return [];
          }),
        );

        return collected.flat();
      }).pipe(Effect.withSpan("IssueStoreScanner.listWorkspaceFiles"));
    }

    return IssueStoreScanner.of({
      listWorkspaceFiles,
    });
  }),
);

const IssueWorkspaceInternalLive = Layer.mergeAll(
  WorkspaceLocatorLive,
  IssueIdCodecLive,
  IssueMarkdownCodecLive,
  ClockLive,
  IssueDocumentStoreLive,
  IssueStoreScannerLive,
);

const IssueWorkspaceLive = IssueWorkspaceInternalLive.pipe(Layer.provide(BunServices.layer));
const IssueWorkspaceRuntimeLive = Layer.mergeAll(IssueWorkspaceLive, BunServices.layer);

const readIssue = (
  root: string,
  id: string,
  issueIdCodec: ServiceMap.Service.Shape<typeof IssueIdCodec>,
  documentStore: ServiceMap.Service.Shape<typeof IssueDocumentStore>,
) =>
  Effect.gen(function* () {
    const normalizedId = yield* issueIdCodec.validate(id);
    const issuePath = yield* issueIdCodec.toPath(root, normalizedId);
    const issue = yield* documentStore.read(issuePath, normalizedId);

    return {
      normalizedId,
      issuePath,
      ...issue,
    };
  }).pipe(Effect.withSpan("issue-workspace.readIssue"));

const validateWorkspaceFile = (
  root: string,
  issuePath: string,
  issueIdCodec: ServiceMap.Service.Shape<typeof IssueIdCodec>,
  documentStore: ServiceMap.Service.Shape<typeof IssueDocumentStore>,
  path: Path.Path,
) =>
  Effect.gen(function* () {
    const relativePath = path.relative(root, issuePath);
    const normalizedRelativePath = relativePath.split(path.sep).join("/");

    if (path.extname(issuePath) !== ".md") {
      return {
        id: normalizedRelativePath,
        path: issuePath,
        valid: false,
        problems: [
          {
            code: "INVALID_ISSUE_ID",
            message: "Issue path does not map to a valid Markdown issue document.",
            details: {
              path: issuePath,
            },
          },
        ],
      } satisfies IssueValidationResult;
    }

    const derivedId = normalizedRelativePath.slice(0, -".md".length);
    const normalizedId = yield* Effect.match(issueIdCodec.validate(derivedId), {
      onFailure: () => null,
      onSuccess: (value) => value,
    });

    if (!normalizedId) {
      return {
        id: derivedId,
        path: issuePath,
        valid: false,
        problems: [
          {
            code: "INVALID_ISSUE_ID",
            message: "Issue path does not map to a valid issue ID.",
            details: {
              id: derivedId,
              path: issuePath,
            },
          },
        ],
      } satisfies IssueValidationResult;
    }

    const markdown = yield* documentStore.readMarkdown(issuePath, normalizedId);
    return validateIssueDocument(normalizedId, issuePath, markdown);
  }).pipe(Effect.withSpan("issue-workspace.validateWorkspaceFile"));

const makeIssueDocumentHandle = (
  workspace: IssueWorkspace,
  id: string,
): Effect.Effect<IssueDocumentHandle, BusinessError> =>
  Effect.gen(function* () {
    const normalizedId = yield* validateIssueId(id);

    return {
      id: normalizedId,
      read: () => workspace.get(normalizedId),
      readMarkdown: () => Effect.map(workspace.get(normalizedId), ({ markdown }) => markdown),
      validate: () => workspace.validate(normalizedId),
      updateMetadata: (input) =>
        workspace.updateMetadata({
          id: normalizedId,
          ...input,
        }),
      updateBody: (input) =>
        workspace.updateBody({
          id: normalizedId,
          ...input,
        }),
      delete: (input) =>
        workspace.delete({
          id: normalizedId,
          ...input,
        }),
    } satisfies IssueDocumentHandle;
  }).pipe(Effect.withSpan("issue-workspace.makeIssueDocumentHandle"));

export const openIssueWorkspace = (cwd: string): Effect.Effect<IssueWorkspace, BusinessError> =>
  Effect.gen(function* () {
    const locator = yield* WorkspaceLocator;
    const issueIdCodec = yield* IssueIdCodec;
    const clock = yield* Clock;
    const documentStore = yield* IssueDocumentStore;
    const storeScanner = yield* IssueStoreScanner;
    const path = yield* Path.Path;
    const root = yield* locator.discoverRoot(cwd);

    return {
      root,
      create: Effect.fn("IssueWorkspace.create")(function* (input: CreateIssueInput) {
        const normalizedId = yield* issueIdCodec.validate(input.id);
        const issuePath = yield* issueIdCodec.toPath(root, normalizedId);
        const exists = yield* documentStore.exists(issuePath);

        if (exists) {
          return yield* BusinessError.makeUnsafe({
            code: "ISSUE_ALREADY_EXISTS",
            message: "Issue already exists.",
            details: { id: normalizedId },
          });
        }

        const explicitTitle =
          typeof input.metadata.title === "string" && input.metadata.title.trim().length > 0
            ? Option.some(input.metadata.title.trim())
            : Option.none();
        const titleOption = Option.orElse(explicitTitle, () => deriveTitle(input.body));
        const title = Option.isSome(titleOption) ? titleOption.value : "";

        if (!title) {
          return yield* BusinessError.makeUnsafe({
            code: "MISSING_TITLE",
            message: "Issue title is required and could not be derived from the body.",
            details: { id: normalizedId },
          });
        }

        const {
          title: _title,
          createdAt: _createdAt,
          updatedAt: _updatedAt,
          version: _version,
          ...metadata
        } = input.metadata;
        const timestamp = clock.now();

        return yield* documentStore.write(issuePath, normalizedId, {
          title,
          createdAt: timestamp,
          updatedAt: timestamp,
          version: 1,
          metadata,
          body: input.body,
        });
      }),
      get: (id) => readIssue(root, id, issueIdCodec, documentStore),
      list: Effect.fn("IssueWorkspace.list")(function* () {
        const issuePaths = yield* storeScanner.listWorkspaceFiles(root);
        const issues = yield* Effect.forEach(
          issuePaths,
          Effect.fn("IssueWorkspace.list.readSummary")(function* (issuePath: string) {
            if (path.extname(issuePath) !== ".md") {
              return null;
            }

            const relativePath = path.relative(root, issuePath);
            const derivedId = relativePath.slice(0, -".md".length).split(path.sep).join("/");
            const normalizedId = yield* issueIdCodec.validate(derivedId);
            const { issue } = yield* documentStore.read(issuePath, normalizedId);

            return toIssueSummary(issue);
          }),
        );

        return issues.filter((issue): issue is IssueSummary => issue !== null).toSorted((left, right) => {
          if (left.updatedAt !== right.updatedAt) {
            return right.updatedAt.localeCompare(left.updatedAt);
          }

          return left.id.localeCompare(right.id);
        });
      }),
      search: Effect.fn("IssueWorkspace.search")(function* (input: SearchIssuesInput) {
        const { matches } = yield* Effect.try({
          try: () => compileSearchPattern(input.query, input.regex),
          catch: toBusinessError,
        });
        const listedIssues = yield* storeScanner.listWorkspaceFiles(root);
        const matchesByRank = yield* Effect.forEach(
          listedIssues,
          Effect.fn("IssueWorkspace.search.rankMatch")(function* (issuePath: string) {
            if (path.extname(issuePath) !== ".md") {
              return null;
            }

            const relativePath = path.relative(root, issuePath);
            const derivedId = relativePath.slice(0, -".md".length).split(path.sep).join("/");
            const normalizedId = yield* issueIdCodec.validate(derivedId);
            const { issue } = yield* documentStore.read(issuePath, normalizedId);
            const rank = getSearchRank(issue, matches);

            if (rank === null) {
              return null;
            }

            return {
              rank,
              summary: toIssueSummary(issue),
            };
          }),
        );

        return matchesByRank
          .filter((entry): entry is { readonly rank: number; readonly summary: IssueSummary } => entry !== null)
          .toSorted((left, right) => {
            if (left.rank !== right.rank) {
              return left.rank - right.rank;
            }

            if (left.summary.updatedAt !== right.summary.updatedAt) {
              return right.summary.updatedAt.localeCompare(left.summary.updatedAt);
            }

            return left.summary.id.localeCompare(right.summary.id);
          })
          .slice(0, input.limit)
          .map((entry) => entry.summary);
      }),
      validate: Effect.fn("IssueWorkspace.validate")(function* (id: string) {
        const normalizedId = yield* issueIdCodec.validate(id);
        const issuePath = yield* issueIdCodec.toPath(root, normalizedId);
        const markdown = yield* documentStore.readMarkdown(issuePath, normalizedId);

        return validateIssueDocument(normalizedId, issuePath, markdown);
      }),
      validateAll: Effect.fn("IssueWorkspace.validateAll")(function* () {
        const workspaceFiles = yield* storeScanner.listWorkspaceFiles(root);
        const sortedPaths = [...workspaceFiles].sort((left, right) => left.localeCompare(right));

        return yield* Effect.forEach(sortedPaths, (issuePath) =>
          validateWorkspaceFile(root, issuePath, issueIdCodec, documentStore, path),
        );
      }),
      updateMetadata: Effect.fn("IssueWorkspace.updateMetadata")(function* (input: UpdateIssueMetadataInput) {
        const { normalizedId, issuePath, issue } = yield* readIssue(root, input.id, issueIdCodec, documentStore);
        yield* ensureExpectedVersion(normalizedId, input.expectedVersion, issue.version);

        for (const key of input.unsetFields) {
          if (HashSet.has(RESERVED_FIELDS, key)) {
            return yield* BusinessError.makeUnsafe({
              code: "INVALID_METADATA_UPDATE_ON_RESERVED_FIELDS",
              message: "Reserved fields cannot be removed through metadata updates.",
              details: {
                id: normalizedId,
                field: key,
              },
            });
          }
        }

        for (const [key, value] of Object.entries(input.setFields)) {
          if (HashSet.has(SystemManagedReservedFields, key)) {
            return yield* BusinessError.makeUnsafe({
              code: "INVALID_METADATA_UPDATE_ON_RESERVED_FIELDS",
              message: "System-managed reserved fields cannot be rewritten through metadata updates.",
              details: {
                id: normalizedId,
                field: key,
              },
            });
          }

          if (key === "title" && (typeof value !== "string" || value.trim().length === 0)) {
            return yield* BusinessError.makeUnsafe({
              code: "INVALID_METADATA_UPDATE_ON_RESERVED_FIELDS",
              message: "Title updates must provide a non-empty string.",
              details: {
                id: normalizedId,
                field: key,
              },
            });
          }
        }

        const nextMetadata = { ...issue.metadata, ...input.setFields };
        for (const key of input.unsetFields) {
          delete nextMetadata[key];
        }

        const title =
          typeof input.setFields.title === "string" && input.setFields.title.trim().length > 0
            ? input.setFields.title.trim()
            : issue.title;
        if ("title" in nextMetadata) {
          delete nextMetadata.title;
        }

        return yield* documentStore.write(issuePath, normalizedId, {
          title,
          createdAt: issue.createdAt,
          updatedAt: clock.now(),
          version: issue.version + 1,
          metadata: nextMetadata,
          body: issue.body,
        });
      }),
      updateBody: Effect.fn("IssueWorkspace.updateBody")(function* (input: UpdateIssueBodyInput) {
        const { normalizedId, issuePath, issue } = yield* readIssue(root, input.id, issueIdCodec, documentStore);
        yield* ensureExpectedVersion(normalizedId, input.expectedVersion, issue.version);

        return yield* documentStore.write(issuePath, normalizedId, {
          title: issue.title,
          createdAt: issue.createdAt,
          updatedAt: clock.now(),
          version: issue.version + 1,
          metadata: issue.metadata,
          body: input.body,
        });
      }),
      delete: Effect.fn("IssueWorkspace.delete")(function* (input: DeleteIssueInput) {
        const { normalizedId, issuePath, issue } = yield* readIssue(root, input.id, issueIdCodec, documentStore);
        yield* ensureExpectedVersion(normalizedId, input.expectedVersion, issue.version);
        yield* documentStore.remove(issuePath, normalizedId);

        return {
          id: issue.id,
          title: issue.title,
          createdAt: issue.createdAt,
          updatedAt: issue.updatedAt,
          version: issue.version,
          metadata: issue.metadata,
          deletedAt: clock.now(),
        };
      }),
    } satisfies IssueWorkspace;
  }).pipe(
    Effect.withSpan("issue-workspace.openIssueWorkspace"),
    Effect.provide(IssueWorkspaceRuntimeLive),
  );

export const openIssueStore = (cwd: string): Effect.Effect<IssueStoreHandle, BusinessError> =>
  Effect.gen(function* () {
    const workspace = yield* openIssueWorkspace(cwd);

    return {
      root: workspace.root,
      create: workspace.create,
      issue: (id) => makeIssueDocumentHandle(workspace, id),
      list: workspace.list,
      search: workspace.search,
      validateAll: workspace.validateAll,
    } satisfies IssueStoreHandle;
  }).pipe(Effect.withSpan("issue-workspace.openIssueStore"));

export const IssueStoreLive = Layer.succeed(IssueStore)({
  open: openIssueStore,
});

export const initializeIssueWorkspace = (cwd: string) =>
  Effect.gen(function* () {
    const locator = yield* WorkspaceLocator;

    return yield* locator.initRoot(cwd);
  }).pipe(
    Effect.withSpan("issue-workspace.initializeIssueWorkspace"),
    Effect.provide(IssueWorkspaceRuntimeLive),
  );
