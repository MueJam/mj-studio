import { ArtPlate } from "@muejam/ui";
import { ART, ART_ALTS } from "../../data/art";

const log = [
  {
    label: "Editing",
    body: "A local timeline with trimming, splits, ripple edits, bookmarks, undo and a visual diff review drawer.",
  },
  {
    label: "Look & feel",
    body: "Transcript rough cuts, reusable Recipes and Brand Kits apply to the same project without uploading your footage.",
  },
  {
    label: "Your account",
    body: "Email-verified accounts, project storage, billing and credits work together across every device you sign in from.",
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
              "Editing shouldn't feel like wrestling software for three hours just to publish a
              five-minute video. Muejam treats video like language - clear, structured, and fast -
              so creators cut the dead air, keep their footage private on their own machine, and
              ship work that looks intentional."
            </p>
          </blockquote>
          <p className="founder__sig">Founder, Muejam Studio</p>

          <p className="founder__name">
            <span className="founder__word">Muejam</span> comes from the Arabic
            <span className="founder__arabic" lang="ar" dir="rtl">
              معجم
            </span>
            (<em>mu'jam</em>) - a lexicon, a dictionary: a place where a language is gathered,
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
            <span className="stamp founder__log-stamp">Inside Muejam</span>
            <h3 id="build-log-title" className="founder__log-title">
              Built for careful work.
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
              Every edit stays reversible, every project file is yours to export.
            </p>
          </aside>
        </div>
      </div>
    </section>
  );
}
