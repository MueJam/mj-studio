// Generated from MJw Astro source (pages/for-agencies.astro).

import { ArtPlate, Icon } from "@muejam/ui";
import BaseLayout from "../components/layout/base-layout";
import AgencyLaterSections from "../components/sections/agency-later-sections";
import AgencyProcessSections from "../components/sections/agency-process-sections";
import FinalCta from "../components/sections/final-cta";
import PageHero from "../components/sections/page-hero";
import { ART } from "../data/art";
import { AGENCY_PILOT, formatUsd } from "../data/plans";
import { agencyJsonLd } from "../routes-jsonld";

const heroArtSizes = "(max-width: 900px) 248px, 27rem";

export default function ForAgencies() {
  return (
    <BaseLayout
      title="For agencies - a founder-led pilot for client video | Muejam Studio"
      description="A $299 founder-led Agency Pilot for one real client project: a custom Recipe, Brand Kit, 1,800 AI credits and 1 TB sync. NDA-friendly local editing."
      path="/for-agencies"
      ogImage="/og/agencies.png"
      jsonLd={[agencyJsonLd]}
    >
      <PageHero
        title="Client work, without the upload risk."
        lede="Muejam is a browser studio built around editing on your own machines. For agencies, that means faster first cuts, a simpler NDA conversation, and a client look your whole team can reuse."
        actions={
          <>
            <a className="btn btn--primary btn--lg" href={AGENCY_PILOT.href}>
              Apply for the {formatUsd(AGENCY_PILOT.price)} pilot
              <Icon name="arrow-right" size={19} />
            </a>
            <a className="btn btn--secondary btn--lg" href="#pilot">
              See what the pilot includes
              <Icon name="arrow-down" size={19} />
            </a>
          </>
        }
        note={<p>One real client project · NDA-friendly · Founder-led, not self-serve</p>}
        aside={
          <div className="agency-hero__art">
            <ArtPlate
              src={ART.arch}
              alt="Painted scene of a seated figure in a red robe and a lion beneath a Moroccan arch, looking out at a minaret under a crescent moon."
              shape="arch"
              index="Studio note 02"
              caption="Careful work, fewer handoffs"
              sizes={heroArtSizes}
              priority
            />
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: visual example chips group, not a form field */}
            <div className="agency-hero__chips" aria-label="Pilot highlights">
              <span className="badge badge--iris">1 client project</span>
              <span className="badge badge--warm">1,800 credits</span>
              <span className="badge badge--warm">1 TB sync</span>
            </div>
          </div>
        }
      />
      <AgencyProcessSections />
      <AgencyLaterSections />
      <FinalCta />
    </BaseLayout>
  );
}
