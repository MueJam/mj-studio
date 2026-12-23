// Generated from MJw Astro source (pages/404.astro).

import { ArtPlate, Icon } from "@muejam/ui";
import BaseLayout from "../components/layout/base-layout";
import { ART } from "../data/art";

const heroArtSizes = "(max-width: 900px) 80vw, 26rem";

export default function NotFoundPage() {
  return (
    <BaseLayout
      title="Page not found — Muejam Studio"
      description="This cut does not exist. Head back to the studio, try the CutRoom demo or browse the launch recipes."
      path="/404"
      noindex
    >
      <section className="notfound ambient-wash" aria-labelledby="notfound-title">
        <div className="container notfound__grid">
          <div className="notfound__copy">
            <p className="notfound__number" aria-hidden="true">
              404
            </p>
            <h1 id="notfound-title" className="notfound__title">
              The page is on the <em>cutting-room floor.</em>
            </h1>
            <p className="notfound__lede">
              The link may be old, or the page may have moved while we finish the first release.
              Nothing is broken on your side.
            </p>
            <div className="notfound__actions">
              <a className="btn btn--primary btn--lg" href="/">
                Back to the studio
                <Icon name="arrow-right" size={19} />
              </a>
              <a className="btn btn--secondary btn--lg" href="/#demo">
                Try the demo
                <Icon name="arrow-down" size={19} />
              </a>
            </div>
            <nav className="notfound__links" aria-label="Useful pages">
              <a href="/recipes">Recipes</a>
              <a href="/pricing">Pricing</a>
              <a href="/early-access">Early access</a>
            </nav>
          </div>

          <div className="notfound__art">
            <ArtPlate
              src={ART.tiger}
              alt="Blue block-print illustration of a tiger curled among oversized flowers and leaves on warm cream paper."
              shape="arch"
              index="Outtake"
              caption="Not every frame makes the cut"
              sizes={heroArtSizes}
              priority
            />
          </div>
        </div>
      </section>
    </BaseLayout>
  );
}
