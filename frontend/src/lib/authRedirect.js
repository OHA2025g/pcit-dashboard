/** Safe in-app redirect target from ?next= (blocks open redirects). */
export function safeNextPath(raw, fallback = "/") {
  if (typeof raw !== "string") return fallback;
  const path = raw.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("://")) return fallback;
  return path;
}

export function withNextParam(path, next) {
  const safe = safeNextPath(next, "");
  if (!safe || safe === "/") return path;
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}next=${encodeURIComponent(safe)}`;
}
