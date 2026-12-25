import { serializeJsonLd } from "../../../lib/seo";

export interface JsonLdScriptProps {
  readonly data: unknown;
}

export function JsonLdScript({ data }: JsonLdScriptProps) {
  return <script type="application/ld+json">{serializeJsonLd(data)}</script>;
}
