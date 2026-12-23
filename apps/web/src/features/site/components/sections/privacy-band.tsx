// Generated from MJw Astro source (components/sections/PrivacyBand.astro).

import { ArtPlate, Icon } from "@muejam/ui";
import { ART } from "../../data/art";

const points = [
  {
    title: "Start cutting without an upload wait.",
    body: "Muejam opens and edits your footage on your computer, so you are not watching a progress bar before your first cut.",
  },
  {
    title: "Sharing is opt-in. Always.",
    body: "Cloud sync, AI requests and shared links only happen when you ask for them. Nothing is published behind your back.",
  },
  {
    title: "A practical fit for client NDAs.",
    body: "Raw footage isn't sent to a render farm for editing. That makes Muejam easier to use on unreleased client work.",
  },
];

export default function PrivacyBand() {
  return (
    <section
      className="privacy on-dark on-oxblood ambient-wash ambient-wash--oxblood"
      aria-labelledby="privacy-title"
    >
      <div className="container privacy__grid">
        <div className="privacy__copy" data-reveal>
          <h2 id="privacy-title">
            Your footage stays on your computer. <em>Unless you say so.</em>
          </h2>
          <p className="lede">
            Muejam edits in your browser, on your machine. Your raw files are not uploaded to us for
            editing, and there is no render farm holding the originals. Sync, sharing and cloud AI
            are choices you make, one at a time.
          </p>

          <ul className="privacy__points">
            {points.map((point) => (
              <li key={point.title}>
                <strong>{point.title}</strong>
                <span>{point.body}</span>
              </li>
            ))}
          </ul>

          <div className="privacy__actions">
            <a className="btn btn--primary" href="/early-access">
              Get early access
              <Icon name="arrow-right" size={18} />
            </a>
            <a className="arrow-link privacy__link" href="/#demo">
              <span>See how it works</span>
              <Icon name="arrow-down" size={18} />
            </a>
          </div>
        </div>

        <div className="privacy__plate" data-reveal>
          <ArtPlate
            src={ART.tea}
            alt="Engraved illustration of a hand pouring tea from a pot beside a lantern, flowers and a framed Arabic calligraphy print."
            shape="arch"
            tone="dark"
            index="Studio note 01"
            caption="Calm tools make careful work"
            sizes="(max-width: 920px) 76vw, 24rem"
          />
        </div>
      </div>
    </section>
  );
}
