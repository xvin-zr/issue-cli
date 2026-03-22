import * as HashSet from "effect/HashSet";
import { Result, Schema } from "effect";
import { BusinessError } from "./result.ts";
import { JsonObjectSchema, decodeJsonString, encodeJsonString } from "./schema-json.ts";

export const RESERVED_FIELDS = HashSet.make("title", "createdAt", "updatedAt", "version");

const SAFE_FRONTMATTER_STRING_PATTERN = /^[A-Za-z0-9 _./:-]+$/;
const JSON_LITERAL_PATTERN = /^(?:null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/;

export const IssueMetadataSchema = JsonObjectSchema;

export const IssueSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  version: Schema.Number,
  metadata: IssueMetadataSchema,
  body: Schema.String,
});

type EncodedIssue = Omit<typeof IssueSchema.Type, "id">;

const FrontmatterSchema = Schema.Struct({
  title: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  version: Schema.Number,
});

const serializeScalar = (value: Schema.Json): string => {
  if (typeof value === "string") {
    return SAFE_FRONTMATTER_STRING_PATTERN.test(value) ? value : encodeJsonString(Schema.String, value);
  }

  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return String(value);
  }

  return encodeJsonString(Schema.Json, Schema.decodeUnknownSync(Schema.Json)(value));
};

const parseScalar = (rawValue: string): Schema.Json => {
  if (
    rawValue.startsWith("{") ||
    rawValue.startsWith("[") ||
    rawValue.startsWith('"') ||
    JSON_LITERAL_PATTERN.test(rawValue)
  ) {
    return decodeJsonString(Schema.Json, rawValue);
  }

  return rawValue;
};

export const renderIssueMarkdown = (issue: EncodedIssue) => {
  const frontmatterEntries: Array<[string, Schema.Json]> = [
    ["title", issue.title],
    ["createdAt", issue.createdAt],
    ["updatedAt", issue.updatedAt],
    ["version", issue.version],
    ...Object.entries(issue.metadata),
  ];
  const frontmatter = frontmatterEntries.map(([key, value]) => `${key}: ${serializeScalar(value)}`).join("\n");

  return `---\n${frontmatter}\n---\n${issue.body}`;
};

const parseFrontmatterLine = (line: string) => {
  const separatorIndex = line.indexOf(":");
  if (separatorIndex <= 0) {
    return Result.fail(
      BusinessError.makeUnsafe({
        code: "INTERNAL_ERROR",
        message: "Stored issue frontmatter is invalid.",
        details: { line },
      }),
    );
  }

  const key = line.slice(0, separatorIndex).trim();
  const value = line.slice(separatorIndex + 1).trim();
  try {
    return Result.succeed([key, parseScalar(value)] as const);
  } catch {
    return Result.fail(
      BusinessError.makeUnsafe({
        code: "INTERNAL_ERROR",
        message: "Stored issue frontmatter is invalid.",
        details: { line },
      }),
    );
  }
};

export const parseIssueMarkdown = (id: string, markdown: string) => {
  const match = markdown.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    throw BusinessError.makeUnsafe({
      code: "INTERNAL_ERROR",
      message: "Stored issue markdown is invalid.",
      details: { id },
    });
  }

  const [, frontmatterBlock = "", body = ""] = match;
  const entries = frontmatterBlock
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map(parseFrontmatterLine);

  for (const entry of entries) {
    if (Result.isFailure(entry)) {
      throw entry.failure;
    }
  }

  const frontmatter = Object.fromEntries(
    entries.map((entry) => (Result.isSuccess(entry) ? entry.success : [])),
  );
  let parsed: typeof FrontmatterSchema.Type;
  try {
    parsed = Schema.decodeUnknownSync(FrontmatterSchema)(frontmatter);
  } catch {
    throw BusinessError.makeUnsafe({
      code: "INTERNAL_ERROR",
      message: "Stored issue markdown is invalid.",
      details: { id },
    });
  }

  const { title, createdAt, updatedAt, version, ...metadata } = frontmatter;
  try {
    return Schema.decodeUnknownSync(IssueSchema)({
      id,
      title: parsed.title,
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      version: parsed.version,
      metadata: Schema.decodeUnknownSync(IssueMetadataSchema)(
        Object.fromEntries(
          Object.entries(metadata).filter(([key]) => !HashSet.has(RESERVED_FIELDS, key)),
        ),
      ),
      body,
    });
  } catch {
    throw BusinessError.makeUnsafe({
      code: "INTERNAL_ERROR",
      message: "Stored issue markdown is invalid.",
      details: { id },
    });
  }
};
