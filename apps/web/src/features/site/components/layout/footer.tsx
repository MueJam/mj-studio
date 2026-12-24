import { Icon, Logo } from "@muejam/ui";
import { useSession } from "../../../auth/auth-client";
import { FOOTER_LINKS } from "../../data/site";

const YEAR = 2026;

export function Footer() {
  const { data: session } = useSession();
  const signedIn = session?.user !== undefined;
  return (
    <footer className="site-footer on-dark">
      <div className="container">
        <div className="site-footer__top">
          <div className="site-footer__brand">
            <Logo tone="paper" />
            <p className="site-footer__line">
              Video is a language.
              <br />
              <em>Edit it like one.</em>
            </p>
            <a className="btn btn--primary" href={signedIn ? "/studio" : "/sign-up"}>
              {signedIn ? "Open Studio" : "Create account"}
              <Icon name="arrow-right" size={18} />
            </a>
          </div>

          <nav className="site-footer__cols" aria-label="Footer">
            {FOOTER_LINKS.map((group) => (
              <div key={group.title} className="site-footer__col">
                <h2 className="site-footer__heading">{group.title}</h2>
                <ul className="site-footer__list">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <a className="site-footer__link" href={link.href}>
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="site-footer__bottom">
          <p>© {YEAR} Muejam Studio. All rights reserved.</p>
          <p className="site-footer__status">
            <span className="site-footer__dot" aria-hidden="true" />
            Browser video studio · Local-first editing
          </p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
