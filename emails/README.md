# Emails

Transactional email templates for Muejam Studio. They are standalone, inline-styled HTML with a
plain-text counterpart and no build step, scripts, web fonts, tracking pixels or third-party
requests.

## Waitlist confirmation

- **Files:** `waitlist-confirmation.html`, `waitlist-confirmation.txt`
- **Subject:** You're on the list for Muejam Studio
- **Preheader:** Your spot is saved. Here's what happens next.
- **Trigger:** Sent when someone joins the early-access list (once the waitlist endpoint is wired
  to an email provider; the site itself does not send email yet).

### Before sending

1. Replace `{{unsubscribe_url}}` with a real one-click unsubscribe link (required for bulk and
   marketing mail; keep it visible in the footer).
2. Send a test to yourself and check it in Gmail (web + iOS), Apple Mail, and Outlook Windows.
3. Add the legal sender identity required in your jurisdiction (for example a company name and
   postal address) to the footer before the first real send. None is invented here.
4. Confirm `https://muejam.com/apple-touch-icon.png` resolves after DNS cutover to `muejam.com`.
   Until then the remote mark may not load; the alt text and the text wordmark keep the header
   readable in every client.

### Design and client notes

- **Palette:** paper `#F6F0E6` background, raised card `#FBF8F2`, ink `#1B1714` text, muted
  `#6B625B` footer text, iris `#4300DB` primary CTA with white text (9.29:1), cobalt `#1F408A`
  for the small "Early access" label on paper.
- **Light only:** `<meta name="color-scheme" content="light">`,
  `<meta name="supported-color-schemes" content="light">` and
  `color-scheme: light only` keep Apple Mail and iOS Mail from inverting the warm paper and iris.
- **Outlook-safe CTA:** the button is a `<td bgcolor="#4300DB">` cell with `mso-padding-alt` and an
  inline-block anchor, so Windows Outlook keeps the fill and padding.
- **Layout:** 600 px table layout, `role="presentation"` tables, single-column at ≤ 620 px, system
  fonts only (Georgia for display, Arial/Helvetica for body).
- **Preview locally:** open `waitlist-confirmation.html` in a browser. The remote mark is expected
  to 404 until the domain points at the site; everything else renders offline.

## Tests

`tests/unit/email.test.ts` checks both files for table structure, inline-only CSS, no scripts,
safe absolute links, the bulletproof CTA, light color-scheme meta, placeholder handling, plain-text
parity, contrast pairs and banned public jargon.
