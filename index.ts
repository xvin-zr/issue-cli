import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Option, Schema } from "effect";
import { Argument, CliError, Command, Flag } from "effect/unstable/cli";
import {
  createIssue,
  deleteIssue,
  DeleteIssueResultSchema,
  getIssue,
  initWorkspace,
  IssueResultSchema,
  ListIssuesResultSchema,
  listIssues,
  SearchIssuesResultSchema,
  searchIssues,
  validateAllIssues,
  validateIssueById,
  ValidateIssuesResultSchema,
  updateIssueBody,
  updateIssueMetadata,
  WorkspaceRootResultSchema,
} from "./src/issue-service.ts";
import { BusinessError, formatErrorEnvelope, formatSuccessEnvelope } from "./src/result.ts";
import { JsonObjectSchema, decodeJsonString } from "./src/schema-json.ts";

const MetadataSchema = JsonObjectSchema;

const readStdin = async () => {
  const chunks: Array<Uint8Array> = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }

  return Buffer.concat(chunks).toString("utf8");
};

const parseVersionArgument = Effect.fn("cli.parseVersionArgument")(function* (
  option: string,
  value: string | undefined,
) {
  if (!value) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: `Expected a version after ${option}.`,
      details: {
        option,
      },
    });
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: `${option} must be a positive integer.`,
      details: {
        option,
        value: value ?? null,
      },
    });
  }

  return parsed;
});

const requireIssueId = Effect.fn("cli.requireIssueId")(function* (
  command: string,
  value: Option.Option<string>,
) {
  if (Option.isNone(value)) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: "Expected an issue ID.",
      details: {
        command,
      },
    });
  }

  return value.value;
});

const requireSearchQuery = Effect.fn("cli.requireSearchQuery")(function* (value: Option.Option<string>) {
  if (Option.isNone(value)) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: "Expected a search query.",
      details: {
        command: "search",
      },
    });
  }

  return value.value;
});

const parseOptionalVersionFlag = Effect.fn("cli.parseOptionalVersionFlag")(function* (
  option: string,
  value: Option.Option<string>,
) {
  if (Option.isNone(value)) {
    return undefined;
  }

  return yield* parseVersionArgument(option, value.value);
});

const parseCliMetadataValue = (rawValue: string): Schema.Json => {
  try {
    return decodeJsonString(Schema.Json, rawValue);
  } catch {
    return rawValue;
  }
};

const readBodyFromFile = Effect.fn("cli.readBodyFromFile")(function* (path: string) {
  return yield* Effect.tryPromise({
    try: () => Bun.file(path).text(),
    catch: (error) =>
      BusinessError.makeUnsafe({
        code: "INVALID_ARGUMENT",
        message: "Could not read body file.",
        details: {
          path,
          reason: error instanceof Error ? error.message : String(error),
        },
      }),
  });
});

const parseCreateOptions = Effect.fn("cli.parseCreateOptions")(function* (config: {
  readonly meta: Option.Option<string>;
  readonly file: Option.Option<string>;
}) {
  const metadata = yield* Option.match(config.meta, {
    onNone: () => Effect.succeed<typeof MetadataSchema.Type>({}),
    onSome: (metadataText) =>
      Effect.try({
        try: () => decodeJsonString(MetadataSchema, metadataText),
        catch: () =>
          BusinessError.makeUnsafe({
            code: "INVALID_ARGUMENT",
            message: "Metadata must be a JSON object.",
            details: {
              option: "--meta",
            },
          }),
      }),
  });

  const body = yield* Option.match(config.file, {
    onNone: () => Effect.tryPromise(() => readStdin()),
    onSome: (path) => readBodyFromFile(path),
  });

  return {
    metadata,
    body,
  };
});

const parseSearchOptions = Effect.fn("cli.parseSearchOptions")(function* (config: {
  readonly regex: boolean;
  readonly limit: Option.Option<string>;
}) {
  return {
    regex: config.regex,
    limit: yield* parseOptionalVersionFlag("--limit", config.limit),
  };
});

const parseUpdateMetaOptions = Effect.fn("cli.parseUpdateMetaOptions")(function* (config: {
  readonly expectVersion: Option.Option<string>;
  readonly set: ReadonlyArray<string>;
  readonly unset: ReadonlyArray<string>;
}) {
  const expectedVersion = yield* parseOptionalVersionFlag("--expect-version", config.expectVersion);
  if (expectedVersion === undefined) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: "update-meta requires --expect-version.",
      details: {
        command: "update-meta",
      },
    });
  }

  const setFields: Record<string, Schema.Json> = {};
  for (const operation of config.set) {
    const separatorIndex = operation.indexOf("=");
    if (separatorIndex <= 0) {
      return yield* BusinessError.makeUnsafe({
        code: "INVALID_ARGUMENT",
        message: "Expected KEY=VALUE after --set.",
        details: {
          option: "--set",
          value: operation,
        },
      });
    }

    const key = operation.slice(0, separatorIndex).trim();
    const rawValue = operation.slice(separatorIndex + 1).trim();
    if (key.length === 0 || rawValue.length === 0) {
      return yield* BusinessError.makeUnsafe({
        code: "INVALID_ARGUMENT",
        message: "Expected KEY=VALUE after --set.",
        details: {
          option: "--set",
          value: operation,
        },
      });
    }

    setFields[key] = parseCliMetadataValue(rawValue);
  }

  return {
    expectedVersion,
    setFields,
    unsetFields: Array.from(config.unset),
  };
});

