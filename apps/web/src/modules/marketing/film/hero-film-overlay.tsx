import type { Locale } from "../../../lib/locale";
import type { FilmChapterId } from "./hero-film-model";

export interface HeroFilmOverlayProps {
  readonly chapterId: FilmChapterId;
  readonly locale: Locale;
}

function LocalOverlay({ locale }: { readonly locale: Locale }) {
  return (
    <div
      data-testid="hero-film-overlay-local"
      className="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 border-2 border-border bg-paper-raised px-2.5 py-1.5 text-label font-semibold text-ink"
    >
      <span>{locale === "ar" ? "تخزين المتصفح المحلي" : "Browser OPFS storage"}</span>
      <span className="border border-border bg-paper-deep px-1.5 py-0.5">
        {locale === "ar" ? "بدون رفع تلقائي" : "No auto-upload"}
      </span>
    </div>
  );
}

function EditOverlay() {
  return (
    <div
      data-testid="hero-film-overlay-edit"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-2 bottom-2 flex flex-col gap-1 border-2 border-border bg-paper-raised p-2 text-label font-semibold text-ink"
    >
      <div className="flex items-center gap-1.5">
        <span className="w-6 shrink-0 text-ink-muted">V1</span>
        <span className="h-3.5 flex-1 border border-border bg-cairo-blue/25" />
        <span className="h-3.5 w-16 border border-border bg-iris/35" />
      </div>
      <div className="flex items-center gap-1.5">
        <span className="w-6 shrink-0 text-ink-muted">A1</span>
        <span className="h-3 w-2/3 border border-border bg-paper-deep" />
        <span className="ms-auto text-ink-muted">JSON</span>
      </div>
    </div>
  );
}

function RecipesOverlay({ locale }: { readonly locale: Locale }) {
  return (
    <div
      data-testid="hero-film-overlay-recipes"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 border-2 border-border bg-paper-raised px-2.5 py-2 text-label font-semibold text-ink"
    >
      <span>starter-recipe.json</span>
      <span className="border border-border bg-ink px-1.5 py-0.5 text-paper">
        {locale === "ar" ? "تراجع / إعادة" : "Undo / Redo"}
      </span>
    </div>
  );
}

function PreviewOverlay() {
  return (
    <div
      data-testid="hero-film-overlay-preview"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-between gap-1 border-2 border-border bg-paper-raised p-1.5 text-label font-semibold text-ink"
    >
      <span className="flex-1 border border-border bg-ink py-0.5 text-center text-paper">16:9</span>
      <span className="flex-1 border border-border-subtle bg-paper py-0.5 text-center">9:16</span>
      <span className="flex-1 border border-border-subtle bg-paper py-0.5 text-center">1:1</span>
      <span className="flex-1 border border-border-subtle bg-paper py-0.5 text-center">4:5</span>
    </div>
  );
}

/**
 * Compact, zero-inline-style HTML/CSS UI state overlays depicting real shipped
 * Studio states strictly aligned with `FRONTEND_TRUTH_MATRIX.md` Live rows.
 */
export function HeroFilmOverlay({ chapterId, locale }: HeroFilmOverlayProps) {
  switch (chapterId) {
    case "local":
      return <LocalOverlay locale={locale} />;
    case "edit":
      return <EditOverlay />;
    case "recipes":
      return <RecipesOverlay locale={locale} />;
    case "preview":
      return <PreviewOverlay />;
  }
}
