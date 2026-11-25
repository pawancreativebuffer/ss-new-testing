/**
 * Minimal OpenAPI 3.0.3 type surface used by the hand-authored API documentation
 * (`src/server/openapi/*`). We keep these deliberately loose (schemas are plain JSON)
 * so path files stay compact and readable while still typechecking under strict TS.
 *
 * The full, assembled document is served at `GET /api/docs` and rendered by the
 * Swagger UI page at `/api-docs`. It is a valid OpenAPI 3.0.3 spec and imports into
 * Postman without modification.
 */

/** A JSON Schema object (OpenAPI 3.0 dialect) or a `$ref` to a component schema. */
export type SchemaObject = Record<string, unknown>;

export interface ExampleObject {
  summary?: string;
  description?: string;
  value: unknown;
}

export interface MediaTypeObject {
  schema?: SchemaObject;
  example?: unknown;
  examples?: Record<string, ExampleObject>;
}

export interface ParameterObject {
  name: string;
  in: "query" | "header" | "path" | "cookie";
  description?: string;
  required?: boolean;
  deprecated?: boolean;
  schema?: SchemaObject;
  example?: unknown;
}

export interface RequestBodyObject {
  description?: string;
  required?: boolean;
  content: Record<string, MediaTypeObject>;
}

export interface ResponseObject {
  description: string;
  headers?: Record<string, unknown>;
  content?: Record<string, MediaTypeObject>;
}

/** Either an inline response or a `$ref` to `#/components/responses/*`. */
export type ResponseOrRef = ResponseObject | { $ref: string };

export type SecurityRequirementObject = Record<string, string[]>;

export interface OperationObject {
  tags?: string[];
  summary?: string;
  description?: string;
  operationId?: string;
  deprecated?: boolean;
  parameters?: ParameterObject[];
  requestBody?: RequestBodyObject;
  responses: Record<string, ResponseOrRef>;
  /** `[]` means the endpoint is public (no auth). Omit to inherit the global default. */
  security?: SecurityRequirementObject[];
}

export type HttpMethod =
  | "get"
  | "post"
  | "put"
  | "patch"
  | "delete"
  | "head"
  | "options";

export type PathItemObject = Partial<Record<HttpMethod, OperationObject>> & {
  parameters?: ParameterObject[];
};

export type PathsObject = Record<string, PathItemObject>;

export interface TagObject {
  name: string;
  description?: string;
}

export interface OpenApiDocument {
  openapi: string;
  info: Record<string, unknown>;
  servers?: { url: string; description?: string }[];
  tags?: TagObject[];
  paths: PathsObject;
  components?: {
    securitySchemes?: Record<string, unknown>;
    schemas?: Record<string, SchemaObject>;
    responses?: Record<string, ResponseObject>;
    parameters?: Record<string, ParameterObject>;
  };
  security?: SecurityRequirementObject[];
}
