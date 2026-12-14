import { useEffect, useState, type MouseEvent } from "react";

export function navigate(to: string, { keepScroll = false } = {}) {
  if (to === location.pathname + location.search + location.hash) return;
  history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  if (!keepScroll && !to.includes("#")) window.scrollTo({ top: 0, behavior: "instant" });
}
export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const f = () => setPath(location.pathname);
    window.addEventListener("popstate", f);
    return () => window.removeEventListener("popstate", f);
  }, []);
  return path;
}
/** Spread on an <a> so it keeps working with middle-click and cmd-click. */
export const to = (href: string) => ({
  href,
  onClick: (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  },
});
