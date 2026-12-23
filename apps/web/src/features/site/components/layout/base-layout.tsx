import { type ReactNode, useEffect } from "react";
import { SITE } from "../../data/site";
import { Footer } from "./footer";
import { Header } from "./header";

export interface BaseLayoutProps {
  readonly title?: string;
  readonly description?: string;
  readonly path?: string;
  readonly ogImage?: string;
  readonly noindex?: boolean;
  readonly jsonLd?: ReadonlyArray<Record<string, unknown>>;
  readonly children?: ReactNode;
}

function useRevealObserver(path: string): void {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const items = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if (items.length === 0) return;
    if (reduce || !("IntersectionObserver" in window)) {
      for (const item of items) item.classList.add("is-visible");
      return;
    }
    document.documentElement.classList.add("js");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    for (const item of items) observer.observe(item);
    return () => observer.disconnect();
  }, [path]);
}

function useDocumentTitle(title: string, description: string): void {
  useEffect(() => {
    document.title = title;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (meta) meta.content = description;
  }, [title, description]);
}

export function BaseLayout({
  title = SITE.title,
  description = SITE.description,
  path = "/",
  children,
}: BaseLayoutProps) {
  useRevealObserver(path);
  useDocumentTitle(title, description);
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header path={path} />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <Footer />
    </>
  );
}

export default BaseLayout;
