# KEG - Kubernetes YAML Generator

[![CI](https://github.com/ghostland-dev/kubernetes-yaml-generator/actions/workflows/ci.yml/badge.svg)](https://github.com/ghostland-dev/kubernetes-yaml-generator/actions/workflows/ci.yml)
[![Security](https://github.com/ghostland-dev/kubernetes-yaml-generator/actions/workflows/security.yml/badge.svg)](https://github.com/ghostland-dev/kubernetes-yaml-generator/actions/workflows/security.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ghostland-dev/kubernetes-yaml-generator/badge)](https://scorecard.dev/viewer/?uri=github.com/ghostland-dev/kubernetes-yaml-generator)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Describe a workload in a form and get clean, validated Kubernetes manifests that
are secure by default, with a security review alongside them as you type.

**[Open the app →](https://ghostland-dev.github.io/kubernetes-yaml-generator/)**

It runs entirely in your browser: there is no backend, no account, and nothing
you enter leaves the page.

![The editor on the left, the generated YAML on the right](docs/assets/editor.png)

## Why

Writing a Deployment by hand is easy. Writing one that a platform team will let
into production (non-root, read-only filesystem, capabilities dropped, resource
requests, probes, a network policy, a disruption budget) means remembering a
dozen fields across five resources, and getting the labels to line up between
them. This tool starts from that hardened baseline and tells you, with a reason
and a fix, whenever a change moves away from it.

## Features

- **15 resource kinds**, from Namespace to NetworkPolicy; see
  [What it generates](#what-it-generates).
- **Secure by default.** New workloads run as non-root with a read-only root
  filesystem, no capabilities, the default seccomp profile, resource requests
  and a memory limit.
- **Security review.** 28 rules based on the Pod Security Standards and
  production practice score the project from 0 to 100, explain each finding and
  say how to fix it. See [docs/security-review.md](docs/security-review.md).
- **Validation as you type.** Names, labels, image references, quantities,
  ports, cron schedules and more are checked against the rules of the
  Kubernetes API, with the error shown on the field it concerns.
- **Resources that know about each other.** Add a Service next to a Deployment
  and it selects its pods and targets its ports; the same goes for an Ingress,
  an autoscaler, a disruption budget or a network policy.
- **Templates** for common stacks: web application, API with configuration,
  PostgreSQL, scheduled backup, migration job, node agent, hardened namespace.
- **Export your way.** Copy, download one file, or download a zip with one file
  per resource and a `kustomization.yaml`, ready for `kubectl apply -k`.
- **Share by link.** The whole project is encoded in the URL fragment, which
  browsers never send to a server. Secret values are left out.
- **Architecture view.** The project as an urbanisation plan of the information system (zones,
  quarters and flows) and the same plan in 3D, with drag to turn, zoom and a
  full-screen mode for demos. Placement is automatic; a resource can be moved
  to another zone or quarter.
- **Comfortable to use.** Undo and redo, light and dark themes, keyboard
  navigation, and a layout that works on a phone.

![The security review, with findings and how to fix them](docs/assets/security-review.png)

## What it generates

| Group                   | Kinds                                            |
| ----------------------- | ------------------------------------------------ |
| Workloads               | Deployment, StatefulSet, DaemonSet, Job, CronJob |
| Networking              | Service, Ingress, NetworkPolicy                  |
| Configuration & storage | ConfigMap, Secret, PersistentVolumeClaim         |
| Scaling & resilience    | HorizontalPodAutoscaler, PodDisruptionBudget     |
| Cluster                 | Namespace, ServiceAccount                        |

Manifests use the current stable API versions (`apps/v1`, `batch/v1`,
`networking.k8s.io/v1`, `autoscaling/v2`, `policy/v1`) and are written in the
order they should be applied. The files under [`examples/`](examples) are the
output of the built-in templates, unedited.

## Privacy and security

- **No backend.** The app is a set of static files. It makes no network request
  after loading, and its Content Security Policy forbids any
  (`default-src 'none'`, no inline code, no third-party origin).
- **Secrets stay in the tab.** Values typed into a Secret are written to the
  YAML you export, and nowhere else: they are stripped from the project saved
  in your browser's local storage and from share links.
- **No tracking**, no analytics, no fonts or scripts from a CDN.

The security policy and how to report a vulnerability are in
[SECURITY.md](SECURITY.md).

## Run it yourself

### Locally

Requires Node.js 24.

```sh
git clone https://github.com/ghostland-dev/kubernetes-yaml-generator.git
cd kubernetes-yaml-generator
npm ci
npm run dev
```

### As a container

Each release publishes a signed image for `linux/amd64` and `linux/arm64`. It
runs as an unprivileged user on a read-only root filesystem:

```sh
docker run --rm -p 8080:8080 --read-only --tmpfs /tmp --cap-drop ALL \
  ghcr.io/ghostland-dev/kubernetes-yaml-generator:2.0.0
```

Then open <http://localhost:8080>.

### On Kubernetes

The manifests in [`deploy/kubernetes`](deploy/kubernetes) were generated with
the tool itself: a Deployment under the Restricted Pod Security Standard, with a
Service, an Ingress, an autoscaler, a disruption budget and a network policy.

```sh
kubectl apply -k "github.com/ghostland-dev/kubernetes-yaml-generator/deploy/kubernetes?ref=v2.0.0"
```

Change the host name of the Ingress first. [docs/deployment.md](docs/deployment.md)
covers this, verifying the image signature, and hosting the static files
anywhere else.

## Development

| Command                    | What it does                                                   |
| -------------------------- | -------------------------------------------------------------- |
| `npm run dev`              | Start the development server                                   |
| `npm run check`            | Formatting, lint, types, tests with coverage, production build |
| `npm test`                 | Unit and component tests                                       |
| `npm run test:e2e`         | End-to-end tests against the production build                  |
| `npm run manifests:update` | Regenerate `examples/` and `deploy/` from the templates        |
| `npm run screenshots`      | Regenerate the images in this README from the running app      |
| `npm run build`            | Type-check and build into `dist/`                              |

The code is split in two: `src/k8s` is the engine (data model, defaults,
manifest builders, validation, security rules, export) and has no dependency
on React or the DOM; `src/app` is the interface on top of it.
[docs/architecture.md](docs/architecture.md) explains how the pieces fit, and
[CONTRIBUTING.md](CONTRIBUTING.md) how to add a resource kind or a rule.

## How it is verified

Every commit goes through the pipeline in [`.github/workflows`](.github/workflows),
and only a commit on `main` that passes all of it is deployed.

| Stage             | What runs                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Code              | Prettier, ESLint (strict, type-checked), TypeScript in strict mode                                                                               |
| Tests             | Vitest and Testing Library, with coverage thresholds of 95% lines and 90% branches                                                               |
| End to end        | Playwright drives the production build, desktop and mobile, and fails on any console error, which is how a CSP violation would show up           |
| Manifests         | Generated files are checked by kubeconform against the Kubernetes schemas, then applied to a real API server in a disposable kind cluster        |
| Container         | hadolint, a Trivy vulnerability scan, and a run under the same restrictions as in production, checking the security headers it sends             |
| Cluster           | The image is deployed from `deploy/kubernetes` under the Restricted Pod Security Standard, and its NetworkPolicy is tested from two namespaces   |
| Supply chain      | `npm audit` with registry signature verification, dependency review on pull requests, Trivy (vulnerabilities, secrets, misconfiguration), CodeQL |
| Repository health | OpenSSF Scorecard; actions pinned by commit SHA, base images by digest, least-privilege workflow tokens; Dependabot keeps the pins moving        |
| Release           | Multi-architecture image signed with Sigstore, published with an SBOM and SLSA build provenance                                                  |

The two scripts behind the container and cluster stages run the same way on a
laptop: [`scripts/smoke-test-image.sh`](scripts/smoke-test-image.sh) and
[`scripts/verify-cluster.sh`](scripts/verify-cluster.sh).

## Scope and limitations

- One container per pod: init containers and sidecars are not modelled.
- Built-in kinds only: no custom resources, no Helm chart output.
- It generates manifests; it does not read existing YAML back in. Projects are
  reopened from the browser's storage or from a share link.
- Validation covers what can be known from the manifest. It does not replace a
  server-side dry run against your cluster, whose admission policies and
  installed versions it cannot see.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md);
changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © [Ismail Mouyahada](https://www.ismail-mouyahada.com) ·
[GitHub](https://github.com/ghostland-dev)
