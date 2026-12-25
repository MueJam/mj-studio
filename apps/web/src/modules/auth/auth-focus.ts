import { useEffect } from "react";

export function focusElementById(id: string): void {
  if (typeof document === "undefined") return;
  document.getElementById(id)?.focus();
}

export function useStripQueryParam(name: string): void {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(name)) return;
    url.searchParams.delete(name);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [name]);
}
