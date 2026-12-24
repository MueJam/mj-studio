import { Spinner } from "@muejam/ui";
import { type ReactNode, useEffect } from "react";
import { useSession } from "../auth/auth-client";

export function AuthRequired({
  pathname,
  children,
}: {
  readonly pathname: string;
  readonly children: ReactNode;
}) {
  const { data: session, isPending } = useSession();
  const signedIn = session?.user !== undefined;

  useEffect(() => {
    if (isPending || signedIn) return;
    const next = `${window.location.pathname}${window.location.search}`;
    window.location.replace(`/sign-in?next=${encodeURIComponent(next)}`);
  }, [isPending, signedIn]);

  if (signedIn) return <>{children}</>;
  if (isPending) {
    return (
      <div className="app-gate" role="status" aria-live="polite">
        <Spinner label="Checking your session" />
        <p>Checking your session…</p>
      </div>
    );
  }
  return (
    <div className="app-gate" role="status">
      <h1 className="app-gate__title">Sign in to continue</h1>
      <p className="app-gate__body">Redirecting you to the sign-in page…</p>
      <a className="btn btn--primary" href={`/sign-in?next=${encodeURIComponent(pathname)}`}>
        Sign in
      </a>
    </div>
  );
}
