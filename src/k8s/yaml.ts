import { stringify } from 'yaml';
import { inApplyOrder } from './kinds';
import { toManifest } from './manifest';
import type { Resource } from './schema';

export function stringifyYaml(value: unknown): string {
  return stringify(value, {
    // Kubernetes still reads manifests with YAML 1.1 rules, where bare `yes`,
    // `on` or `0777` are not strings. Targeting 1.1 makes the serialiser quote
    // them, so an env value of "yes" does not reach the API server as a boolean.
    version: '1.1',
    lineWidth: 0,
  });
}

export function toYaml(resource: Resource): string {
  return stringifyYaml(toManifest(resource));
}

/** Every resource as one multi-document stream, in apply order. */
export function bundleToYaml(resources: readonly Resource[]): string {
  return inApplyOrder(resources).map(toYaml).join('---\n');
}
