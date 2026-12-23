import type { ComponentType } from "react";

export interface SiteRouteMeta {
  readonly path: string;
  readonly file: string;
  readonly title: string;
  readonly description: string;
  readonly ogImage: string;
  readonly noindex?: boolean;
  readonly jsonLd?: ReadonlyArray<Record<string, unknown>>;
  readonly Component: ComponentType;
}
