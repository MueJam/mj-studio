// Generated from MJw Astro source (components/sections/FinalCta.astro).

import { ArtPlate, Icon } from "@muejam/ui";
import { ART, ART_ALTS } from "../../data/art";

export default function FinalCta() {
  return (
    <section
      className="final-cta ambient-wash ambient-wash--iris"
      aria-labelledby="final-cta-title"
    >
      <div className="container final-cta__inner">
        <div className="final-cta__copy">
          <h2 id="final-cta-title" className="final-cta__title">
            Stop wrestling software.
            <br />
            <em>Go make the video.</em>
          </h2>
          <div className="final-cta__actions">
            <a className="btn btn--lg final-cta__btn" href="/early-access">
              Get early access
              <Icon name="arrow-right" size={19} />
            </a>
            <a className="final-cta__link" href="/#demo">
              <span>Try the 30-second cut</span>
              <Icon name="arrow-down" size={18} />
            </a>
          </div>
          <p className="final-cta__note">
            No card needed today · 25 Founding seats per batch · Free plan at launch, zero watermark
          </p>
        </div>

        <div className="final-cta__art" data-reveal>
          <span className="final-cta__arch" aria-hidden="true"></span>
          <div className="final-cta__poster">
            <ArtPlate
              src={ART.cairo}
              alt={ART_ALTS.cairo}
              shape="rounded"
              frame={false}
              index="Plate 02"
              caption="Cairo · Bab Zuwayla"
              sizes="(max-width: 880px) 76vw, 22rem"
            />
          </div>
          <span className="stamp final-cta__stamp">Early access · Open</span>
        </div>
      </div>
    </section>
  );
}
