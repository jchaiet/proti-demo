# Sanity credential permissions — Batch 1C.2

Proti supports public Content Lake datasets for published website content. Do not give a runtime token additional permissions merely to satisfy local provisioning. Token role assignment is a provider-side security boundary, not a property that the application can infer from a variable name.

## Credential matrix

| Credential               | Consumer                                                                       | Recommended role / permissions                                                     | Where to configure                                                                 |
| ------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| None                     | Published website, Search, revalidation dependency queries                     | Anonymous published reads                                                          | No token                                                                           |
| `SANITY_API_READ_TOKEN`  | Draft Mode, draft/raw fetch, Sanity Live, optional connectivity authentication | Dedicated Viewer (read-only)                                                       | Web server environment; intentionally passed to Draft Mode browsers by Sanity Live |
| `SANITY_API_WRITE_TOKEN` | Poll GET and POST; legacy seed fallback                                        | Dedicated Editor on standard plans, or narrower Poll role where available          | Web server only when Polls are enabled; legacy local seed fallback                 |
| `SANITY_API_SEED_TOKEN`  | `proti:seed` only                                                              | Distinct Editor-capable provisioning credential; read, create and required updates | Root `.env.local` or command environment; never deployed                           |

Sanity's built-in Viewer and Editor robot tokens are available on all plans. Document-scoped custom roles are Enterprise features. See the [Sanity roles documentation](https://www.sanity.io/docs/content-lake/roles-concepts), [token documentation](https://www.sanity.io/docs/content-lake/http-auth), and [Next.js client guidance](https://www.sanity.io/docs/nextjs/configure-sanity-client-nextjs).

## Create and configure the tokens

1. Open [Sanity Manage](https://www.sanity.io/manage), select the **new project's** settings, then open **API → Tokens**.
2. Add a project API token for each feature you intend to use. Assign the permission shown below; the names are suggested labels, not built-in token types.
3. Copy each token when it is created, and paste it into its corresponding local environment entry. Sanity only displays the token value once.

| Suggested name | Sanity permission | Variable                 | Local file        | When needed                             |
| -------------- | ----------------- | ------------------------ | ----------------- | --------------------------------------- |
| Proti Preview  | Viewer            | `SANITY_API_READ_TOKEN`  | `web/.env.local`  | Draft Mode / Visual Editing (read-only) |
| Proti Polls    | Editor            | `SANITY_API_WRITE_TOKEN` | `web/.env.local`  | Poll voting (optional)                  |
| Proti Seed     | Editor            | `SANITY_API_SEED_TOKEN`  | Root `.env.local` | Initial Site / starter content creation |

Use the seed token only for provisioning. The initializer generates the root file with a blank entry and ensures it is Git-ignored. Do not add the seed token to `web/.env.local`, Studio, Vercel or CI build environments. Never commit tokens. Once content is seeded, you can revoke the seed token and clear the local entry. You do not need a Poll token if Polls are disabled. An existing Editor-capable write token remains a supported fallback for local seeding, but independent credentials are preferred.

See [Sanity's token creation instructions](https://www.sanity.io/docs/content-lake/http-auth).

## Preview credential

Keep the existing `defineLive` serverToken/browserToken configuration. The browser token is deliberately delivered to Draft Mode clients; anyone able to access that preview can potentially obtain it. Never use an Editor, provisioning, administrator or other write-capable token there. A distinct second Viewer token with identical privileges would facilitate independent rotation but would not reduce the privileges of the exposed browser credential. A server-side relay is a separate architectural option, not required in this batch. Review access to draft content and preview authentication. Do not store any credential in a `NEXT_PUBLIC_*` or `SANITY_STUDIO_*` setting.

## Poll credential

The runtime calls `withConfig` using only `SANITY_API_WRITE_TOKEN` and the published perspective. It checks a published Page/Blog for eligible Poll options, reads the `pollResult` by ID, creates a missing result and increments an option. On standard plans use a dedicated Editor token, never an administrator or personal token. This is broader than Poll-only write access: a leaked token can affect other project documents. Separate token issuance improves rotation and revocation, not permission scope.

If custom roles are available, configure a robot-compatible role scoped to the intended dataset with read access to the published `page` and `blog` documents and read/create/update access to `pollResult` documents (IDs start with `pollResult.`). No unrelated writes, delete, dataset administration or project administration are needed by the current route. Do not also assign a broader role, as permissions are additive. Validate the actual role with a non-production dataset: first vote, subsequent vote, GET tally and duplicate-cookie check; verify that unrelated content writes are denied. This is a permission design, not an automatically provisioned or live-tested role.

If Polls are not enabled, omit the deployed write token. A rendered Poll without required configuration returns 503 by design; do not supply a broader token to suppress a diagnostic.

## Provisioning and migration

`proti:seed` selects the first nonblank, trimmed credential in this order:

1. `SANITY_API_SEED_TOKEN` from the command environment.
2. `SANITY_API_SEED_TOKEN` from root `.env.local`.
3. `SANITY_API_WRITE_TOKEN` from the command environment (legacy).
4. `SANITY_API_WRITE_TOKEN` from `web/.env.local` (legacy).

For normal local setup, add the Editor token to the generated **root** `.env.local` (not the Web or Studio file):

```dotenv
SANITY_API_SEED_TOKEN=
```

Then run `pnpm proti:seed` or `pnpm proti:seed --starter-content` from the repository root. The legacy path emits a migration warning; a rejected dedicated credential is not retried with another token. The read token is never used for provisioning. The seed token is never loaded from Web or Studio dotenv. If you prefer not to store it on disk, use the following Bash subshell instead (input is not echoed or put in command history):

```bash
(
  read -rs -p 'Sanity seed token: ' SANITY_API_SEED_TOKEN
  printf '\n'
  if [ -n "$SANITY_API_SEED_TOKEN" ]; then
    export SANITY_API_SEED_TOKEN
    pnpm proti:seed
  fi
)
```

Add `--starter-content` only when intentionally provisioning starter documents. Seeding changes content; do not run it solely to verify credential separation against production. The subshell confines the exported variable to that invocation and its children. Existing local write-token setups continue to work without modification. Rotate or revoke obsolete tokens after confirming the replacements work.

## Read-only diagnostics

`proti:check` uses the first nonblank read token from its process environment or `web/.env.local`, otherwise anonymous reads. It never uses the write or seed credential, including after a failed read. An authenticated check does not prove public website access; verify the published site separately. Both CLI commands omit upstream HTTP error bodies from diagnostics. The `PROTI_SANITY_API_BASE_URL` override is restricted to numeric loopback in test mode with reserved synthetic credentials or anonymous access, and redirects are rejected. Leave it unset for real credentials. See [Secret exposure regression](SECRET_EXPOSURE.md).

## Acceptance

- In Sanity Manage, verify token role, project, and scope; use separate credentials. Do not share token values.
- Ensure only required Web credentials are deployed. No seed credential in the deployment or Studio.
- Verify public Pages/Search, Draft Mode/Visual Editing and live updates, and Polls if configured.
- Run `node --test scripts/proti-seed.test.mjs scripts/proti-check.test.mjs` for mocked credential selection and error handling. These tests cannot determine live provider permissions.
- Run Web fetch and Poll regression tests and `pnpm verify:all`. Run the opt-in [Secret exposure regression](SECRET_EXPOSURE.md) for public build and response checks. Environment template/preflight changes remain later Batch 1C work.

See [Environment inventory](ENVIRONMENT_INVENTORY.md), [Project initialization](PROJECT_INITIALIZATION.md) and [Deployment](DEPLOYMENT.md).
