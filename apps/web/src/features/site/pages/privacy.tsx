// Generated from MJw Astro source (pages/privacy.astro).

import BaseLayout from "../components/layout/base-layout";
import LegalShell from "../components/sections/legal-shell";
import PrivacyBody from "../components/sections/privacy-body";

export default function Privacy() {
  return (
    <BaseLayout
      title="Privacy — what this pre-launch site collects | Muejam Studio"
      description="A plain-English privacy note for the Muejam Studio pre-launch website: what the early-access form collects, where it is stored and how to ask us to delete it."
      path="/privacy"
      ogImage="/og/home.png"
    >
      <LegalShell
        title="Privacy, in"
        accent="plain English."
        intro="This site is a pre-launch introduction to Muejam Studio. It collects very little: an email address and a little context if you choose to join the early-access list. This page explains what happens to that information."
        updated="December 21, 2026"
      >
        <PrivacyBody />
      </LegalShell>
    </BaseLayout>
  );
}
