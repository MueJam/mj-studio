"use client";

import { useEffect } from "react";

/**
 * Next's App Router announcer attaches a CSSOM `position:absolute` style attribute
 * to its shadow host. CSP does not block it, but the Cairo Print contract keeps
 * the light DOM free of inline style attributes; move it to a stylesheet class.
 */
export function RuntimeStyleGuard() {
  useEffect(() => {
    const clean = (): void => {
      for (const element of document.querySelectorAll<HTMLElement>("next-route-announcer")) {
        if (element.hasAttribute("style")) element.removeAttribute("style");
        element.classList.add("mj-route-announcer");
      }
    };
    clean();
    const observer = new MutationObserver(clean);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
    return () => observer.disconnect();
  }, []);
  return null;
}
