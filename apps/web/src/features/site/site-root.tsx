import NotFoundPage from "./pages/not-found";
import { findSiteRoute } from "./routes";

export interface SiteRootProps {
  readonly pathname: string;
}

export function SiteRoot({ pathname }: SiteRootProps) {
  const route = findSiteRoute(pathname);
  if (!route) return <NotFoundPage />;
  const { Component } = route;
  return <Component />;
}

export default SiteRoot;
