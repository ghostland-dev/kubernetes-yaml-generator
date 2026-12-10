import { describe, expect, it } from 'vitest';
import pkg from '../../package.json' with { type: 'json' };
import { kustomization, manifestFiles } from './export';
import { selfHostingStack, TEMPLATES } from './templates';
import { bundleToYaml } from './yaml';

/**
 * The YAML committed under `examples/` and `deploy/kubernetes/` is the output
 * of the generator itself. These tests fail when the two drift apart, and CI
 * validates the committed files against the Kubernetes API schemas, so a
 * change to a builder is always reviewed as a change to real manifests.
 *
 * Regenerate with `npm run manifests:update`.
 */

const ROOT = '../..';

describe('examples', () => {
  it.each(TEMPLATES)('examples/$id.yaml', async ({ id, build }) => {
    await expect(bundleToYaml(build())).toMatchFileSnapshot(`${ROOT}/examples/${id}.yaml`);
  });
});

describe('deployment manifests', () => {
  const files = manifestFiles(selfHostingStack(pkg.version));

  it.each(files)('deploy/kubernetes/$name', async ({ name, content }) => {
    await expect(content).toMatchFileSnapshot(`${ROOT}/deploy/kubernetes/${name}`);
  });

  it('deploy/kubernetes/kustomization.yaml', async () => {
    await expect(kustomization(files)).toMatchFileSnapshot(
      `${ROOT}/deploy/kubernetes/kustomization.yaml`,
    );
  });
});
