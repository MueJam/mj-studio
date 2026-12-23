import { hardNavigate } from "./hard-navigation";

export function StudioRoot() {
  return (
    <main data-document="studio">
      <h1>Muejam Studio</h1>
      <p>Isolated editing document.</p>
      <button type="button" data-testid="go-billing" onClick={() => hardNavigate("/billing")}>
        Open account and billing
      </button>
    </main>
  );
}
