# Security review

Every project is reviewed as you edit it. The review is a set of rules that run
over the resources in the project (in the browser, like everything else) and
turn into a list of findings, a score and a grade.

The rules follow what a platform or security team checks before letting a
workload into a cluster: the
[Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/)
(Restricted profile), the Kubernetes
[security checklist](https://kubernetes.io/docs/concepts/security/security-checklist/)
and common production practice for availability.

## How the score works

A project starts at 100. Each finding subtracts a penalty that depends on its
severity, and the score never goes below 0.

| Severity | Penalty per finding |
| -------- | ------------------- |
| High     | 15                  |
| Medium   | 7                   |
| Low      | 3                   |
| Info     | 0                   |

| Score     | Grade |
| --------- | ----- |
| 90 to 100 | A     |
| 75 to 89  | B     |
| 60 to 74  | C     |
| 40 to 59  | D     |
| 0 to 39   | F     |

A rule is evaluated once per resource it applies to, so the same weakness in
three Deployments counts three times. The summary line ("23 of 26 checks
passed") counts those evaluations.

Rules look at the project as a whole, not only at one resource: a workload is
covered by a network policy only if a NetworkPolicy in the same namespace
selects its pods, a Service is checked against the ports of the workload it
selects, and so on.

## Rules

### High

A direct path to compromising the node or leaking a credential.

| Rule                   | Finding                                                                  | How to fix it                                                          |
| ---------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `run-as-non-root`      | Container may run as root <br>_Pod Security Standards, Restricted_       | Enable "Run as non-root" and use an image whose user is not root.      |
| `privilege-escalation` | Privilege escalation is allowed <br>_Pod Security Standards, Restricted_ | Turn off "Allow privilege escalation".                                 |
| `plaintext-secret`     | Credential written in plain text                                         | Store the value in a Secret and reference it with the "Secret" source. |

### Medium

Hardening that is missing, or a setting that makes an incident worse.

| Rule                        | Finding                                                                     | How to fix it                                                                                 |
| --------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `capabilities`              | Linux capabilities are not dropped <br>_Pod Security Standards, Restricted_ | Enable "Drop all capabilities".                                                               |
| `seccomp`                   | No seccomp profile <br>_Pod Security Standards, Restricted_                 | Enable the "RuntimeDefault" seccomp profile.                                                  |
| `read-only-root-filesystem` | Root filesystem is writable                                                 | Enable "Read-only root filesystem" and mount an emptyDir volume where the app needs to write. |
| `image-tag`                 | Image version is not pinned                                                 | Use a specific version tag, or a digest (image@sha256:…) for a fully reproducible rollout.    |
| `resource-requests`         | Resource requests are missing                                               | Set a CPU and a memory request close to what the container normally uses.                     |
| `memory-limit`              | Memory limit is missing                                                     | Set a memory limit.                                                                           |
| `network-policy`            | No network policy applies                                                   | Add a NetworkPolicy that selects these pods and only allows the traffic they need.            |
| `ingress-tls`               | Ingress serves plain HTTP                                                   | Enable TLS and reference a certificate secret.                                                |
| `pod-security-level`        | Namespace does not enforce a pod security level                             | Enforce "restricted", or "baseline" for workloads that cannot meet it yet.                    |
| `autoscaler-requests`       | Autoscaler target has no matching resource request                          | Set the CPU or memory request the autoscaler measures utilisation against.                    |

### Low

Reliability and hygiene: things that bite during an outage or a node drain.

| Rule                        | Finding                                       | How to fix it                                                                                      |
| --------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `readiness-probe`           | No readiness probe                            | Enable a readiness probe on an endpoint that reports whether the app can serve.                    |
| `liveness-probe`            | No liveness probe                             | Enable a liveness probe so a hung container is restarted.                                          |
| `service-account-token`     | API token is mounted                          | Turn off "Mount service account token" unless the app calls the Kubernetes API.                    |
| `default-namespace`         | Runs in the default namespace                 | Deploy into a dedicated namespace.                                                                 |
| `single-replica`            | Single replica                                | Run at least two replicas.                                                                         |
| `disruption-budget`         | No pod disruption budget                      | Add a PodDisruptionBudget that selects these pods.                                                 |
| `service-exposure`          | Service is reachable from outside the cluster | Prefer ClusterIP behind an Ingress, which gives you one place to terminate TLS and filter traffic. |
| `service-selector`          | Service selects no workload                   | Align the selector with the labels of the pods it should reach.                                    |
| `service-target-port`       | Target port is not exposed by the pods        | Point the target port at a container port number or name declared by the workload.                 |
| `ingress-backend`           | Ingress routes to an unknown service          | Route to a service and port defined in the same namespace.                                         |
| `policy-allows-all`         | Network policy rule allows everything         | Restrict the rule to a peer, a port, or both.                                                      |
| `service-account-automount` | Service account mounts its token by default   | Turn off token mounting here and opt in from the pods that need the API.                           |
| `autoscaler-target`         | Autoscaler target is not in this project      | Point the autoscaler at a workload defined in the same namespace.                                  |

### Info

Worth knowing, with nothing to fix in the manifest itself. No effect on the score.

| Rule                   | Finding                                   | How to fix it                                                                                                      |
| ---------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `unresolved-reference` | References resources outside this project | Make sure they exist in the cluster before applying, or add them to the project.                                   |
| `secret-in-manifest`   | Secret values are part of the manifest    | Do not commit this file. Use Sealed Secrets, SOPS or the External Secrets Operator to keep credentials out of Git. |

## What the defaults do

A new workload starts with the container settings the rules ask for, so the
hardening is there before you think about it:

- runs as a non-root user, with privilege escalation off, all Linux
  capabilities dropped and the `RuntimeDefault` seccomp profile;
- read-only root filesystem;
- CPU and memory requests, and a memory limit;
- no service account token mounted;
- two replicas for a Deployment.

CPU limits are left empty on purpose. A CPU limit throttles a container even
when the node has spare capacity, which shows up as latency; a request is
enough for the scheduler and for fair sharing under contention. Set one if your
cluster policy requires it.

What a form cannot know is left for you, and the review says so until it is
done. A blank Deployment scores 81 (B): it still needs a network policy, health
check endpoints, a namespace of its own and a disruption budget. The built-in
templates include all of that and score 100.

## What the review is not

It reads the manifests you are editing, nothing else. It does not scan images
for vulnerabilities, does not know your cluster's admission policies, and does
not replace a policy engine such as Kyverno or OPA Gatekeeper, or a scanner
such as Trivy or Kubescape, in your delivery pipeline. It moves the first round
of that feedback to the moment the manifest is written.

The manifests generated from the built-in templates are checked in this
repository against independent tools on every commit; see
[How it is verified](../README.md#how-it-is-verified).
