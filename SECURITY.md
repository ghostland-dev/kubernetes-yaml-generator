# Security Policy

## Supported versions

Security fixes are made on the latest release. The public instance at
<https://ghostland-dev.github.io/kubernetes-yaml-generator/> always runs the
current `main` branch.

| Version | Supported |
| ------- | --------- |
| 2.x     | Yes       |
| 1.x     | No        |

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub:
**[Report a vulnerability](https://github.com/ghostland-dev/kubernetes-yaml-generator/security/advisories/new)**.

Include what you can of the following:

- what the problem is and what an attacker gains from it;
- the steps, link or input that reproduce it;
- the version or commit, and the browser if it matters.

You can expect an acknowledgement within 3 working days and an assessment
within 10. If the report is accepted, a fix is released as soon as it is ready
and you are credited in the advisory, unless you prefer otherwise. If it is
declined, you get the reasoning.

## What is in scope

The application is static and has no backend, so the questions that matter are
about the page itself and what it produces:

- script execution or markup injection through a share link, stored project
  data or any form field;
- secret values reaching local storage, a share link or the network;
- a way around the Content Security Policy;
- generated manifests that are less safe than the interface says they are — a
  hardening switch that does not produce the corresponding field, or a security
  rule that passes when it should not;
- the container image, the deployment manifests and the build and release
  pipeline of this repository.

Out of scope: vulnerabilities in the container images referenced by the example
templates (they are placeholders for your own), and findings that require a
compromised browser or device.

## How the project protects its users

- **No data leaves the browser.** No backend, no analytics, no third-party
  requests. The Content Security Policy (`default-src 'none'`, scripts and
  styles from the same origin only) forbids outgoing connections outright.
- **Secrets are not persisted.** Secret values are stripped from the project
  saved in local storage and from share links.
- **Untrusted input is validated.** Share links and stored projects are parsed
  against strict schemas with size limits, and rejected as a whole otherwise.
- **Dependencies are pinned and watched.** A lockfile for npm, commit SHAs for
  GitHub Actions and digests for container images, kept current by Dependabot;
  `npm audit`, registry signature verification, Trivy and CodeQL run on every
  change and weekly.
- **Releases are verifiable.** Container images are signed with Sigstore and
  published with an SBOM and build provenance; see
  [docs/deployment.md](docs/deployment.md#verify-the-image).

More detail in [docs/architecture.md](docs/architecture.md#trust-boundaries).
