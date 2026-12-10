import { strToU8, zipSync } from 'fflate';
import { inApplyOrder } from './kinds';
import type { Resource } from './schema';
import { stringifyYaml, toYaml } from './yaml';

export const BUNDLE_BASENAME = 'kubernetes-manifests';

export interface ManifestFile {
  name: string;
  content: string;
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9.-]+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '') || 'unnamed'
  );
}

/** One file per resource, in apply order, with names that cannot collide. */
export function manifestFiles(resources: readonly Resource[]): ManifestFile[] {
  const used = new Map<string, number>();
  return inApplyOrder(resources).map((resource) => {
    const base = `${slug(resource.name)}.${resource.kind.toLowerCase()}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return {
      name: `${count > 1 ? `${base}-${count}` : base}.yaml`,
      content: toYaml(resource),
    };
  });
}

export function fileNameFor(resource: Resource): string {
  return `${slug(resource.name)}.${resource.kind.toLowerCase()}.yaml`;
}

/** A Kustomize entry point, so the archive can be applied with `kubectl apply -k`. */
export function kustomization(files: readonly ManifestFile[]): string {
  return stringifyYaml({
    apiVersion: 'kustomize.config.k8s.io/v1beta1',
    kind: 'Kustomization',
    resources: files.map((file) => file.name),
  });
}

/** A zip archive with one manifest per resource and a kustomization.yaml. */
export function buildArchive(resources: readonly Resource[]): Uint8Array {
  const files = manifestFiles(resources);
  const entries: Record<string, Uint8Array> = {
    'kustomization.yaml': strToU8(kustomization(files)),
  };
  for (const file of files) entries[file.name] = strToU8(file.content);
  return zipSync(entries, { level: 6 });
}
