export async function register() {}

export async function onRequestError(
  error: { digest?: string; message?: string },
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  console.error("[request-error]", {
    digest: error.digest,
    method: request.method,
    // Request URLs and exception messages may contain recovery tokens, email
    // addresses, SQL parameters or credentials. Log the route template instead.
    route: context.routePath,
    routeType: context.routeType,
  });
}
