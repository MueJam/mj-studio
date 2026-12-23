// Generated from MJw Astro source (components/sections/OutcomeStrip.astro).
import { Icon } from "@muejam/ui";

const outcomes = [
  {
    tag: "One timeline",
    icon: "cut" as const,
    title: "One studio, not four tabs.",
    body: "Cut, caption, reframe and export on one timeline. No bouncing between apps just to add subtitles or resize for Shorts.",
  },
  {
    tag: "Co-Director",
    icon: "spark" as const,
    title: "AI that shows its work.",
    body: "Ask for a tighter hook or clean captions. The Co-Director proposes a diff — cuts in clay, additions in sage — with the credit cost up front. You press Apply. Or Discard.",
  },
  {
    tag: "Private by default",
    icon: "lock" as const,
    title: "Your footage stays yours.",
    body: "Edits run on your computer. Raw files are not uploaded for editing; sync, sharing and cloud AI happen only when you ask.",
  },
];

export default function OutcomeStrip() {
  return (
    <section id="why" className="section section--ruled outcome" aria-labelledby="why-title">
      <div className="container">
        <div className="section-head" data-reveal>
          <h2 id="why-title">You didn't become a creator to manage four subscriptions.</h2>
          <p className="lede">
            One timeline for the cut, the captions, the resize and the AI rough cut. Less
            tab-hopping, fewer subscriptions, and a price you can explain in one sentence.
          </p>
        </div>

        <div className="outcome__list">
          {outcomes.map((item) => (
            <article key={item.title} className="outcome__row">
              <p className="outcome__tag">
                <span className="outcome__icon" aria-hidden="true">
                  <Icon name={item.icon} size={17} />
                </span>
                {item.tag}
              </p>
              <h3 className="outcome__title">{item.title}</h3>
              <p className="outcome__body">{item.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
