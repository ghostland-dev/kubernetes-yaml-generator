import { createResource } from '../k8s/defaults';
import { isWorkload, type Kind, type Resource, type Workload } from '../k8s/schema';

/**
 * The workload a new resource most likely belongs to: the selected one, or
 * the one sharing a name with the selection, or the only one there is.
 */
function contextWorkload(
  resources: readonly Resource[],
  selected: Resource | null,
): Workload | null {
  if (selected && isWorkload(selected)) return selected;
  const workloads = resources.filter(isWorkload);
  if (selected) {
    const sibling = workloads.find(
      (workload) => workload.name === selected.name && workload.namespace === selected.namespace,
    );
    if (sibling) return sibling;
  }
  return workloads.length === 1 ? (workloads[0] ?? null) : null;
}

function uniqueName(resources: readonly Resource[], kind: Kind, namespace: string, name: string) {
  const taken = new Set(
    resources
      .filter(
        (resource) =>
          resource.kind === kind &&
          // Cluster-scoped names are unique across the whole cluster.
          (kind === 'Namespace' || resource.namespace === namespace),
      )
      .map((resource) => resource.name),
  );
  if (!taken.has(name)) return name;
  let suffix = 2;
  while (taken.has(`${name}-${suffix}`)) suffix += 1;
  return `${name}-${suffix}`;
}

/**
 * Creates a resource that already fits the project: same namespace as what
 * is being worked on and, for the kinds that point at a workload, wired to it.
 */
export function createSeeded(
  kind: Kind,
  resources: readonly Resource[],
  selected: Resource | null,
): Resource {
  const workload = contextWorkload(resources, selected);
  const anchor = workload ?? selected ?? resources[0] ?? null;
  const namespace = anchor
    ? anchor.kind === 'Namespace'
      ? anchor.name
      : anchor.namespace
    : 'default';

  if (kind === 'Namespace') {
    const name = namespace === 'default' ? 'production' : namespace;
    return createResource(kind, { name: uniqueName(resources, kind, '', name) });
  }

  // Selectors and references are derived from the workload's name; the
  // resource's own name is made unique afterwards so they keep pointing at it.
  const base = workload?.name ?? 'app';
  let resource: Resource = createResource(kind, { name: base, namespace });

  if (workload) {
    if (resource.kind === 'Service' && workload.pod.ports.length > 0) {
      resource = {
        ...resource,
        ports: workload.pod.ports.map((port, index) => ({
          name: port.name,
          // The conventional port for the first one, the container's own for the rest.
          port: index === 0 && port.protocol === 'TCP' ? 80 : port.containerPort,
          targetPort: port.name || String(port.containerPort),
          protocol: port.protocol,
          nodePort: null,
        })),
      };
    }
    if (
      resource.kind === 'HorizontalPodAutoscaler' &&
      (workload.kind === 'Deployment' || workload.kind === 'StatefulSet')
    ) {
      resource = { ...resource, targetKind: workload.kind };
    }
  }

  if (resource.kind === 'Ingress') {
    const service = resources.find(
      (other) => other.kind === 'Service' && other.namespace === namespace && other.name === base,
    );
    const port = service?.kind === 'Service' ? service.ports[0]?.port : undefined;
    if (port !== undefined) {
      resource = {
        ...resource,
        rules: resource.rules.map((rule) => ({ ...rule, servicePort: port })),
      };
    }
  }

  return { ...resource, name: uniqueName(resources, kind, namespace, base) };
}
