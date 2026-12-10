# Contributing

Thanks for taking the time. Bug reports, ideas and pull requests are all
welcome. For a security problem, follow [SECURITY.md](SECURITY.md) instead of
opening an issue.

## Getting set up

You need Node.js 24 (`.nvmrc`) and npm. Docker, kind and kubectl are only
needed for the container and cluster checks.

```sh
npm ci
npm run dev
```

The repository also has a dev container definition, if you prefer not to
install anything locally.

## Before you open a pull request

```sh
npm run check       # formatting, lint, types, tests with coverage, build
npm run test:e2e    # end-to-end tests against the production build
```

The end-to-end tests need a browser: `npx playwright install chromium`, or set
`PLAYWRIGHT_CHANNEL=chrome` to use an installed Chrome.

If you touched the Dockerfile, the nginx configuration or the deployment
manifests:

```sh
docker build -t kubernetes-yaml-generator:local .
scripts/smoke-test-image.sh kubernetes-yaml-generator:local
scripts/verify-cluster.sh kubernetes-yaml-generator:local
```

CI runs all of the above.

## How the code is organised

Read [docs/architecture.md](docs/architecture.md) first. The short version:
`src/k8s` is the engine and must not import from React or touch the DOM;
`src/app` is the interface.

### Adding a security rule

1. Add the rule to `RULES` in `src/k8s/audit.ts`. Its `check` returns `null`
   when the resource passes, a sentence explaining what is wrong when it fails,
   and `undefined` when the rule does not apply to that resource.
2. Add tests to `src/k8s/audit.test.ts` for a passing and a failing case.
3. Document it in [docs/security-review.md](docs/security-review.md) — a test
   fails if a rule is missing from that page.

Pick the severity by consequence, not by how easy the fix is: _high_ for a
direct path to the node or to a credential, _medium_ for missing hardening,
_low_ for reliability and hygiene, _info_ for things to know that the manifest
cannot fix.

### Adding a resource kind

1. Model it in `src/k8s/schema.ts` and register it in `src/k8s/kinds.ts`.
2. Give it defaults in `src/k8s/defaults.ts`.
3. Build the manifest in `src/k8s/manifest/`.
4. Validate it in `src/k8s/validate.ts`.
5. Add its form under `src/app/editor/`.
6. Cover each step with tests, and consider a template that uses it.

### Changing generated manifests

`examples/` and `deploy/kubernetes/` are generated. After changing a builder or
a template, run `npm run manifests:update` and commit the result: the diff is
part of the review.

## Conventions

- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/):
  `feat(ui): …`, `fix(core): …`, `docs: …`, `ci: …`, `build: …`, `test: …`,
  `chore: …`. Write the subject in the imperative and explain the why in the
  body when it is not obvious.
- **Sign off** your commits (`git commit -s`), certifying the
  [Developer Certificate of Origin](https://developercertificate.org/).
- **Formatting** is Prettier's, **lint** is ESLint's; neither is up for debate
  in review. `npm run format` fixes the former.
- **Tests** come with the change. Coverage thresholds are enforced, but the
  point is behaviour: test what a user or a cluster would notice.
- **Dependencies** are added sparingly. Everything shipped to the browser is
  code users have to trust.

## Releasing

Maintainers: see [docs/releasing.md](docs/releasing.md).