const parseUpdateBodyOptions = Effect.fn("cli.parseUpdateBodyOptions")(function* (config: {
  readonly expectVersion: Option.Option<string>;
  readonly stdin: boolean;
  readonly file: Option.Option<string>;
}) {
  const expectedVersion = yield* parseOptionalVersionFlag("--expect-version", config.expectVersion);
  if (expectedVersion === undefined) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: "update-body requires --expect-version.",
      details: {
        command: "update-body",
      },
    });
  }

  if (!config.stdin && Option.isNone(config.file)) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: "update-body requires one of --stdin or --file.",
      details: {
        command: "update-body",
      },
    });
  }

  const body = yield* Option.match(config.file, {
    onNone: () => Effect.tryPromise(() => readStdin()),
    onSome: (path) => readBodyFromFile(path),
  });

  return {
    expectedVersion,
    body,
  };
});

const parseDeleteOptions = Effect.fn("cli.parseDeleteOptions")(function* (config: {
  readonly expectVersion: Option.Option<string>;
  readonly yes: boolean;
}) {
  const expectedVersion = yield* parseOptionalVersionFlag("--expect-version", config.expectVersion);
  if (expectedVersion === undefined) {
    return yield* BusinessError.makeUnsafe({
      code: "INVALID_ARGUMENT",
      message: "delete requires --expect-version.",
      details: {
        command: "delete",
      },
    });
  }

  if (!config.yes) {
    return yield* BusinessError.makeUnsafe({
      code: "DELETE_CONFIRMATION_REQUIRED",
      message: "Delete requires --yes in non-interactive usage.",
      details: {},
    });
  }

  return {
    expectedVersion,
  };
});

const initCommand = Command.make("init", {}, () =>
  Effect.gen(function* () {
    const result = yield* initWorkspace(process.cwd());
    console.log(formatSuccessEnvelope(WorkspaceRootResultSchema, result));
  }));

const createCommand = Command.make(
  "create",
  {
    id: Argument.string("id").pipe(Argument.optional),
    meta: Flag.string("meta").pipe(Flag.optional),
    file: Flag.string("file").pipe(Flag.optional),
  },
  (config) =>
    Effect.gen(function* () {
      const issueId = yield* requireIssueId("create", config.id);
      const { metadata, body } = yield* parseCreateOptions(config);
      const result = yield* createIssue(process.cwd(), issueId, metadata, body);
      console.log(formatSuccessEnvelope(IssueResultSchema, result));
    }),
);

const getCommand = Command.make(
  "get",
  {
    id: Argument.string("id").pipe(Argument.optional),
    format: Flag.string("format").pipe(Flag.withDefault("json")),
  },
  (config) =>
    Effect.gen(function* () {
      const issueId = yield* requireIssueId("get", config.id);
      const result = yield* getIssue(process.cwd(), issueId);

      if (config.format === "markdown") {
        process.stdout.write(result.markdown);
        return;
      }

      if (config.format !== "json") {
        return yield* BusinessError.makeUnsafe({
          code: "UNSUPPORTED_FORMAT",
          message: "Unsupported output format.",
          details: {
            format: config.format,
          },
        });
      }

      console.log(
        formatSuccessEnvelope(IssueResultSchema, {
          issue: result.issue,
          root: result.root,
        }),
      );
    }),
);

const listCommand = Command.make(
  "list",
  {
    format: Flag.string("format").pipe(Flag.withDefault("json")),
  },
  (config) =>
    Effect.gen(function* () {
      const result = yield* listIssues(process.cwd());

      if (config.format === "text") {
        process.stdout.write(
          result.issues
            .map((issue) => `${issue.id} | ${issue.title} | v${issue.version} | ${issue.updatedAt}\n${issue.excerpt}`)
            .join("\n\n"),
        );
        return;
      }

      if (config.format !== "json") {
        return yield* BusinessError.makeUnsafe({
          code: "UNSUPPORTED_FORMAT",
          message: "Unsupported output format.",
          details: {
            format: config.format,
          },
        });
      }

      console.log(formatSuccessEnvelope(ListIssuesResultSchema, result));
    }),
);

const searchCommand = Command.make(
  "search",
  {
    query: Argument.string("query").pipe(Argument.optional),
    regex: Flag.boolean("regex").pipe(Flag.withDefault(false)),
    limit: Flag.string("limit").pipe(Flag.optional),
  },
  (config) =>
    Effect.gen(function* () {
      const query = yield* requireSearchQuery(config.query);
      const options = yield* parseSearchOptions(config);
      const result = yield* searchIssues(process.cwd(), query, options);
      console.log(formatSuccessEnvelope(SearchIssuesResultSchema, result));
    }),
);

