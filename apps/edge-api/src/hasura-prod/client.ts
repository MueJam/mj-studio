import type { HasuraProdConfig } from "./config";

export interface HasuraGraphqlErrorItem {
  readonly message: string;
  readonly extensions?: { readonly code?: string };
}

export interface HasuraResponse<T> {
  readonly data?: T;
  readonly errors?: readonly HasuraGraphqlErrorItem[];
}

export class HasuraClientError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "HasuraClientError";
    this.status = status;
  }
}

const HASURA_TIMEOUT_MS = 12_000;

export interface HasuraClient {
  adminGraphql<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
  userGraphql<T>(userJwt: string, query: string, variables?: Record<string, unknown>): Promise<T>;
  rawUserProxy(userJwt: string | null, rawBody: string): Promise<Response>;
  ping(): Promise<boolean>;
}

async function executeGraphql<T>(
  fetchImpl: typeof fetch,
  endpoint: string,
  headers: Record<string, string>,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HASURA_TIMEOUT_MS);
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(variables !== undefined ? { query, variables } : { query }),
      redirect: "error",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new HasuraClientError(`Hasura returned HTTP ${res.status}.`, res.status);
    }
    const json = (await res.json()) as HasuraResponse<T>;
    if (json.errors !== undefined && json.errors.length > 0) {
      const msg = json.errors[0]?.message ?? "GraphQL error";
      throw new HasuraClientError(msg, 502);
    }
    if (json.data === undefined) {
      throw new HasuraClientError("Hasura returned empty data.", 502);
    }
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

/** Shared production Hasura GraphQL client (admin-only auth queries + user-JWT data queries). */
export function createHasuraClient(
  config: HasuraProdConfig,
  fetchImpl: typeof fetch = fetch,
): HasuraClient {
  return {
    adminGraphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
      return executeGraphql<T>(
        fetchImpl,
        config.hasuraGraphqlUrl,
        { "x-hasura-admin-secret": config.hasuraAdminSecret },
        query,
        variables,
      );
    },
    userGraphql<T>(
      userJwt: string,
      query: string,
      variables?: Record<string, unknown>,
    ): Promise<T> {
      return executeGraphql<T>(
        fetchImpl,
        config.hasuraGraphqlUrl,
        { authorization: `Bearer ${userJwt}` },
        query,
        variables,
      );
    },
    async rawUserProxy(userJwt: string | null, rawBody: string): Promise<Response> {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (userJwt !== null) headers.authorization = `Bearer ${userJwt}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), HASURA_TIMEOUT_MS);
      try {
        return await fetchImpl(config.hasuraGraphqlUrl, {
          method: "POST",
          headers,
          body: rawBody,
          redirect: "error",
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    },
    async ping(): Promise<boolean> {
      try {
        await executeGraphql<{ __typename: string }>(
          fetchImpl,
          config.hasuraGraphqlUrl,
          { "x-hasura-admin-secret": config.hasuraAdminSecret },
          "query HealthPing { __typename }",
        );
        return true;
      } catch {
        return false;
      }
    },
  };
}
