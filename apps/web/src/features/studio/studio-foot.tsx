import { STUDIO_COPY } from "../site/data/studio";

export function SiteStudioFoot() {
  const copy = STUDIO_COPY;
  return (
    <footer className="studio__foot">
      <div className="studio__foot-inner">
        <p>{copy.foot.note}</p>
        <nav className="studio__foot-links" aria-label={copy.foot.navLabel}>
          {copy.foot.links.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}
