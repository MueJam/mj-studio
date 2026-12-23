import { SITE } from "../../data/site";
import TermsBodyPartTwo from "./terms-body-part-two";

export default function TermsBody() {
  return (
    <>
      <div className="legal-note">
        <strong>No paid service is being sold on this site.</strong>
        Requesting a Founding Creator Pass or an Agency Pilot is an expression of interest. No
        payment is collected here, and no seat is confirmed until we invite you and you accept the
        final terms.
      </div>

      <h2>1. What these terms cover</h2>
      <p>
        These terms apply when you browse <a href={SITE.url}>muejam.com</a>, use the interactive
        CutRoom preview, or send an early-access request. By using the site, you agree to them. If
        you do not agree, please do not use the site.
      </p>

      <h2>2. The product is not live yet</h2>
      <p>
        Muejam Studio is in pre-launch. Pages may describe features that are planned, in development
        or being tested. We try to label planned features clearly and avoid claiming that something
        is available when it is not. The site may change, pause or go offline while we finish the
        first release.
      </p>

      <h2>3. Early access and pass requests</h2>
      <ul>
        <li>
          Joining the list is free and does not create an account or a contract for paid services.
        </li>
        <li>
          A Founding Creator Pass request records your interest in a $99 first year of Creator. It
          does not charge you, reserve a seat permanently, or guarantee that a seat will be offered.
        </li>
        <li>
          An Agency Pilot request starts a conversation about one client project. It does not create
          a consulting agreement until we agree on scope and working terms in writing.
        </li>
        <li>
          We may open batches in the order that makes sense for the product and the people on the
          list. We will not invent a countdown or a fake deadline to pressure you.
        </li>
      </ul>

      <h2>4. Planned pricing</h2>
      <p>
        Prices shown on the pricing page are planned for the first public release. We will confirm
        the final price, billing period, taxes and refund terms in writing before any card is
        charged. If those terms differ from what is shown today, you can decline the invitation.
      </p>

      <h2>5. The CutRoom preview and sample footage</h2>
      <p>
        The CutRoom demo is a working preview, not the full editor. It runs in your browser with
        three sample clips and does not upload your files. The sample clips, posters, artwork and
        interface are owned by or licensed to Muejam Studio. They are provided so you can try the
        demo, not so you can reuse them in your own videos, products or marketing.
      </p>
      <p>
        The demo’s proposed edits, captions and framing are illustrations. Nothing in the demo is a
        promise that the full product will behave identically at launch.
      </p>

      <h2>6. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Use the site in a way that breaks the law or infringes someone else’s rights.</li>
        <li>
          Attempt to disrupt, probe or overload the site, or bypass its security or rate limits.
        </li>
        <li>
          Scrape or copy the site’s content, sample footage or design for a competing product.
        </li>
        <li>Submit someone else’s email address without their permission.</li>
        <li>
          Send confidential client footage or sensitive personal information through the
          early-access form.
        </li>
      </ul>

      <TermsBodyPartTwo />
    </>
  );
}
