import { z } from "zod";

export const GRAPHQL_ENDPOINT_DEFAULT = "/api/graphql";

export const graphqlErrorSchema = z.object({
  message: z.string(),
  extensions: z.record(z.unknown()).optional(),
});

export const graphqlEnvelopeSchema = z.object({
  data: z.unknown().optional(),
  errors: z.array(graphqlErrorSchema).optional(),
});

export type GraphqlErrorItem = z.infer<typeof graphqlErrorSchema>;

export class MuejamGraphqlError extends Error {
  public readonly status: number;
  public readonly errors: readonly GraphqlErrorItem[];

  public constructor(message: string, status: number, errors: readonly GraphqlErrorItem[] = []) {
    super(message);
    this.name = "MuejamGraphqlError";
    this.status = status;
    this.errors = errors;
  }
}

export interface GraphqlClientOptions {
  readonly endpoint?: string;
  readonly fetchImpl?: typeof fetch;
  readonly getHeaders?: () => Readonly<Record<string, string>>;
}

export interface GraphqlRequestParams<T> {
  readonly operationName: string;
  readonly query: string;
  readonly variables?: Readonly<Record<string, unknown>>;
  readonly schema: z.ZodType<T>;
  readonly signal?: AbortSignal;
}

function unwrapEnvelopeData<T>(status: number, ok: boolean, raw: unknown, schema: z.ZodType<T>): T {
  const envelope = graphqlEnvelopeSchema.safeParse(raw);
  if (!ok || !envelope.success) {
    const errs = envelope.success ? (envelope.data.errors ?? []) : [];
    const first = errs[0]?.message ?? `GraphQL HTTP ${status}`;
    throw new MuejamGraphqlError(first, status, errs);
  }
  const errs = envelope.data.errors ?? [];
  if (errs.length > 0) {
    throw new MuejamGraphqlError(errs[0]?.message ?? "GraphQL error", status, errs);
  }
  const parsed = schema.safeParse(envelope.data.data);
  if (!parsed.success) {
    throw new MuejamGraphqlError("Invalid GraphQL response payload.", status);
  }
  return parsed.data;
}

/** Minimal zero-Apollo typed GraphQL client (`fetch` + Zod validation). */
export function createMuejamGraphqlClient(options: GraphqlClientOptions = {}) {
  const endpoint = options.endpoint ?? GRAPHQL_ENDPOINT_DEFAULT;
  const fetchFn = options.fetchImpl ?? fetch;

  async function execute<T>(params: GraphqlRequestParams<T>): Promise<T> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      ...(options.getHeaders?.() ?? {}),
    };
    const response = await fetchFn(endpoint, {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: JSON.stringify({
        operationName: params.operationName,
        query: params.query,
        ...(params.variables !== undefined ? { variables: params.variables } : {}),
      }),
      ...(params.signal !== undefined ? { signal: params.signal } : {}),
    });
    const raw = await response.json().catch(() => null);
    return unwrapEnvelopeData(response.status, response.ok, raw, params.schema);
  }

  return { execute };
}
