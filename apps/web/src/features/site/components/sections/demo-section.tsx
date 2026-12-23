// Generated from MJw Astro source (components/sections/DemoSection.astro).

import { Icon } from "@muejam/ui";
import CutRoomDemo from "../interactive/cut-room-demo";

export default function DemoSection() {
  return (
    <section id="demo" className="section demo-section" aria-labelledby="demo-title">
      <div className="container">
        <div className="section-head" data-reveal>
          <h2 id="demo-title">
            A real timeline, right here. <em className="italic-accent">No signup.</em>
          </h2>
          <p className="lede">
            A working preview of the editing room. Tighten the rough cut, pick a look, and frame it
            for Shorts — right in your browser. Nothing uploads, and every AI change waits for your
            okay.
          </p>
        </div>

        <noscript>
          <p className="demo-section__noscript">
            The interactive cut needs JavaScript. Everything else on this page — including pricing
            and early access — works without it.
          </p>
        </noscript>

        <CutRoomDemo />

        <p className="demo-section__more">
          <span>Want the full workspace shell?</span>
          <a className="arrow-link arrow-link--iris" href="/studio">
            <span>Open the Studio preview</span>
            <Icon name="arrow-right" size={16} />
          </a>
        </p>
      </div>
    </section>
  );
}
