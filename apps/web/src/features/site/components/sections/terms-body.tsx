import { SITE } from "../../data/site";

export default function TermsBody() {
  return (
    <>
      <div className="legal-note">
        <strong>Using Muejam Studio</strong>
        These terms apply to your account, the browser editor and any paid plan. Payments are
        processed in Egyptian pounds through Paymob.
      </div>

      <h2>1. What these terms cover</h2>
      <p>
        These terms apply when you browse <a href={SITE.url}>muejam.com</a>, create an account or
        use Muejam Studio. By using the service, you agree to them. If you do not agree, please do
        not use the service.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>You must provide a valid email address and verify it before signing in.</li>
        <li>You are responsible for keeping your password and session secure.</li>
        <li>You must be old enough to enter a binding agreement in your jurisdiction.</li>
        <li>You can sign out, change your password and request account deletion at any time.</li>
      </ul>

      <h2>3. The editor and your content</h2>
      <p>
        Muejam Studio is a browser-based video editor. You keep all rights to the footage, audio,
        captions and project files you import or create. Local editing runs in your browser; cloud
        sync, AI features and sharing happen only when you choose them.
      </p>
      <p>
        You are responsible for having the rights to the media you edit and for any content you
        publish from it. You may not use Muejam to process unlawful material or to infringe the
        rights of others.
      </p>

      <h2>4. Plans, credits and billing</h2>
      <ul>
        <li>Prices are shown in Egyptian pounds (EGP) and charged through Paymob.</li>
        <li>Paid plans renew automatically for the billing period you choose unless cancelled.</li>
        <li>
          AI credits are granted per billing period and are used only for optional cloud steps.
        </li>
        <li>Payments are final except where required by applicable consumer law.</li>
        <li>
          You can cancel a plan at any time; access continues until the end of the paid period.
        </li>
      </ul>

      <h2>5. Acceptable use</h2>
      <p>
        Do not attempt to disrupt the service, bypass authentication or rate limits, probe other
        users' data or reverse engineer parts of the service in breach of the law. We may suspend
        accounts that put other users or the service at risk.
      </p>

      <h2>6. Availability and changes</h2>
      <p>
        We work to keep the service available and accurate, but it is provided on an "as available"
        basis. Features may change or be improved over time. We will give reasonable notice of
        material changes that affect paid plans.
      </p>

      <h2>7. Liability</h2>
      <p>
        To the extent permitted by law, Muejam is not liable for indirect or consequential losses,
        including lost footage, lost profits or lost opportunities. Keep your own copies of
        important footage and project files. Our total liability for any claim is limited to the
        amount you paid us in the twelve months before the claim.
      </p>

      <h2>8. Termination</h2>
      <p>
        You may stop using the service at any time. We may suspend or close accounts that violate
        these terms or create legal or security risk. Where practical, we will give you an
        opportunity to export your project files first.
      </p>

      <h2>9. Contact</h2>
      <p>
        For questions about these terms or your account, use the account support options in your
        workspace or write to the address published on this site.
      </p>
    </>
  );
}
