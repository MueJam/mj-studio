// Generated from MJw Astro source (pages/design-system.astro).

import BaseLayout from "../components/layout/base-layout";
import DesignSystemAccessibility from "../components/sections/design-system-accessibility";
import DesignSystemColor from "../components/sections/design-system-color";
import DesignSystemComponents from "../components/sections/design-system-components";
import DesignSystemSurfaces from "../components/sections/design-system-surfaces";
import DesignSystemType from "../components/sections/design-system-type";
import PageHero from "../components/sections/page-hero";

export default function DesignSystemPage() {
  return (
    <BaseLayout
      title="Design system - Muejam Studio"
      description="The internal design system for Muejam Studio: color, type, components, focus and motion."
      path="/design-system"
      ogImage="/og/home.png"
      noindex
    >
      <PageHero
        title="The Muejam"
        accent="field guide."
        lede="A working reference for the warm editorial system: paper and ink, one confident iris, and dark stages reserved for footage. This page is not indexed and is not part of the public navigation."
        compact
        actions={
          <>
            <a className="btn btn--secondary" href="#color">
              Color
            </a>
            <a className="btn btn--secondary" href="#type">
              Type
            </a>
            <a className="btn btn--secondary" href="#components">
              Components
            </a>
            <a className="btn btn--secondary" href="#plates">
              Plates
            </a>
            <a className="btn btn--secondary" href="#accessibility">
              Accessibility
            </a>
          </>
        }
      />

      <DesignSystemColor />
      <DesignSystemType />
      <DesignSystemComponents />
      <DesignSystemSurfaces />
      <DesignSystemAccessibility />
    </BaseLayout>
  );
}
