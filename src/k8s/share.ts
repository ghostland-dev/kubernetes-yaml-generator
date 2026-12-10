import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { newId } from './defaults';
import { resourcesSchema, type Resource } from './schema';

/**
 * A project travels in the URL fragment, which browsers never send to a
 * server: sharing a link discloses nothing to the host serving the app.
 */
const PREFIX = 'project=v1.';

// A link is attacker-controlled input. Both limits are far above what a real
// project needs and bound the work done before the schema gets to reject it.
const MAX_ENCODED_LENGTH = 64_000;
const MAX_JSON_LENGTH = 2_000_000;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** Fresh identifiers, so imported data can never collide with what is already loaded. */
export function withNewIds(resources: readonly Resource[]): Resource[] {
  return resources.map((resource) => ({ ...resource, id: newId() }));
}

/** Parses untrusted JSON into resources, or `null` if it is not a valid project. */
export function parseResources(json: string): Resource[] | null {
  if (json.length > MAX_JSON_LENGTH) return null;
  try {
    const result = resourcesSchema.safeParse(JSON.parse(json));
    return result.success ? withNewIds(result.data) : null;
  } catch {
    return null;
  }
}

/**
 * The same resources with the values of every Secret blanked out. Applied to
 * anything that outlives the tab (links, browser storage), so credentials
 * typed into the form only ever exist in memory and in the file you export.
 */
export function redactSecrets(resources: readonly Resource[]): Resource[] {
  return resources.map((resource) =>
    resource.kind === 'Secret'
      ? { ...resource, data: resource.data.map((entry) => ({ ...entry, value: '' })) }
      : resource,
  );
}

export function hasSecretValues(resources: readonly Resource[]): boolean {
  return resources.some(
    (resource) => resource.kind === 'Secret' && resource.data.some((entry) => entry.value !== ''),
  );
}

/** The URL fragment (without `#`) that reproduces the given resources, minus secret values. */
export function encodeShareFragment(resources: readonly Resource[]): string {
  const json = JSON.stringify(redactSecrets(resources));
  return PREFIX + toBase64Url(deflateSync(strToU8(json), { level: 9 }));
}

/** Resources carried by a URL fragment, or `null` if it holds no valid project. */
export function decodeShareFragment(fragment: string): Resource[] | null {
  const value = fragment.replace(/^#/, '');
  if (!value.startsWith(PREFIX) || value.length > MAX_ENCODED_LENGTH) return null;
  try {
    return parseResources(strFromU8(inflateSync(fromBase64Url(value.slice(PREFIX.length)))));
  } catch {
    return null;
  }
}

export function isShareFragment(fragment: string): boolean {
  return fragment.replace(/^#/, '').startsWith(PREFIX);
}
