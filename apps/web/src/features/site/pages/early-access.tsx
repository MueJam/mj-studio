// Generated from MJw Astro source (pages/early-access.astro).

import BaseLayout from "../components/layout/base-layout";
import AccessHero from "../components/sections/access-hero";
import AccessPasses from "../components/sections/access-passes";
import { accessJsonLd } from "../routes-jsonld";

const endpoint = import.meta.env.PUBLIC_WAITLIST_ENDPOINT ?? "";

export default function EarlyAccess() {
  return (
    <BaseLayout
      title="Early access - save your spot | Muejam Studio"
      description="Join the Muejam Studio early-access list. No card needed today. Founding Creator Pass and Agency Pilot requests are open in small batches."
      path="/early-access"
      ogImage="/og/early-access.png"
      jsonLd={[accessJsonLd]}
    >
      <AccessHero endpoint={endpoint} />
      <AccessPasses />
    </BaseLayout>
  );
}
