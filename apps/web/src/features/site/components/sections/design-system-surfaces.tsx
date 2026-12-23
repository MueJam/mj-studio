import { ArtPlate } from "@muejam/ui";
import { ART, ART_ALTS } from "../../data/art";

export default function DesignSystemSurfaces() {
  return (
    <>
      <section className="section ds-section ds-section--deep" aria-labelledby="surfaces-title">
        <div className="container">
          <div className="ds-head">
            <h2 id="surfaces-title">Dark is for footage, not for decoration.</h2>
            <p className="lede">
              The CutRoom stage and timeline sit in a dark slab so video reads cleanly. Oxblood is
              for editorial bands. Paper is the default. Never place raw video on paper.
            </p>
          </div>

          <div className="surface-grid">
            <div className="surface surface--paper">
              <span>Paper</span>
              <p>Default page surface. Ink text, iris actions.</p>
            </div>
            <div className="surface surface--raised">
              <span>Raised</span>
              <p>Cards, forms and panels. Hairline border, soft lift.</p>
            </div>
            <div className="surface surface--oxblood">
              <span>Oxblood</span>
              <p>Editorial bands. Paper text, paper focus rings.</p>
            </div>
            <div className="surface surface--stage">
              <span>Stage</span>
              <p>Video, timeline and the CutRoom preview. Paper and muted paper only.</p>
            </div>
          </div>
        </div>
      </section>
      <section id="plates" className="section ds-section" aria-labelledby="plates-title">
        <div className="container">
          <div className="ds-head">
            <h2 id="plates-title">Illustrated plates, framed like posters.</h2>
            <p className="lede">
              Six editorial plates ship through one <code>ArtPlate</code> component and one
              responsive AVIF ladder (320–960 px at quality 42). Captions are hairline-ruled museum
              labels with a cobalt index on paper bands and paper text on dark bands.
            </p>
          </div>

          <div className="ds-plates">
            <ArtPlate
              src={ART.cairo}
              alt={ART_ALTS.cairo}
              shape="rounded"
              index="Plate 02"
              caption="Cairo, Bab Zuwayla"
              sizes="(max-width: 760px) 86vw, 22rem"
            />
            <ArtPlate
              src={ART.rooftop}
              alt={ART_ALTS.rooftop}
              shape="rounded"
              index="Plate 03"
              caption="Rooftops, Cairo · release day"
              sizes="(max-width: 760px) 86vw, 22rem"
            />
            <ArtPlate
              src={ART.tea}
              alt={ART_ALTS.tea}
              shape="arch"
              index="Studio note 01"
              caption="Calm tools make careful work"
              sizes="(max-width: 760px) 86vw, 22rem"
            />
          </div>
        </div>
      </section>
    </>
  );
}
