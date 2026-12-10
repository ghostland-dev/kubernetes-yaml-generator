/** Browser side effects of the output panel, kept apart from rendering. */

export function download(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking in the same task can cancel the download in some browsers.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/** Copies text to the clipboard. Resolves to whether it worked. */
export async function copy(text: string): Promise<boolean> {
  try {
    // Absent outside secure contexts, e.g. a self-hosted instance on plain HTTP.
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return legacyCopy(text);
  }
}

function legacyCopy(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  try {
    // Deprecated, but the only option where the Clipboard API is unavailable.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

/** A link to this app that reproduces a project from its encoded fragment. */
export function shareUrl(fragment: string): string {
  return `${location.origin}${location.pathname}#${fragment}`;
}