const validateCommand = Command.make(
  "validate",
  {
    id: Argument.string("id").pipe(Argument.optional),
    all: Flag.boolean("all").pipe(Flag.withDefault(false)),
  },
  (config) =>
    Effect.gen(function* () {
      if (config.all && Option.isSome(config.id)) {
        return yield* BusinessError.makeUnsafe({
          code: "INVALID_ARGUMENT",
          message: "validate --all does not accept an issue ID.",
          details: {
            command: "validate",
          },
        });
      }

      if (!config.all && Option.isNone(config.id)) {
        return yield* BusinessError.makeUnsafe({
          code: "INVALID_ARGUMENT",
          message: "validate requires either an issue ID or --all.",
          details: {
            command: "validate",
          },
        });
      }

      const result = config.all
        ? yield* validateAllIssues(process.cwd())
        : yield* Option.match(config.id, {
            onNone: () =>
              BusinessError.makeUnsafe({
                code: "INVALID_ARGUMENT",
                message: "validate requires either an issue ID or --all.",
                details: {
                  command: "validate",
                },
              }),
            onSome: (issueId) => validateIssueById(process.cwd(), issueId),
          });

      if (result.issues.some((issue) => !issue.valid)) {
        return yield* BusinessError.makeUnsafe({
          code: "VALIDATION_FAILED",
          message: result.target === "all" ? "Issue workspace validation failed." : "Issue validation failed.",
          details: result,
        });
      }

      console.log(formatSuccessEnvelope(ValidateIssuesResultSchema, result));
    }),
);

const updateMetaCommand = Command.make(
  "update-meta",
  {
    id: Argument.string("id").pipe(Argument.optional),
    expectVersion: Flag.string("expect-version").pipe(Flag.optional),
    set: Flag.string("set").pipe(Flag.atLeast(0)),
    unset: Flag.string("unset").pipe(Flag.atLeast(0)),
  },
  (config) =>
    Effect.gen(function* () {
      const issueId = yield* requireIssueId("update-meta", config.id);
      const { expectedVersion, setFields, unsetFields } = yield* parseUpdateMetaOptions(config);
      const result = yield* updateIssueMetadata(process.cwd(), issueId, expectedVersion, setFields, unsetFields);
      console.log(formatSuccessEnvelope(IssueResultSchema, result));
    }),
);

const updateBodyCommand = Command.make(
  "update-body",
  {
    id: Argument.string("id").pipe(Argument.optional),
    expectVersion: Flag.string("expect-version").pipe(Flag.optional),
    stdin: Flag.boolean("stdin").pipe(Flag.withDefault(false)),
    file: Flag.string("file").pipe(Flag.optional),
  },
  (config) =>
    Effect.gen(function* () {
      const issueId = yield* requireIssueId("update-body", config.id);
      const { expectedVersion, body } = yield* parseUpdateBodyOptions(config);
      const result = yield* updateIssueBody(process.cwd(), issueId, expectedVersion, body);
      console.log(formatSuccessEnvelope(IssueResultSchema, result));
    }),
);

const deleteCommand = Command.make(
  "delete",
  {
    id: Argument.string("id").pipe(Argument.optional),
    expectVersion: Flag.string("expect-version").pipe(Flag.optional),
    yes: Flag.boolean("yes").pipe(Flag.withDefault(false)),
  },
  (config) =>
    Effect.gen(function* () {
      const issueId = yield* requireIssueId("delete", config.id);
      const { expectedVersion } = yield* parseDeleteOptions(config);
      const result = yield* deleteIssue(process.cwd(), issueId, expectedVersion);
      console.log(formatSuccessEnvelope(DeleteIssueResultSchema, result));
    }),
);

const cli = Command.make("my-issue").pipe(
  Command.withSubcommands([
    initCommand,
    createCommand,
    getCommand,
    listCommand,
    searchCommand,
    validateCommand,
    updateMetaCommand,
    updateBodyCommand,
    deleteCommand,
  ]),
);

const main = Command.runWith(cli, { version: "0.0.0" })(Bun.argv.slice(2)).pipe(Effect.withSpan("cli.main"));

const program = Effect.match(main, {
  onFailure: (error) => {
    if (CliError.isCliError(error)) {
      process.exit(error._tag === "ShowHelp" && error.errors.length === 0 ? 0 : 1);
    }

    const handledError =
      error instanceof BusinessError
        ? error
        : BusinessError.makeUnsafe({
            code: "INTERNAL_ERROR",
            message: "Unexpected internal error.",
            details: {
              reason: error instanceof Error ? error.message : String(error),
            },
          });
    console.log(formatErrorEnvelope(handledError));
    process.exit(1);
  },
  onSuccess: () => undefined,
});

Effect.runPromise(program.pipe(Effect.provide(BunServices.layer))).catch((error: unknown) => {
  const unknown = BusinessError.makeUnsafe({
    code: "INTERNAL_ERROR",
    message: "Unexpected internal error.",
    details: {
      reason: error instanceof Error ? error.message : String(error),
    },
  });
  console.log(formatErrorEnvelope(unknown));
  process.exit(1);
});
