import BaseLayout from "../components/layout/base-layout";
import LegalShell from "../components/sections/legal-shell";
import PrivacyBody from "../components/sections/privacy-body";

export default function Privacy() {
  return (
    <BaseLayout
      title="Privacy - what Muejam Studio collects | Muejam Studio"
      description="A plain-English privacy note for Muejam Studio: what an account stores, how projects and media are handled and how to ask us to delete your data."
      path="/privacy"
      ogImage="/og/home.png"
    >
      <LegalShell
        title="Privacy, in"
        accent="plain English."
        intro="This page explains what Muejam Studio collects when you create an account, edit a project or choose a paid plan, and what control you have over it."
        updated="December 24, 2026"
      >
        <PrivacyBody />
      </LegalShell>
    </BaseLayout>
  );
}
