# Production Follow-Ups

## Completed: Shared Production Rate Limiting

Production rate limiting is stored in the `RateLimitBucket` Postgres table and
is shared across application instances. Fixture mode intentionally retains the
in-memory implementation so local development does not require Postgres.

Covered scopes include show submission, member/promoter signup and login,
password recovery, moderator/admin login, admin setup, and geo-IP lookup.
Regression tests cover allow, block, retry, and reset behavior.

## Framework dependency checks

The December 2026 refresh replaced the old Next 15 dependency tree and cleared the
PostCSS and Sharp audit findings. See [security notes](security-notes.md) for the
current versions and maintenance checks.
