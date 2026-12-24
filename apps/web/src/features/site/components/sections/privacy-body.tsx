export default function PrivacyBody() {
  return (
    <>
      <div className="legal-note">
        <strong>The short version</strong>
        We collect what is needed to run your account, keep your projects available across devices
        and process payments. Your raw footage stays on your computer unless you explicitly upload
        or sync it.
      </div>

      <h2>Who we are</h2>
      <p>
        Muejam Studio ("Muejam", "we", "us") operates the website and browser video editor at
        muejam.com. This note covers the website, your account and the cloud features you choose to
        use.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account details.</strong> Your email address, display name and password hash.
          Passwords are hashed by our authentication provider and are never stored in plain text.
        </li>
        <li>
          <strong>Project data.</strong> Project names, settings, recipes, brand kits and edit
          metadata you save to your account. Local projects remain in your browser storage unless
          you sync them.
        </li>
        <li>
          <strong>Billing records.</strong> Plan, credit balance and payment references returned by
          Paymob. Card and wallet details are handled by Paymob, not stored by Muejam.
        </li>
        <li>
          <strong>Email delivery.</strong> Transactional emails such as verification and password
          reset links are sent through our email provider.
        </li>
        <li>
          <strong>Technical logs.</strong> Our hosting provider may record standard request logs
          such as IP address, browser type and requested page to keep the service secure.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To create and secure your account, including email verification and password reset.</li>
        <li>To save and sync projects, brand kits and recipes when you ask us to.</li>
        <li>To process payments and maintain your credit ledger.</li>
        <li>To keep the service reliable, prevent abuse and fix technical problems.</li>
      </ul>

      <h2>Sharing</h2>
      <p>
        We do not sell your personal information. We share it only with service providers needed to
        run Muejam - hosting, database, storage, email delivery and payment processing - and only to
        the extent they need it. We may disclose information where required by law.
      </p>

      <h2>Retention</h2>
      <p>
        Account data is kept while your account is active. When you delete your account, we remove
        your account record and associated cloud project data, except where billing records must be
        retained by law. Local browser projects remain on your device until you clear them.
      </p>

      <h2>Your choices</h2>
      <p>
        You can update your display name and password in Settings, export your project files at any
        time, and ask us to delete your account. Depending on where you live, you may also have
        rights to access, correct or receive a copy of your personal information.
      </p>

      <h2>Security</h2>
      <p>
        We use httpOnly session cookies, verified email sign-in and encrypted transport. No system
        is perfectly secure, so use a strong unique password and keep your verification links
        private.
      </p>

      <h2>Children</h2>
      <p>
        Muejam Studio is intended for people who create video for work or as a serious hobby. It is
        not directed at children under 16, and we do not knowingly collect their personal
        information.
      </p>

      <h2>Changes</h2>
      <p>
        We will update this page when our providers or features change. If a change materially
        affects how we use your information, we will say so clearly and, where required, ask for
        your consent again.
      </p>
    </>
  );
}
