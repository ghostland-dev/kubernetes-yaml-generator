## What and why

<!-- What does this change, and what problem does it solve? Link the issue if there is one. -->

## How it was checked

<!-- Tests added or updated, manual steps, screenshots for anything visible. -->

## Checklist

- [ ] `npm run check` passes (formatting, lint, types, tests with coverage, build)
- [ ] `npm run test:e2e` passes when the interface or the build changed
- [ ] `npm run manifests:update` was run when a manifest builder or a template changed, and the diff under `examples/` and `deploy/` is intended
- [ ] A new security rule comes with a passing and a failing test, and is listed in `docs/security-review.md`
- [ ] Commits follow [Conventional Commits](https://www.conventionalcommits.org/) and are signed off (`git commit -s`)
