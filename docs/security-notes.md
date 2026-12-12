# Security maintenance

## December 2026 dependency refresh

- Next.js and eslint-config-next use 16.5.1. React and React DOM stay together on 19.2.9 for the existing canvas renderer.
- The lockfile resolves Sharp 0.35.6, PostCSS 8.5.24, undici 6.29.2 and ws 8.23.2. Keep Next image optimization off. The app normalizes flyers before storage.
- Node 24 runs the CI checks. Use a clean install at the repository root. Run `npm audit --omit=dev` and `npm audit` after dependency changes. A clean audit covers known advisories at the time it runs.
- The previous ESLint 8 peer tree came from explicit TypeScript ESLint 7 pins. Keep the Next configuration on its supported TypeScript ESLint 8 line. Revisit the override when refreshing tooling.
- Validate with lint, typecheck, web tests, browser smoke tests and the production build. Avoid forced dependency changes.

## Remote imports

Use `fetchPublicUrl` for remote imports. It validates each DNS result before connecting, uses an isolated undici dispatcher with those answers, preserves TLS hostname checks, rejects redirects and bounds the request duration. Callers apply a size limit when reading the response. Local, reserved and non-global addresses are rejected, including IPv4-mapped IPv6 literals.

## Sign-in redirects

Use `sanitizeLocalRedirectTarget` for return paths. It checks the normalized path against a fixed origin, rejects ambiguous separators and keeps local query strings and fragments. Google sign-in also checks the return path when it verifies the signed state.
