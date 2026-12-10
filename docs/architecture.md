# Architecture

The application is a static single-page app. There is no server-side code: the
build output is HTML, CSS, JavaScript and fonts, and everything described here
happens in the browser.

## Two layers

```
src/
├── k8s/      The engine. Pure TypeScript: no React, no DOM.
├── state/    Project state: reducer with undo/redo, persistence, share links.
├── app/      The interface: editor forms, output panel, catalogue.
└── ui/       Small presentational building blocks (fields, buttons, modal).
```

The rule that keeps the code easy to reason about: **`src/k8s` knows nothing
about the interface.** Everything that makes the tool correct — what a manifest
looks like, whether an input is valid, whether a setting is safe — lives there
as plain functions over plain data, and is tested without rendering anything.

## From a form to a file

```
 form input ──▶ Resource model ──▶ toManifest() ──▶ toYaml() ──▶ text
                      │
                      ├──▶ validateAll()  ──▶ issues shown on the fields
                      └──▶ audit()        ──▶ findings, score, grade
```

| Step      | Module             | Role                                                                                                                                                  |
| --------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model     | `k8s/schema.ts`    | A [zod](https://zod.dev) schema per kind, describing what the form holds — including half-typed input                                                 |
| Catalogue | `k8s/kinds.ts`     | API version, group, documentation link and apply order of each kind                                                                                   |
| Defaults  | `k8s/defaults.ts`  | `createResource(kind)`: a new resource with the hardened settings                                                                                     |
| Build     | `k8s/manifest/`    | `toManifest(resource)`: the Kubernetes API object, with empty and default-valued fields left out                                                      |
| Serialise | `k8s/yaml.ts`      | One document per resource, in apply order. Values YAML 1.1 would misread (`yes`, `on`, `0777`) are quoted, because that is how Kubernetes parses them |
| Validate  | `k8s/validate.ts`  | `validateAll(resources)`: issues as `{ path, message }`, where `path` points at a form field                                                          |
| Review    | `k8s/audit.ts`     | `audit(resources)`: the [security review](security-review.md)                                                                                         |
| Export    | `k8s/export.ts`    | File names, the `kustomization.yaml`, the zip archive                                                                                                 |
| Share     | `k8s/share.ts`     | Encoding a project into a URL fragment and reading one back                                                                                           |
| Templates | `k8s/templates.ts` | Ready-made projects, and the stack this repository deploys itself with                                                                                |

### The model is not the manifest

A `Resource` is deliberately flatter than the API object it produces. A
Deployment model has `replicas`, a `pod` with an `image`, a list of `ports`, a
`security` block of booleans; `toManifest` turns that into the nested
`spec.template.spec.containers[0].securityContext…` structure Kubernetes
expects. Two things follow:

- Forms bind to simple fields, and the knowledge of where each one goes in the
  API lives in one place.
- Invalid states that the API allows but nobody wants — a selector that does
  not match the pod template's labels, for instance — cannot be expressed. The
  label `app.kubernetes.io/name` is set from the resource name and used as the
  selector everywhere.

### Resources are reviewed together

Validation and the security review receive the whole project, not one resource
at a time. That is what makes cross-resource checks possible: a Service whose
target port no workload exposes, an Ingress that routes to a Service that is
not there, a workload no NetworkPolicy selects.

The same knowledge is used when adding a resource (`app/seed.ts`): a new
Service created while a Deployment is selected starts with that Deployment's
name, namespace and ports.

## State

`state/project.ts` is a reducer over `{ resources, selectedId }` wrapped in an
undo/redo history. Consecutive edits to the same resource collapse into one
history entry, so undo steps back by intention rather than by keystroke.
Resources are always kept in apply order.

`state/useProject.ts` connects the reducer to the outside world:

- **Persistence.** The project is saved to `localStorage` on every change and
  restored on load.
- **Share links.** A project opened from `#project=…` is loaded as a new
  history entry, so undo brings back what was there before, and the fragment
  is removed from the address bar.

## Trust boundaries

The app has no server to protect, but it does read data it did not produce: a
share link can come from anyone, and `localStorage` can hold anything.

- Both inputs go through the same zod schemas as the forms, with size limits.
  Anything that does not parse is rejected as a whole, with a notice; the
  current project is left untouched.
- Imported resources get new identifiers, so a link cannot collide with or
  overwrite existing entries.
- Secret values are removed before a project is written to `localStorage` or
  encoded into a link (`redactSecrets`). They exist in memory and in the files
  the user exports, nowhere else.
- All output is rendered as text by React; nothing is injected as HTML. The
  YAML highlighter (`app/output/highlight.ts`) produces tokens, not markup.
- The Content Security Policy (`config/content-security-policy.ts`) allows
  scripts, styles, fonts and images from the app's own origin and nothing else:
  no inline code, no `eval`, no outgoing connection. It ships in the page as a
  `<meta>` tag, and again as a response header from the container image, which
  adds `frame-ancestors 'none'`.

## Generated files in the repository

`examples/` and `deploy/kubernetes/` are written by the engine, from the
templates in `k8s/templates.ts`. A test (`k8s/examples.test.ts`) fails when the
files on disk differ from what the code produces, so a change to a builder
always shows up in review as a change to real manifests. `npm run
manifests:update` rewrites them.

CI then treats those files as any other Kubernetes configuration: schema
validation, a misconfiguration scan, and a deployment to a disposable cluster.
The generator is tested by handing its output to tools it did not write.

## Build

[Vite](https://vite.dev) builds the app with relative asset URLs (`base: './'`),
so the same `dist/` works under a sub-path on GitHub Pages, at the root of the
container image, or on any static host. Assets are never inlined, fonts are
bundled from npm packages rather than fetched from a CDN, and third-party code
is split into its own chunk so application releases do not invalidate it in
caches.
