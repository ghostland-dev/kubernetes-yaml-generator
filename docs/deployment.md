# Deployment

The build output is a folder of static files. Three ways to serve it are
maintained in this repository.

## GitHub Pages

The public instance at <https://ghostland-dev.github.io/kubernetes-yaml-generator/>
is deployed by the [`CI` workflow](../.github/workflows/ci.yml): after every
check has passed on `main`, the `deploy` job publishes the build and then
fetches the live page to confirm it is being served.

To do the same in a fork, set **Settings → Pages → Source** to _GitHub Actions_.
No other configuration is needed: asset URLs are relative, so the site works
under any path.

## Container image

Releases publish `ghcr.io/ghostland-dev/kubernetes-yaml-generator` for
`linux/amd64` and `linux/arm64`. Tags follow the version (`2.0.0`, `2.0`);
there is no `latest`, so a deployment always names what it runs.

```sh
docker run --rm -p 8080:8080 --read-only --tmpfs /tmp --cap-drop ALL \
  ghcr.io/ghostland-dev/kubernetes-yaml-generator:2.0.0
```

What the image is:

- nginx from `nginxinc/nginx-unprivileged` (Alpine, slim variant), pinned by
  digest, with operating system patches applied at build time;
- runs as user `101`, listens on `8080`, writes only to `/tmp`;
- answers `GET /healthz` for probes;
- sends a Content Security Policy and the other security headers with every
  response (`docker/security-headers.conf`), caches hashed assets for a year
  and revalidates the page itself.

`Strict-Transport-Security` is intentionally not set by the container: it
belongs to whatever terminates TLS in front of it.

### Verify the image

Images are signed with [Sigstore](https://docs.sigstore.dev/) using the
identity of the release workflow — there is no long-lived signing key — and
carry an SBOM and SLSA build provenance.

```sh
cosign verify ghcr.io/ghostland-dev/kubernetes-yaml-generator:2.0.0 \
  --certificate-identity "https://github.com/ghostland-dev/kubernetes-yaml-generator/.github/workflows/release.yml@refs/tags/v2.0.0" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com

gh attestation verify oci://ghcr.io/ghostland-dev/kubernetes-yaml-generator:2.0.0 \
  --repo ghostland-dev/kubernetes-yaml-generator
```

### Build it locally

```sh
docker build -t kubernetes-yaml-generator:local .
scripts/smoke-test-image.sh kubernetes-yaml-generator:local
```

The script starts the image under the restrictions above and checks what it
serves and the headers it sends.

## Kubernetes

[`deploy/kubernetes`](../deploy/kubernetes) holds a kustomization generated
with the tool itself:

| Resource                | Notes                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------ |
| Namespace               | `k8s-yaml-generator`, enforcing the Restricted Pod Security Standard                 |
| Deployment              | 2 replicas, non-root, read-only root filesystem with an `emptyDir` on `/tmp`, probes |
| Service                 | ClusterIP, port 80 to the container's 8080                                           |
| Ingress                 | Class `nginx`, TLS, host `k8s-yaml-generator.example.com`                            |
| HorizontalPodAutoscaler | 2 to 6 replicas on CPU utilisation                                                   |
| PodDisruptionBudget     | Keeps a pod available during node maintenance                                        |
| NetworkPolicy           | Ingress only from the `ingress-nginx` namespace on port 8080; all egress denied      |

Before applying, adapt it to your cluster. The usual way is an overlay:

```yaml
# kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - github.com/ghostland-dev/kubernetes-yaml-generator/deploy/kubernetes?ref=v2.0.0
patches:
  - target:
      kind: Ingress
      name: k8s-yaml-generator
    patch: |
      - op: replace
        path: /spec/rules/0/host
        value: yaml.example.org
      - op: replace
        path: /spec/tls/0/hosts/0
        value: yaml.example.org
```

```sh
kubectl apply -k .
kubectl -n k8s-yaml-generator rollout status deployment/k8s-yaml-generator
```

Things to check for your environment:

- **Ingress controller.** The Ingress class and the namespace allowed by the
  NetworkPolicy assume ingress-nginx in `ingress-nginx`. Change both if you use
  another controller.
- **TLS certificate.** The Ingress references the secret
  `k8s-yaml-generator-tls`. Create it, or let cert-manager do so by adding its
  annotation.
- **Autoscaling.** The HorizontalPodAutoscaler needs metrics-server.
- **Network policy.** It is only enforced if your network plugin supports
  NetworkPolicy.

`scripts/verify-cluster.sh` runs this deployment end to end in a disposable
[kind](https://kind.sigs.k8s.io/) cluster with its own kubeconfig, and checks
that the Service is reachable from the ingress namespace and from nowhere else.
CI runs it on every commit.

## Any other static host

```sh
npm ci
npm run build
```

Upload `dist/`. If the host lets you set response headers, send the ones in
[`docker/security-headers.conf`](../docker/security-headers.conf); the Content
Security Policy is already in the page either way.
