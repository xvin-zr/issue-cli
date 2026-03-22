import { Schema } from "effect";
import { ErrorCodeSchema } from "./result.ts";
import { JsonObjectSchema, decodeJsonString } from "./schema-json.ts";

const JSON_LITERAL_PATTERN = /^(?:null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/;

export const IssueTimestampSchema = Schema.String.check(
  Schema.isPattern(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/,
    { expected: "an ISO 8601 timestamp" },
  ),
);

export const ValidationProblemSchema = Schema.Struct({
  code: ErrorCodeSchema,
  message: Schema.String,
  details: JsonObjectSchema,
});

export const IssueValidationResultSchema = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  valid: Schema.Boolean,
  problems: Schema.Array(ValidationProblemSchema),
});

export type ValidationProblem = typeof ValidationProblemSchema.Type;
export type IssueValidationResult = typeof IssueValidationResultSchema.Type;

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

const buildProblem = (
  code: typeof ErrorCodeSchema.Type,
  message: string,
  details: typeof JsonObjectSchema.Type,
): ValidationProblem => ({
  code,
  message,
  details,
});

const isTimestampValid = (value: unknown): value is string => {
  if (typeof value !== "string") {
    return false;
  }

  try {
    Schema.decodeUnknownSync(IssueTimestampSchema)(value);
    return !Number.isNaN(Date.parse(value));
  } catch {
    return false;
  }
};

export const validateIssueDocument = (
  id: string,
  issuePath: string,
  markdown: string,
): IssueValidationResult => {
  const documentMatch = markdown.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!documentMatch) {
    return {
      id,
      path: issuePath,
      valid: false,
      problems: [
        buildProblem("INVALID_FRONTMATTER", "Stored issue markdown must include parseable frontmatter.", {
          id,
          path: issuePath,
        }),
      ],
    };
  }

  const [, frontmatterBlock = ""] = documentMatch;
  const frontmatter: Record<string, Schema.Json> = {};

  for (const line of frontmatterBlock.split("\n").filter((entry) => entry.trim().length > 0)) {
    const separatorIndex = line.indexOf(":");
    if (separatorIndex <= 0) {
      return {
        id,
        path: issuePath,
        valid: false,
        problems: [
          buildProblem("INVALID_FRONTMATTER", "Stored issue frontmatter is invalid.", {
            id,
            path: issuePath,
            line,
          }),
        ],
      };
    }

    const key = line.slice(0, separatorIndex).trim();
    const rawValue = line.slice(separatorIndex + 1).trim();

    try {
      frontmatter[key] = parseScalar(rawValue);
    } catch {
      return {
        id,
        path: issuePath,
        valid: false,
        problems: [
          buildProblem("INVALID_FRONTMATTER", "Stored issue frontmatter is invalid.", {
            id,
            path: issuePath,
            line,
          }),
        ],
      };
    }
  }

  const problems: Array<ValidationProblem> = [];
  const title = frontmatter.title;
  if (typeof title !== "string" || title.trim().length === 0) {
    problems.push(
      buildProblem("MISSING_TITLE", "Issue title is required.", {
        id,
        path: issuePath,
        field: "title",
      }),
    );
  }

  for (const field of ["createdAt", "updatedAt"] as const) {
    if (!(field in frontmatter)) {
      problems.push(
        buildProblem("MISSING_REQUIRED_FIELD", `Reserved field '${field}' is required.`, {
          id,
          path: issuePath,
          field,
        }),
      );
      continue;
    }

    if (!isTimestampValid(frontmatter[field])) {
      problems.push(
        buildProblem("INVALID_TIMESTAMP", `Reserved field '${field}' must be a valid ISO 8601 timestamp.`, {
          id,
          path: issuePath,
          field,
          value: frontmatter[field] ?? null,
        }),
      );
    }
  }

  if (!("version" in frontmatter)) {
    problems.push(
      buildProblem("MISSING_REQUIRED_FIELD", "Reserved field 'version' is required.", {
        id,
        path: issuePath,
        field: "version",
      }),
    );
  } else if (
    typeof frontmatter.version !== "number" ||
    !Number.isInteger(frontmatter.version) ||
    frontmatter.version <= 0
  ) {
    problems.push(
      buildProblem("INVALID_VERSION", "Reserved field 'version' must be a positive integer.", {
        id,
        path: issuePath,
        field: "version",
        value: frontmatter.version ?? null,
      }),
    );
  }

  return {
    id,
    path: issuePath,
    valid: problems.length === 0,
    problems,
  };
};
