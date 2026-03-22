import { Schema } from "effect";

export const JsonObjectSchema = Schema.Record(Schema.String, Schema.Json);

export const decodeJsonString = <Type, Encoded>(
  schema: Schema.Codec<Type, Encoded, never, never>,
  value: string,
): Type =>
  Schema.decodeUnknownSync(Schema.fromJsonString(schema))(value);

export const encodeJsonString = <Type, Encoded>(
  schema: Schema.Codec<Type, Encoded, never, never>,
  value: unknown,
): string =>
  Schema.encodeUnknownSync(Schema.fromJsonString(Schema.toCodecJson(schema)))(value);
