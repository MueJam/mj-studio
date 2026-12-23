import { SITE } from "../../data/site";

const contactHref = SITE.contactEmail
  ? `mailto:${SITE.contactEmail}`
  : "/early-access?plan=updates";

export default function PrivacyBody() {
  return (
    <>
      <div className="legal-note">
        <strong>The short version</strong>
        The early-access form is a preview on this build. Your entry stays in this browser and
        nothing is sent to us. Before the live waitlist opens, this page will name the service that
        receives entries and how to contact us about them.
      </div>

      <h2>Who we are</h2>
      <p>
        Muejam Studio (“Muejam”, “we”, “us”) is building a browser video studio for creators. This
        privacy note covers the public website at <a href={SITE.url}>muejam.com</a>. It does not
        cover a paid product account, because accounts are not open yet.
      </p>

      <h2>What this site collects</h2>
      <p>We aim to collect only what we need to run early access:</p>
      <ul>
        <li>
          <strong>Early-access details.</strong> Your email address, the role you choose, the kind
          of access you are interested in, and an optional note about what you are editing. The note
          is optional and limited to 400 characters.
        </li>
        <li>
          <strong>Preview storage.</strong> In this build, your entry is saved in this browser’s
          local storage so the form can remember it. It stays on your device until you clear browser
          storage or submit a new entry that replaces it.
        </li>
        <li>
          <strong>Basic technical logs.</strong> Our hosting provider may record standard request
          logs such as your IP address, browser type and the page you requested. These are used to
          keep the site available and secure.
        </li>
      </ul>
      <p>
        We do not run advertising trackers on this site. We do not ask for a password, payment
        details or footage through the early-access form. Please do not send confidential client
        material through that form.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To send your early-access invitation when your batch opens.</li>
        <li>To understand which plans and workflows people are asking for.</li>
        <li>
          To reply to an Agency Pilot request and agree on scope before any project material is
          shared.
        </li>
        <li>To keep the site secure and fix technical problems.</li>
      </ul>
      <p>
        We rely on your consent for early-access email, and on our legitimate interest in running a
        secure, useful pre-launch site for the rest. You can withdraw consent at any time by asking
        us to remove your entry.
      </p>

      <h2>When we share it</h2>
      <p>
        We do not sell your personal information. We may share it with service providers that help
        us host the site, send email or manage the waitlist, and only to the extent they need it to
        provide that service. We may also disclose information if the law requires it, or to protect
        the rights and safety of Muejam, our users or the public.
      </p>
      <p>
        If a provider processes information outside your country, we will use appropriate safeguards
        for that transfer. The final list of providers will be published before the waitlist goes
        live.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep early-access entries until you ask us to delete them, or until 12 months after the
        public launch of the plan you asked about — whichever comes first. Preview entries saved in
        your browser stay there until you clear your browser storage. Server logs are kept for a
        short period set by our hosting provider.
      </p>

      <h2>Your choices and rights</h2>
      <p>
        Depending on where you live, you may have the right to access, correct, delete or receive a
        copy of your personal information, to object to certain processing, or to withdraw consent.
        You can also ask us to stop emailing you at any time.
      </p>
      <p>
        To make a request, use the early-access form and choose “Launch updates”, with a note asking
        us to remove or correct your entry. We may need to verify that the request comes from the
        email address on the list. If you are not satisfied with our response, you can complain to
        your local data-protection authority.
      </p>

      <h2>Security</h2>
      <p>
        We use reasonable technical and organisational measures to protect the information we hold.
        No website or email system is perfectly secure, so please use an email address you are
        comfortable sharing and do not send sensitive material through the form.
      </p>

      <h2>Children</h2>
      <p>
        This site is aimed at people who create video for work or as a serious hobby. It is not
        directed at children under 16, and we do not knowingly collect their personal information.
        If you believe a child has joined the list, contact us and we will remove the entry.
      </p>

      <h2>Changes to this note</h2>
      <p>
        We will update this page when the live waitlist, email provider or paid plans go live. If a
        change materially affects how we use your information, we will say so clearly and, where
        required, ask for your consent again.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about privacy, or a request to access or delete your entry, can be sent through
        the early-access form. Choose “Launch updates” and add a short note so it reaches the right
        place.
      </p>
      <p className="legal-contact">
        <a className="btn btn--secondary" href={contactHref}>
          Contact us about privacy
        </a>
        <a className="arrow-link arrow-link--iris" href="/terms">
          <span>Read the site terms</span>
        </a>
      </p>
    </>
  );
}
