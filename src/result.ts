import { Schema } from "effect";
import { JsonObjectSchema, encodeJsonString } from "./schema-json.ts";

export const ErrorCodeSchema = Schema.Literals([
  "ALREADY_INITIALIZED",
  "DELETE_CONFIRMATION_REQUIRED",
  "INTERNAL_ERROR",
  "INVALID_ARGUMENT",
  "INVALID_FRONTMATTER",
  "INVALID_METADATA_UPDATE_ON_RESERVED_FIELDS",
  "INVALID_TIMESTAMP",
  "INVALID_VERSION",
  "INVALID_ISSUE_ID",
  "ISSUE_ALREADY_EXISTS",
  "ISSUE_NOT_FOUND",
  "MISSING_REQUIRED_FIELD",
  "MISSING_TITLE",
  "ROOT_NOT_FOUND",
  "UNSUPPORTED_FORMAT",
  "VALIDATION_FAILED",
  "VERSION_MISMATCH",
]);

export type ErrorCode = typeof ErrorCodeSchema.Type;

const BusinessErrorPayloadSchema = Schema.Struct({
  code: ErrorCodeSchema,
  message: Schema.String,
  details: JsonObjectSchema,
});

const ErrorEnvelopeSchema = Schema.Struct({
  success: Schema.Literal(false),
  error: BusinessErrorPayloadSchema,
});

export class BusinessError extends Schema.TaggedErrorClass<BusinessError>()(
  "BusinessError",
  BusinessErrorPayloadSchema,
) {}

export const SuccessEnvelopeSchema = <Type, Encoded>(data: Schema.Codec<Type, Encoded, never, never>) =>
  Schema.Struct({
    success: Schema.Literal(true),
    data,
  });

export const formatSuccessEnvelope = <Type, Encoded>(
  schema: Schema.Codec<Type, Encoded, never, never>,
  data: Type,
) =>
  encodeJsonString(SuccessEnvelopeSchema(schema), { success: true, data });

export const formatErrorEnvelope = (error: BusinessError) =>
  encodeJsonString(ErrorEnvelopeSchema, {
    success: false,
    error: {
      code: error.code,
      message: error.message,
      details: error.details,
    },
  });
