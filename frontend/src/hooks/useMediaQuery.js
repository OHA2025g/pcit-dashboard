import { useEffect, useState } from "react";

/** Subscribe to a CSS media query. SSR-safe (defaults to false). */
export default function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [query]);

  return matches;
}

/** Phones + tablets/iPads use the overlay drawer; desktops keep the sticky sidebar. */
export const MOBILE_NAV_QUERY = "(max-width: 1023px)";

export function useIsMobileNav() {
  return useMediaQuery(MOBILE_NAV_QUERY);
}

export function useIsNarrow() {
  return useMediaQuery("(max-width: 639px)");
}
