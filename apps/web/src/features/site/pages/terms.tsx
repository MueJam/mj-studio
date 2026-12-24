import BaseLayout from "../components/layout/base-layout";
import LegalShell from "../components/sections/legal-shell";
import TermsBody from "../components/sections/terms-body";

export default function Terms() {
  return (
    <BaseLayout
      title="Terms - using Muejam Studio | Muejam Studio"
      description="The terms for using the Muejam Studio website, accounts, local editor and paid plans."
      path="/terms"
      ogImage="/og/home.png"
    >
      <LegalShell
        title="Terms for using"
        accent="Muejam Studio."
        intro="These terms cover your Muejam Studio account, the local browser editor, cloud features and paid plans billed through Paymob."
        updated="December 24, 2026"
      >
        <TermsBody />
      </LegalShell>
    </BaseLayout>
  );
}
