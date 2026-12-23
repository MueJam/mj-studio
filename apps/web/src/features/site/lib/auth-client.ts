export interface CredentialsPayload {
  readonly email: string;
  readonly password: string;
}

export type AuthClientResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      readonly error?: { readonly message?: string };
      readonly message?: string;
    };
    return body.error?.message ?? body.message ?? "Something went wrong. Try again.";
  } catch {
    return "Something went wrong. Try again.";
  }
}

async function postAuth(path: string, body: unknown): Promise<AuthClientResult> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
    if (response.ok) return { ok: true };
    return { ok: false, message: await readErrorMessage(response) };
  } catch {
    return { ok: false, message: "Could not reach the account service. Try again." };
  }
}

export function signInWithCredentials(input: CredentialsPayload): Promise<AuthClientResult> {
  return postAuth("/api/auth/sign-in", input);
}

export function signUpWithCredentials(input: CredentialsPayload): Promise<AuthClientResult> {
  return postAuth("/api/auth/sign-up", input);
}

export function requestPasswordReset(email: string): Promise<AuthClientResult> {
  return postAuth("/api/auth/forgot-password", { email });
}

export function oauthStartUrl(provider: string, returnPath = "/studio"): string {
  const params = new URLSearchParams({ returnPath });
  return `/api/auth/oauth/${encodeURIComponent(provider)}/start?${params.toString()}`;
}
