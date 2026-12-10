#!/usr/bin/env bash
#
# Applies the generated manifests to a real API server, in a disposable kind
# cluster: the examples have to be accepted, and the application has to roll
# out from `deploy/kubernetes` under the Restricted Pod Security Standard with
# its NetworkPolicy enforced.
#
#   scripts/verify-cluster.sh [image]
#
# Creates the cluster `kyg-verify` with a kubeconfig of its own, so the
# current kubectl context is never touched, and deletes it afterwards.
#
set -euo pipefail

cd "$(dirname "$0")/.."

CLUSTER="kyg-verify"
DEPLOYMENT="deploy/kubernetes/k8s-yaml-generator.deployment.yaml"
# The image reference the Deployment asks for.
WANTED="$(awk '$1 == "image:" { print $2; exit }' "$DEPLOYMENT")"
IMAGE="${1:-kubernetes-yaml-generator:local}"
NAMESPACE="k8s-yaml-generator"

KUBECONFIG="$(mktemp)"
export KUBECONFIG

cleanup() {
  kind delete cluster --name "$CLUSTER" >/dev/null 2>&1 || true
  rm -f "$KUBECONFIG"
}
trap cleanup EXIT

fail() {
  echo "FAIL  $*" >&2
  kubectl get pods --all-namespaces >&2 || true
  exit 1
}
pass() { echo "ok    $*"; }

kind create cluster --name "$CLUSTER" --wait 120s

echo "--- Examples"
for file in examples/*.yaml; do
  # Namespaces a template relies on without creating them itself.
  while read -r namespace; do
    kubectl get namespace "$namespace" >/dev/null 2>&1 ||
      grep --quiet --line-regexp "  name: $namespace" "$file" ||
      kubectl create namespace "$namespace" >/dev/null
  done < <(awk '$1 == "namespace:" { print $2 }' "$file" | sort -u)
  kubectl apply --filename "$file" >/dev/null || fail "$file was rejected"
  pass "$file is accepted by the API server"
done

echo "--- Application"
docker tag "$IMAGE" "$WANTED"
kind load docker-image "$WANTED" --name "$CLUSTER" >/dev/null
kubectl apply --kustomize deploy/kubernetes >/dev/null
kubectl --namespace "$NAMESPACE" rollout status deployment/k8s-yaml-generator --timeout=180s >/dev/null ||
  fail "the deployment did not become ready"
pass "rolls out under the Restricted Pod Security Standard"

# A one-off pod that asks the Service for its health endpoint.
probe() {
  kubectl --namespace "$1" run "probe-$RANDOM" --rm --stdin --restart=Never --quiet \
    --image="$WANTED" --command -- \
    wget -q -T 5 -O - "http://k8s-yaml-generator.$NAMESPACE.svc/healthz" 2>/dev/null
}

kubectl create namespace ingress-nginx >/dev/null
# The network plugin needs a moment to learn about a new pod: until then the
# policy drops its traffic, so the allowed path is given a few attempts.
reachable=""
for _ in 1 2 3 4 5 6; do
  if [ "$(probe ingress-nginx || true)" = "ok" ]; then
    reachable="yes"
    break
  fi
done
[ -n "$reachable" ] || fail "the ingress controller namespace cannot reach the Service"
pass "is reachable from the ingress controller namespace"

if probe default >/dev/null; then
  fail "the NetworkPolicy lets other namespaces in"
fi
pass "is closed to every other namespace"

version="$(kubectl get nodes --output jsonpath='{.items[0].status.nodeInfo.kubeletVersion}')"
echo "The manifests work on Kubernetes $version."
