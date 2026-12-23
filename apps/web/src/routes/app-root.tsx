import { hardNavigate } from "./hard-navigation";

export function AppRoot() {
  const pathname = typeof window === "undefined" ? "/auth" : window.location.pathname;
  const heading = pathname.startsWith("/billing") ? "Billing" : "Account";
  return (
    <main data-document="app" data-pathname={pathname}>
      <h1>{heading}</h1>
      <p>Account, authentication, and billing document.</p>
      <button type="button" data-testid="go-studio" onClick={() => hardNavigate("/studio")}>
        Open Studio
      </button>
    </main>
  );
}
