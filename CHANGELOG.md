# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Architecture view: an urbanisation map of the project and a 3D scene of the
  same plan, with automatic zones and quarters and optional reclassification.

## [2.0.0] - 2026-12-10

A rewrite. The generator now produces manifests that are valid and hardened by
default, and tells you why when they are not.

### Added

- Ten more resource kinds: StatefulSet, DaemonSet, Job, CronJob, Ingress,
  ServiceAccount, Namespace, HorizontalPodAutoscaler, PodDisruptionBudget and
  NetworkPolicy, next to Deployment, Service, ConfigMap, Secret and
  PersistentVolumeClaim.
- Security review: 28 rules based on the Pod Security Standards and production
  practice, with a score, a grade, and a fix for every finding.
- Live validation against the rules of the Kubernetes API, reported on the
  field concerned.
- Hardened defaults for every workload: non-root, read-only root filesystem,
  no capabilities, default seccomp profile, resource requests, memory limit.
- Templates: web application, API with configuration, PostgreSQL, scheduled
  backup, migration job, node agent, hardened namespace.
- New resources are pre-filled from the workload they relate to.
- Export as a single file or as a zip with one file per resource and a
  `kustomization.yaml`.
- Share links that carry the project in the URL fragment, without secret
  values.
- Undo and redo, a dark theme, keyboard navigation and a mobile layout.
- The project is saved in the browser between visits, without secret values.
- Container image running as non-root on a read-only root filesystem, for
  `linux/amd64` and `linux/arm64`, signed and published with an SBOM and build
  provenance.
- Kubernetes manifests to deploy the app, generated with the app.
- Documentation: architecture, security review, deployment, releasing,
  contributing and security policy.

### Changed

- Rebuilt on React 19, Vite 8, TypeScript 6 and Tailwind CSS 4.
- Manifests are written in apply order, and only with the fields that carry
  information.
- The site is deployed to GitHub Pages by GitHub Actions, only after every
  check has passed.
- CI now covers formatting, lint, types, unit and end-to-end tests, schema
  validation of the generated manifests, a deployment to a disposable cluster,
  and dependency, secret, misconfiguration and image scanning.

### Security

- Strict Content Security Policy: no inline code, no third-party origin, no
  outgoing connection.
- Fonts and icons are bundled; nothing is loaded from a CDN.
- GitHub Actions are pinned by commit SHA and run with least-privilege tokens;
  base images are pinned by digest.

### Removed

- The build output, screenshots and a stray Git submodule that were committed
  to the repository.
- The previous Dockerfile, which ran nginx as root on port 80.

## [1.0.0] - 2025-01-08

First version: forms for Deployment, Service, ConfigMap, Secret and
PersistentVolumeClaim.

[2.0.0]: https://github.com/ghostland-dev/kubernetes-yaml-generator/releases/tag/v2.0.0
[1.0.0]: https://github.com/ghostland-dev/kubernetes-yaml-generator/tree/51e25e0
