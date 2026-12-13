const PRIVATE_ROUTE_PREFIXES = [
  "/account",
  "/admin",
  // Keep shared map and assignment URLs out of optional analytics.
  "/floor-map",
  "/moderator",
  "/promoter",
] as const;

const PRIVATE_EXACT_ROUTES = new Set([
  "/floorplanner/billing",
  "/floorplanner/workspace",
  "/login",
]);

export function isPrivateBrowserRoute(pathname: string): boolean {
  if (PRIVATE_EXACT_ROUTES.has(pathname)) return true;
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
