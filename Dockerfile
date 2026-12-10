# Base images are pinned by digest so a build is reproducible and a changed
# upstream tag cannot slip in unnoticed. Dependabot keeps the digests current.

# --- Build -------------------------------------------------------------------
# The output is static files, the same for every architecture: build them once,
# on the machine's own platform, instead of under emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS build

WORKDIR /app

# Dependencies first: this layer is reused until the lockfile changes.
# Lifecycle scripts are skipped so a compromised package cannot run code here.
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

COPY . .
RUN npm run build

# --- Runtime -----------------------------------------------------------------
# nginx without root: listens on 8080 and writes only under /tmp, so the
# container runs with a read-only root filesystem and no capabilities.
# The slim variant leaves out curl, libxml2 and the dynamic modules, none of
# which a static file server needs.
FROM nginxinc/nginx-unprivileged:1.31-alpine-slim@sha256:a8cb0f33d51fa107c96fd2bd3a71aaf564ec131e9d2bdf8700944f0ed8b170d7

# Pick up the operating system patches published since the base image was
# built (pinning each package version instead would freeze known CVEs in),
# and drop the placeholder pages the base image ships.
USER root
# hadolint ignore=DL3017
RUN apk upgrade --no-cache \
    && rm -rf /usr/share/nginx/html/*
# Numeric, so Kubernetes can verify runAsNonRoot without resolving a user name.
USER 101:101

LABEL org.opencontainers.image.title="Kubernetes YAML Generator" \
      org.opencontainers.image.description="Secure-by-default Kubernetes manifests with live validation and a built-in security review." \
      org.opencontainers.image.source="https://github.com/ghostland-dev/kubernetes-yaml-generator" \
      org.opencontainers.image.licenses="MIT"

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --quiet --spider http://127.0.0.1:8080/healthz || exit 1
