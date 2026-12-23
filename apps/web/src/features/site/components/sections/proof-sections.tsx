// Generated from MJw Astro source (components/sections/ProofSections.astro).

import { Icon } from "@muejam/ui";
import { proofRows } from "../../data/home-proof";
import { cx } from "../../lib/cx";
import ProofVisual from "./proof-visuals";

export default function ProofSections() {
  return (
    <section className="section proof" aria-labelledby="proof-title">
      <div className="container">
        <div className="section-head" data-reveal>
          <h2 id="proof-title">Everything the weekly upload needs.</h2>
          <p className="lede">
            Four jobs, one timeline — no tool-hopping. The demo above is live; the previews below
            show what is coming.
          </p>
        </div>

        <div className="proof__list">
          {proofRows.map((row) => (
            <article key={row.id} className={cx(["proof__row", `proof__row--${row.id}`])}>
              <div className="proof__copy">
                <h3>{row.title}</h3>
                <p className="proof__body">{row.body}</p>
                <ul className="proof__points">
                  {row.points.map((point) => (
                    <li key={point}>
                      <span className="proof__check" aria-hidden="true">
                        <Icon name="check" size={14} />
                      </span>
                      {point}
                    </li>
                  ))}
                </ul>
              </div>

              <ProofVisual rowId={row.id} />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
