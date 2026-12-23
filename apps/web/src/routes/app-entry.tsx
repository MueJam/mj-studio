import "@muejam/ui/site.css";
import { createRoot, hydrateRoot } from "react-dom/client";
import { isSiteRoutePath } from "../features/site/routes";
import { SiteRoot } from "../features/site/site-root";
import { AppRoot } from "./app-root";

const container = document.getElementById("app-root");
if (container !== null) {
  const pathname = window.location.pathname;
  if (isSiteRoutePath(pathname)) {
    const element = <SiteRoot pathname={pathname} />;
    if (container.hasChildNodes()) hydrateRoot(container, element);
    else createRoot(container).render(element);
  } else {
    createRoot(container).render(<AppRoot />);
  }
}
