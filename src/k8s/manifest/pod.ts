import type { EnvVar, PodModel, Probe, Volume, VolumeClaim } from '../schema';
import { splitArgs } from '../util';

/** `undefined` instead of an empty list, so the key is left out of the YAML. */
export function nonEmpty<T>(items: T[]): T[] | undefined {
  return items.length > 0 ? items : undefined;
}

/** `undefined` instead of an object whose values are all undefined. */
export function defined<T extends object>(object: T): T | undefined {
  return Object.values(object).some((value) => value !== undefined) ? object : undefined;
}

function env(variable: EnvVar) {
  const ref = { name: variable.refName, key: variable.refKey };
  switch (variable.source) {
    case 'value':
      return { name: variable.name, value: variable.value };
    case 'secret':
      return { name: variable.name, valueFrom: { secretKeyRef: ref } };
    case 'configMap':
      return { name: variable.name, valueFrom: { configMapKeyRef: ref } };
  }
}

function probe(settings: Probe) {
  if (!settings.enabled) return undefined;
  const handler =
    settings.type === 'http'
      ? { httpGet: { path: settings.path, port: settings.port } }
      : { tcpSocket: { port: settings.port } };
  return {
    ...handler,
    initialDelaySeconds: settings.initialDelaySeconds,
    periodSeconds: settings.periodSeconds,
  };
}

function volume({ name, type, source }: Volume) {
  switch (type) {
    case 'emptyDir':
      return { name, emptyDir: {} };
    case 'configMap':
      return { name, configMap: { name: source } };
    case 'secret':
      return { name, secret: { secretName: source } };
    case 'persistentVolumeClaim':
      return { name, persistentVolumeClaim: { claimName: source } };
  }
}

function resources({ cpuRequest, memoryRequest, cpuLimit, memoryLimit }: PodModel['resources']) {
  return defined({
    requests: defined({ cpu: cpuRequest || undefined, memory: memoryRequest || undefined }),
    limits: defined({ cpu: cpuLimit || undefined, memory: memoryLimit || undefined }),
  });
}

export interface PodSpecOptions {
  /** Name given to the single container. */
  name: string;
  restartPolicy?: string;
  /** StatefulSet claim templates, mounted alongside the regular volumes. */
  claims?: readonly VolumeClaim[];
}

export function podSpec(pod: PodModel, { name, restartPolicy, claims = [] }: PodSpecOptions) {
  const { security } = pod;

  const container = {
    name,
    image: pod.image,
    imagePullPolicy: pod.imagePullPolicy || undefined,
    command: nonEmpty(splitArgs(pod.command) ?? []),
    args: nonEmpty(splitArgs(pod.args) ?? []),
    ports: nonEmpty(
      pod.ports.map((port) => ({
        name: port.name || undefined,
        containerPort: port.containerPort,
        protocol: port.protocol,
      })),
    ),
    envFrom: nonEmpty(
      pod.envFrom.map(({ source, name: ref }) =>
        source === 'configMap' ? { configMapRef: { name: ref } } : { secretRef: { name: ref } },
      ),
    ),
    env: nonEmpty(pod.env.map(env)),
    resources: resources(pod.resources),
    livenessProbe: probe(pod.livenessProbe),
    readinessProbe: probe(pod.readinessProbe),
    // Only the hardening choices are written out; leaving a field unset means
    // "the Kubernetes default", which is the permissive one for all three.
    securityContext: defined({
      allowPrivilegeEscalation: security.allowPrivilegeEscalation ? undefined : false,
      readOnlyRootFilesystem: security.readOnlyRootFilesystem ? true : undefined,
      capabilities: security.dropAllCapabilities ? { drop: ['ALL'] } : undefined,
    }),
    volumeMounts: nonEmpty([
      ...pod.volumes.map(({ name: volumeName, mountPath, readOnly }) => ({
        name: volumeName,
        mountPath,
        readOnly: readOnly ? true : undefined,
      })),
      ...claims.map(({ name: claimName, mountPath }) => ({ name: claimName, mountPath })),
    ]),
  };

  return {
    serviceAccountName: pod.serviceAccountName || undefined,
    automountServiceAccountToken: security.automountServiceAccountToken ? undefined : false,
    imagePullSecrets: pod.imagePullSecret ? [{ name: pod.imagePullSecret }] : undefined,
    restartPolicy,
    securityContext: defined({
      runAsNonRoot: security.runAsNonRoot ? true : undefined,
      runAsUser: security.runAsUser ?? undefined,
      fsGroup: security.fsGroup ?? undefined,
      seccompProfile: security.seccompRuntimeDefault ? { type: 'RuntimeDefault' } : undefined,
    }),
    containers: [container],
    volumes: nonEmpty(pod.volumes.map(volume)),
  };
}
