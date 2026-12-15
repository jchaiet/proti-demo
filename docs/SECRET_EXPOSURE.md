# Server-only credential boundaries and public exposure regression

Batch 1C.3 adds compile-time server-only boundaries to the credential-reading Sanity fetch/live modules, the preview-only server component, and the Draft Mode enable, Poll vote and revalidation route modules. Existing Forms destination/forwarding, visitor signing and unused Redis helpers retain their guards. The tokenless base Sanity client and shared types, image helpers and public configuration are unchanged. A Next production build is the authoritative check of the client import graph; the offline DX test checks literal credential reads and guards, not arbitrary indirect access or runtime serialization.

## Intentional exception: Draft Mode

`SANITY_API_READ_TOKEN` is a dedicated Viewer-equivalent token, intentionally provided by Sanity Live to Draft Mode browsers. The root layout only renders Preview Tools for an authenticated Draft Mode request when visual fixtures are disabled. `server-only` prevents importing a module into a client graph, but does not prevent an explicitly serialized prop from reaching a browser. Do not pass write, seed, signing or webhook credentials to client components. Public HTML, RSC and browser assets must not contain any credential, including the preview token. Verify real Presentation, live updates and exiting Draft Mode separately using actual local configuration.

## CLI network destination boundary

`proti:seed` and `proti:check` now use a shared API destination validator. Normal requests target the configured Sanity project HTTPS API. The optional `PROTI_SANITY_API_BASE_URL` override is restricted to `NODE_ENV=test`, `http://127.0.0.1:<port>` (optional trailing slash), and either a reserved synthetic `proti-fixture-...` credential or anonymous access. No arbitrary hostname, userinfo, path, query or fragment is accepted. Both clients refuse HTTP redirects and avoid reporting raw transport errors. Do not set the override during normal development, deployment or real provisioning. This is an accidental-misconfiguration guard, not protection against an operator intentionally modifying code or mislabeling a real credential as a fixture.

## Offline regression

```bash
pnpm test:proti:dx
node --test scripts/proti-seed.test.mjs scripts/proti-check.test.mjs scripts/proti-acceptance.test.mjs
```

These cover module guards, fixture destination restrictions, fake credential precedence and synthetic scanner behavior. They do not access a live Sanity dataset.

## Local production-build exposure audit (opt-in)

Stop local Next dev/start processes first. Use the configured public Sanity dataset and a Site that resolves `localhost`. Run from the repository root:

```bash
node scripts/proti-secret-exposure.mjs
```

Optionally pass existing published local pathnames (the default is `/`):

```bash
node scripts/proti-secret-exposure.mjs / /blog /about
```

Replace illustrative paths with real published paths. The tool builds Web with synthetic, conspicuously fake values for known credentials and destination URLs, fixture routes disabled and CSP enforced. It then scans `.next/static`, `public` if present, and prerendered App Router HTML/RSC/body/meta files (not server implementation JS). It starts a temporary local Next server on an available loopback port, checks unauthenticated HTTP HTML and RSC responses for each route (including headers), then stops that server. It does not submit Forms/Polls, enable Draft Mode, or run seeding. Published pages still use the configured public dataset; the test does not need real API tokens. Scanning is literal marker detection, not a general secret scanner; it cannot establish the absence of encoded/transformed secrets, every response or runtime state, or the safety of unreviewed provider settings. A passing scan does not prove authentication or role configuration.

**This replaces `web/.next` with a synthetic-credential build. Never deploy it.** The tool does not write dotenv files. Always restore a normal build after the audit, including if it fails:

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
```

The audit is deliberately opt-in rather than another required build in `verify:all`. The offline scanner tests run as part of the DX suite in normal verification.

## Release acceptance

- Check actual Git ignore rules and tracked files for local dotenv files, provider secrets and build artifacts. Example templates and public Studio mode files can be tracked when they contain no secrets. Do not print actual values or share a real environment file.
- Verify public published pages and Search; confirm real authenticated Presentation and draft updates still work with the Viewer token.
- Confirm provider-managed token roles and CI secret scope in Sanity/Vercel/GitHub. Never place credentials in `NEXT_PUBLIC_*` or `SANITY_STUDIO_*` settings.
- Review Draft Mode authorization and other integration authentication in Batch 1C.4, and environment preflight and templates in Batch 1C.5.

See [Environment inventory](ENVIRONMENT_INVENTORY.md), [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md), and [Testing](TESTING.md).
