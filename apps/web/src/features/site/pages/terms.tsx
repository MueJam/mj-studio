// Generated from MJw Astro source (pages/terms.astro).

import BaseLayout from "../components/layout/base-layout";
import LegalShell from "../components/sections/legal-shell";
import TermsBody from "../components/sections/terms-body";

export default function Terms() {
  return (
    <BaseLayout
      title="Terms — the pre-launch website | Muejam Studio"
      description="The terms for using the Muejam Studio pre-launch website, joining the early-access list and requesting a Founding Creator Pass or Agency Pilot."
      path="/terms"
      ogImage="/og/home.png"
    >
      <LegalShell
        title="Terms for the"
        accent="pre-launch site."
        intro="These terms cover this website, the early-access list and the CutRoom preview. They are written for a product that is not publicly available yet, so they deliberately stop short of a paid-service contract."
        updated="December 21, 2026"
      >
        <TermsBody />
      </LegalShell>
    </BaseLayout>
  );
}
