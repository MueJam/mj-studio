// Generated from MJw Astro source (components/sections/FounderNote.astro).

import { ArtPlate } from "@muejam/ui";
import { ART, ART_ALTS } from "../../data/art";

const log = [
  {
    label: "Live now",
    body: "The CutRoom demo and the Studio preview run in your browser on three sample clips. Nothing uploads.",
  },
  {
    label: "In progress",
    body: "Core editing tools, local export and accounts. The waitlist is still a preview form — nothing is sent yet.",
  },
  {
    label: "Next",
    body: "Invitations go out in small batches, in order. Founding seats are confirmed by email before any payment.",
  },
];

export default function FounderNote() {
  return (
    <section id="founder" className="section founder" aria-labelledby="founder-title">
      <div className="container founder__grid">
        <div className="founder__copy">
          <h2 id="founder-title" className="founder__title">
            Video is a language. <em className="italic-accent">Edit it like one.</em>
          </h2>

          <blockquote className="founder__quote">
            <p>
              “Editing shouldn't feel like wrestling software for three hours just to publish a
              five-minute video. Muejam treats video like language — clear, structured, and fast —
              so creators cut the dead air, keep their footage private on their own machine, and
              ship work that looks intentional.”
            </p>
          </blockquote>
          <p className="founder__sig">Founder, Muejam Studio</p>

          <p className="founder__name">
            <span className="founder__word">Muejam</span> comes from the Arabic
            <span className="founder__arabic" lang="ar" dir="rtl">
              معجم
            </span>
            (<em>muʿjam</em>) — a lexicon, a dictionary: a place where a language is gathered,
            ordered and kept close at hand.
          </p>
        </div>

        <div className="founder__aside">
          <div className="founder__plate">
            <ArtPlate
              src={ART.rooftop}
              alt={ART_ALTS.rooftop}
              shape="rounded"
              index="Plate 03"
              caption="Rooftops, Cairo · release day"
              sizes="(max-width: 920px) 82vw, 24rem"
            />
          </div>

          <aside className="founder__log on-dark" aria-labelledby="build-log-title">
            <span className="stamp founder__log-stamp">Build log · December 2026</span>
            <h3 id="build-log-title" className="founder__log-title">
              Where things stand.
            </h3>
            <dl className="founder__log-list">
              {log.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.body}</dd>
                </div>
              ))}
            </dl>
            <p className="founder__log-foot">
              No countdowns, no invented launch dates. This log changes as each piece ships.
            </p>
          </aside>
        </div>
      </div>
    </section>
  );
}
