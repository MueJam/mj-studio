// Generated from MJw Astro source (pages/405.astro).

import { ArtPlate, Icon } from "@muejam/ui";
import BaseLayout from "../components/layout/base-layout";
import { ART, ART_ALTS } from "../data/art";

const heroArtSizes = "(max-width: 900px) 80vw, 26rem";

export default function MethodNotAllowedPage() {
  return (
    <BaseLayout
      title="Method not allowed — Muejam Studio"
      description="This address only answers simple page visits. Head back to the studio or join the early-access list for Muejam Studio."
      path="/405"
      noindex
    >
      <section className="method ambient-wash" aria-labelledby="method-title">
        <div className="container method__grid">
          <div className="method__copy">
            <p className="method__number" aria-hidden="true">
              405
            </p>
            <h1 id="method-title" className="method__title">
              That request knocked on <em>the wrong door.</em>
            </h1>
            <p className="method__lede">
              This address only answers simple page visits. If you were trying to submit a form,
              nothing was sent or saved. Head back to the studio and try again from the page.
            </p>
            <div className="method__actions">
              <a className="btn btn--primary btn--lg" href="/">
                Back to the studio
                <Icon name="arrow-right" size={19} />
              </a>
              <a className="btn btn--secondary btn--lg" href="/early-access">
                Join early access
                <Icon name="arrow-right" size={19} />
              </a>
            </div>
            <nav className="method__links" aria-label="Useful pages">
              <a href="/#demo">Try the demo</a>
              <a href="/recipes">Recipes</a>
              <a href="/pricing">Pricing</a>
            </nav>
          </div>

          <div className="method__art">
            <ArtPlate
              src={ART.arch}
              alt={ART_ALTS.arch}
              shape="arch"
              index="Side door"
              caption="Some doors only open one way"
              sizes={heroArtSizes}
              priority
            />
          </div>
        </div>
      </section>
    </BaseLayout>
  );
}
