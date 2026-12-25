import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { fetchEdgeViewer } from "../../../../../lib/http";
import { isLocale } from "../../../../../lib/locale";
import { getProjectsCopy } from "../../../../../modules/projects/projects-copy";
import { ProjectsLogoutButton } from "../../../../../modules/projects/projects-logout-button";
import { ProjectsWorkspace } from "../../../../../modules/projects/projects-workspace";

export default async function ProjectsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = getProjectsCopy(locale);
  const viewer = await fetchEdgeViewer(new Headers(await headers()));
  if (viewer === null) {
    redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/projects`)}`);
  }

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <header className="border-b-2 border-border bg-paper-raised">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-2">
          <a
            className="inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={`/${locale}`}
          >
            {copy.brand}
          </a>
          <nav className="flex items-center gap-3">
            <a
              href={`/${locale}`}
              className="inline-flex min-h-11 items-center px-3 text-small font-semibold text-ink-muted hover:text-ink"
            >
              {copy.homeLink}
            </a>
            <a
              href={`/${locale}/pricing`}
              className="inline-flex min-h-11 items-center px-3 text-small font-semibold text-ink-muted hover:text-ink"
            >
              {copy.pricingLink}
            </a>
            <span data-testid="edge-viewer" className="text-small font-semibold text-ink">
              {viewer.displayName}
            </span>
            <ProjectsLogoutButton locale={locale} />
          </nav>
        </div>
      </header>
      <main
        data-surface="app"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-10"
      >
        <div className="flex flex-col gap-2">
          <h1 className="text-h1 font-bold text-ink">{copy.heading}</h1>
          <p className="max-w-2xl text-lead text-ink-muted">{copy.lead}</p>
        </div>
        <ProjectsWorkspace locale={locale} initialSignedIn={viewer !== null} />
      </main>
    </div>
  );
}
