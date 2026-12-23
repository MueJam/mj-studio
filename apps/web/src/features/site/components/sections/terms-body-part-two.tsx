import { SITE } from "../../data/site";

const contactHref = SITE.contactEmail
  ? `mailto:${SITE.contactEmail}`
  : "/early-access?plan=updates";

export default function TermsBodyPartTwo() {
  return (
    <>
      <h2>7. Our content</h2>
      <p>
        The Muejam name, logo, wordmark, page copy, artwork, sample clips and the design of this
        site are protected by intellectual-property laws. We grant you a limited, personal,
        non-transferable licence to view the site and use the demo for evaluation. No other rights
        are granted.
      </p>

      <h2>8. What you send us</h2>
      <p>
        If you send a note through the early-access form, you keep ownership of it. You give us
        permission to read and store it so we can respond and improve early access. Please keep
        notes short and free of confidential material. We do not want your client’s unreleased
        footage in a web form.
      </p>

      <h2>9. Disclaimers</h2>
      <p>
        The pre-launch site and demo are provided “as is” and “as available”. We do not promise that
        the site will be uninterrupted, error-free or that every described feature will ship in the
        form shown. To the extent the law allows, we disclaim implied warranties of merchantability,
        fitness for a particular purpose and non-infringement.
      </p>
      <p>
        Nothing on this site is legal, financial or professional advice. You are responsible for the
        rights to any footage you edit and for the agreements you make with your own clients.
      </p>

      <h2>10. Limits of liability</h2>
      <p>
        To the extent the law allows, Muejam Studio will not be liable for indirect, incidental,
        special or consequential losses arising from your use of this pre-launch site or the demo.
        Because no paid service is sold here, our total liability for a claim relating to the site
        is limited to the amount you paid us for it — which is zero.
      </p>
      <p>
        Some jurisdictions do not allow certain exclusions, so part of this section may not apply to
        you. Nothing here limits rights you have under mandatory consumer law.
      </p>

      <h2>11. Changes to these terms</h2>
      <p>
        We may update these terms as the product gets closer to launch. The date at the top of the
        page will change, and material changes will be described clearly. If you continue to use the
        site after an update, you accept the revised terms.
      </p>

      <h2>12. Contracting entity and governing law</h2>
      <p>
        The legal entity that will provide the paid service, its address and the governing law will
        be confirmed in the paid-service terms before any charge. These pre-launch terms are a
        website and early-access notice, not a substitute for that contract.
      </p>

      <h2>13. Contact</h2>
      <p>
        Questions about these terms can be sent through the early-access form. Choose “Launch
        updates” and add a short note so it reaches the right place.
      </p>
      <p className="legal-contact">
        <a className="btn btn--secondary" href={contactHref}>
          Contact us about these terms
        </a>
        <a className="arrow-link arrow-link--iris" href="/privacy">
          <span>Read the privacy note</span>
        </a>
      </p>
    </>
  );
}
