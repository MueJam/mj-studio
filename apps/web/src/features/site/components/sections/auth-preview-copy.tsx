import { Icon } from "@muejam/ui";
import { AUTH_BADGE, AUTH_COPY, AUTH_NOTES, type AuthMode } from "../../data/auth";

export default function AuthPreviewCopy({
  mode,
  titleId,
}: {
  readonly mode: AuthMode;
  readonly titleId: string;
}) {
  const copy = AUTH_COPY[mode];
  return (
    <div className="auth__copy">
      <h1 id={titleId} className="auth__title">
        {copy.title} <em className="italic-accent">{copy.accent}</em>
      </h1>
      <p className="auth__lede">{copy.lede}</p>

      <div className="auth__badge-row">
        <span className="badge badge--cobalt">{AUTH_BADGE}</span>
        <span className="stamp auth__stamp">Secure account access</span>
      </div>

      <ul className="auth__notes">
        {AUTH_NOTES.map((note) => (
          <li key={note}>
            <span className="auth__note-icon" aria-hidden="true">
              <Icon name="check" size={15} />
            </span>
            <span>{note}</span>
          </li>
        ))}
      </ul>

      <p className="auth__switch">
        <span>{copy.waitlistLead}</span>
        <a className="arrow-link arrow-link--iris" href={copy.waitlistHref}>
          <span>{copy.waitlistCta}</span>
          <Icon name="arrow-right" size={16} />
        </a>
      </p>
    </div>
  );
}
