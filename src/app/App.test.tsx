import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { strFromU8, unzipSync } from 'fflate';
import { parseAllDocuments } from 'yaml';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createResource } from '../k8s/defaults';
import { decodeShareFragment, encodeShareFragment } from '../k8s/share';
import { TEMPLATES } from '../k8s/templates';
import { STORAGE_KEY } from '../state/useProject';
import { stubColorScheme } from '../test/setup';
import { App } from './App';
import { REPOSITORY_URL } from './links';
import { THEME_KEY } from './theme';

const writeText = vi.fn<(text: string) => Promise<void>>();
const revokeObjectURL = vi.fn<(url: string) => void>();
const execCommand = vi.fn<(command: string) => boolean>();
const saved: { name: string; blob: Blob }[] = [];

beforeEach(() => {
  writeText.mockReset().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  // jsdom implements neither object URLs nor downloads: record what would be saved.
  saved.length = 0;
  let pending: Blob | undefined;
  URL.createObjectURL = (blob: Blob | MediaSource) => {
    pending = blob as Blob;
    return 'blob:test';
  };
  URL.revokeObjectURL = revokeObjectURL.mockReset();
  // Deprecated, and absent from jsdom, but still the only fallback browsers offer.
  Object.defineProperty(document, 'execCommand', {
    value: execCommand.mockReset().mockReturnValue(true),
    configurable: true,
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    if (pending) saved.push({ name: this.download, blob: pending });
  });
});

const sidebar = () => within(screen.getByRole('navigation', { name: 'Resources' }));
const output = () => within(screen.getByRole('region', { name: 'Output' }));
const items = () => sidebar().queryAllByRole('listitem');
const press = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const start = (template: string) => {
  press(new RegExp(`^${template}`));
};
const status = () => output().getByRole('status');

/** The YAML currently shown, as the Copy button would hand it over. */
async function copiedYaml(): Promise<string> {
  writeText.mockClear();
  await act(async () => {
    fireEvent.click(output().getByRole('button', { name: 'Copy' }));
    await Promise.resolve();
  });
  return writeText.mock.lastCall?.[0] ?? '';
}

const kinds = (yaml: string) =>
  parseAllDocuments(yaml).map((document) => (document.toJS() as { kind: string }).kind);

describe('start screen', () => {
  it('offers every template and explains what the app does', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('YAML Generator');
    for (const template of TEMPLATES) {
      expect(screen.getByRole('button', { name: new RegExp(`^${template.name}`) })).toBeVisible();
    }
    expect(screen.getByText('Secure by default')).toBeInTheDocument();
    expect(items()).toHaveLength(0);
    expect(output().getByText(/Your manifests will appear here/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Security review/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Source code on GitHub' })).toHaveAttribute(
      'href',
      REPOSITORY_URL,
    );
    for (const name of ['Copy', 'Download', 'Zip', 'Share']) {
      expect(output().getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
  });

  it.each(TEMPLATES)(
    'builds the "$name" template into valid, fully passing manifests',
    (template) => {
      render(<App />);
      start(template.name);

      expect(items()).toHaveLength(template.build().length);
      expect(output().getByText('Valid')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Security review/ })).toHaveAccessibleName(
        'Security review: grade A, 100 out of 100',
      );
    },
  );
});

describe('editing', () => {
  it('keeps the YAML in step with the form', async () => {
    render(<App />);
    start('Web application');
    expect(await copiedYaml()).toContain('replicas: 2');

    fireEvent.change(screen.getByLabelText('Replicas'), { target: { value: '6' } });
    const yaml = await copiedYaml();
    expect(yaml).toContain('replicas: 6');
    expect(kinds(yaml)).toEqual(['Deployment']);
    expect(status()).toHaveTextContent('Copied to clipboard');
    expect(output().getByText(/web\.deployment\.yaml/)).toBeInTheDocument();
  });

  it('switches between the selected resource and the whole project', async () => {
    render(<App />);
    start('Web application');
    fireEvent.click(output().getByRole('radio', { name: 'All 7' }));

    expect(kinds(await copiedYaml())).toEqual([
      'Namespace',
      'Deployment',
      'Service',
      'Ingress',
      'HorizontalPodAutoscaler',
      'PodDisruptionBudget',
      'NetworkPolicy',
    ]);
    expect(output().getByText('kubernetes-manifests.yaml')).toBeInTheDocument();

    fireEvent.click(output().getByRole('radio', { name: 'Selected' }));
    fireEvent.click(sidebar().getByRole('button', { name: 'web Ingress' }));
    expect(kinds(await copiedYaml())).toEqual(['Ingress']);
    expect(screen.getByRole('heading', { level: 2, name: 'Ingress' })).toBeInTheDocument();
  });

  it('has no scope switch for a single resource', () => {
    render(<App />);
    start('Migration job');
    expect(output().queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(output().getByText(/1 resource ·/)).toBeInTheDocument();
  });

  it('flags problems in the sidebar and leads to them from the status bar', () => {
    render(<App />);
    start('Web application');
    fireEvent.click(sidebar().getByRole('button', { name: 'web Service' }));
    fireEvent.change(screen.getByLabelText('Port 1 number'), { target: { value: '0' } });
    fireEvent.click(sidebar().getByRole('button', { name: 'web Namespace' }));

    expect(sidebar().getByLabelText('1 problem')).toBeInTheDocument();
    fireEvent.click(output().getByRole('button', { name: '1 problem to fix before applying' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Service' })).toBeInTheDocument();
    expect(screen.getByLabelText('Port 1 number')).toBeInTheDocument();
  });

  it('shows a placeholder for a resource without a name', () => {
    render(<App />);
    start('Migration job');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '' } });
    expect(sidebar().getByText('unnamed')).toBeInTheDocument();
  });

  it('duplicates, deletes and clears', () => {
    render(<App />);
    start('Web application');
    press('Duplicate resource');
    expect(sidebar().getByRole('button', { name: 'web-copy Deployment' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(items()).toHaveLength(8);

    press('Delete resource');
    expect(items()).toHaveLength(7);

    press('Remove all');
    expect(items()).toHaveLength(0);
    expect(screen.getByRole('heading', { level: 2, name: /Production-ready/ })).toBeInTheDocument();
  });
});

describe('history', () => {
  it('undoes and redoes from the toolbar', () => {
    render(<App />);
    start('Web application');
    press('Remove all');
    expect(items()).toHaveLength(0);

    press('Undo');
    expect(items()).toHaveLength(7);
    press('Undo');
    expect(items()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    press('Redo');
    press('Redo');
    expect(items()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
  });

  it('answers the usual shortcuts outside text fields', () => {
    render(<App />);
    start('Migration job');
    expect(items()).toHaveLength(1);

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(items()).toHaveLength(0);
    fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(items()).toHaveLength(1);
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    expect(items()).toHaveLength(0);
    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    expect(items()).toHaveLength(1);
  });

  it('leaves the shortcuts to the browser while typing', () => {
    render(<App />);
    start('Migration job');
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'z', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'z' });
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, altKey: true });
    fireEvent.keyDown(document.body, { key: 'x', ctrlKey: true });
    expect(items()).toHaveLength(1);
  });
});

describe('catalogue', () => {
  it('filters templates and kinds, and adds a resource wired to the selection', async () => {
    const user = userEvent.setup();
    render(<App />);
    start('Web application');

    await user.click(screen.getByRole('button', { name: 'Add' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add to your project' }));
    const search = dialog.getByRole('searchbox');
    expect(search).toHaveFocus();
    expect(dialog.getAllByRole('button')).toHaveLength(1 + TEMPLATES.length + 15);

    await user.type(search, 'secret');
    expect(dialog.getByRole('button', { name: /^Secret/ })).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: /^API with configuration/ })).toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: /^Deployment/ })).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'no such thing');
    expect(dialog.getByText(/Nothing matches “no such thing”/)).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'configmap');
    await user.click(dialog.getByRole('button', { name: /^ConfigMap/ }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sidebar().getByRole('button', { name: 'web ConfigMap' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByLabelText('Namespace')).toHaveValue('web');
  });

  it('adds a template next to what is already there', async () => {
    const user = userEvent.setup();
    render(<App />);
    start('Migration job');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /^Hardened namespace/ }),
    );
    expect(items().length).toBeGreaterThan(1);
    expect(sidebar().getByRole('button', { name: 'db-migrate Job' })).toBeInTheDocument();
  });

  it('closes on Escape, on the close button and on a click outside, restoring focus', async () => {
    const user = userEvent.setup();
    render(<App />);
    const browse = screen.getByRole('button', { name: 'Add a single resource' });

    await user.click(browse);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(browse).toHaveFocus();

    await user.click(browse);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(browse);
    const backdrop = screen.getByRole('dialog').parentElement;
    if (!backdrop) throw new Error('No backdrop');
    fireEvent.mouseDown(screen.getByRole('dialog'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.mouseDown(backdrop);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps keyboard focus inside the dialog', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Add a single resource' }));
    const dialog = within(screen.getByRole('dialog'));
    const close = dialog.getByRole('button', { name: 'Close' });
    const last = dialog.getAllByRole('button').at(-1);

    close.focus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(dialog.getByRole('searchbox')).toHaveFocus();
  });
});

describe('security review', () => {
  it('lists findings, scores them and leads to the resource concerned', () => {
    render(<App />);
    start('Web application');
    const score = screen.getByRole('button', { name: /^Security review/ });

    fireEvent.click(screen.getByRole('switch', { name: 'Run as non-root' }));
    fireEvent.change(screen.getByLabelText('Image'), { target: { value: 'nginx:latest' } });
    expect(score).toHaveAccessibleName('Security review: grade B, 78 out of 100');
    expect(output().getByRole('tab', { name: /Security review/ })).toHaveTextContent('2');

    fireEvent.click(score);
    expect(output().getByRole('tab', { name: /Security review/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(output().getByText('2 issues to review')).toBeInTheDocument();
    expect(output().getByText(/of \d+ checks passed/)).toBeInTheDocument();
    expect(
      within(output().getByRole('region', { name: 'Summary' })).getByText('1 high'),
    ).toBeInTheDocument();

    const findings = within(output().getByRole('list', { name: 'Findings' }));
    expect(findings.getAllByRole('listitem')).toHaveLength(2);
    expect(
      findings.getByRole('heading', { name: 'Container may run as root' }),
    ).toBeInTheDocument();
    expect(findings.getByText(/Enable "Run as non-root"/)).toBeInTheDocument();
    expect(findings.getByText(/Pod Security Standards/)).toBeInTheDocument();

    fireEvent.click(sidebar().getByRole('button', { name: 'web Service' }));
    const [subject] = findings.getAllByRole('button', { name: 'Deployment/web' });
    if (!subject) throw new Error('No finding for the deployment');
    fireEvent.click(subject);
    expect(sidebar().getByRole('button', { name: 'web Deployment' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    press('Restore hardened defaults');
    fireEvent.change(screen.getByLabelText('Image'), { target: { value: 'nginx:1.27.3' } });
    expect(output().getByText('No issues found')).toBeInTheDocument();
    expect(output().getByText('Every check passes.')).toBeInTheDocument();

    fireEvent.click(output().getByRole('tab', { name: 'YAML' }));
    expect(output().getByLabelText('Generated YAML')).toBeInTheDocument();
  });

  it('grades a risky project down to the lowest tiers', { timeout: 15_000 }, () => {
    render(<App />);
    start('Web application');
    for (const name of [
      'Run as non-root',
      'Read-only root filesystem',
      'Drop all capabilities',
      'RuntimeDefault seccomp profile',
      'Allow privilege escalation',
      'Mount service account token',
    ]) {
      fireEvent.click(screen.getByRole('switch', { name }));
    }
    const score = screen.getByRole('button', { name: /^Security review/ });
    expect(score).toHaveAccessibleName(/grade [CD]/);

    fireEvent.change(screen.getByLabelText('Image'), { target: { value: 'nginx' } });
    fireEvent.change(screen.getByLabelText('Memory limit'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Memory request'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('CPU request'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Replicas'), { target: { value: '1' } });
    expect(score).toHaveAccessibleName(/grade F/);
  });

  it('prompts for a resource when the project is empty', () => {
    render(<App />);
    fireEvent.click(output().getByRole('tab', { name: 'Security review' }));
    expect(output().getByText(/reviewed as you type/)).toBeInTheDocument();
  });
});

describe('export', () => {
  it('downloads the selected manifest', async () => {
    render(<App />);
    start('API with configuration');
    fireEvent.click(output().getByRole('button', { name: /Download/ }));

    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe('api.deployment.yaml');
    expect(saved[0]?.blob.type).toBe('text/yaml');
    expect(await saved[0]?.blob.text()).toContain('kind: Deployment');
    expect(status()).toHaveTextContent('Saved api.deployment.yaml');
  });

  it('downloads an archive with one file per resource and a kustomization', async () => {
    render(<App />);
    start('API with configuration');
    fireEvent.click(output().getByRole('button', { name: 'Zip' }));

    expect(saved[0]?.name).toBe('kubernetes-manifests.zip');
    const buffer = await saved[0]?.blob.arrayBuffer();
    const files = unzipSync(new Uint8Array(buffer ?? new ArrayBuffer(0)));
    expect(Object.keys(files)).toHaveLength(10);
    expect(strFromU8(files['kustomization.yaml'] ?? new Uint8Array())).toContain(
      '- api.deployment.yaml',
    );
    expect(status()).toHaveTextContent('Saved kubernetes-manifests.zip');
  });

  it('releases the temporary download address', () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      start('Migration job');
      fireEvent.click(output().getByRole('button', { name: /Download/ }));
      expect(revokeObjectURL).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
      // The confirmation clears itself.
      expect(status()).toHaveTextContent('Saved db-migrate.job.yaml');
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(status()).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it('copies a link that reproduces the project without secret values', async () => {
    render(<App />);
    start('API with configuration');
    fireEvent.click(sidebar().getByRole('button', { name: 'api-secrets Secret' }));
    fireEvent.change(screen.getByLabelText('Entry 1 value'), { target: { value: 'top-secret' } });

    await act(async () => {
      fireEvent.click(output().getByRole('button', { name: 'Share' }));
      await Promise.resolve();
    });
    expect(status()).toHaveTextContent('Link copied, without secret values');

    const link = new URL(writeText.mock.lastCall?.[0] ?? '');
    expect(link.origin + link.pathname).toBe(location.origin + location.pathname);
    const shared = decodeShareFragment(link.hash) ?? [];
    expect(shared).toHaveLength(9);
    expect(JSON.stringify(shared)).not.toContain('top-secret');
  });

  it('says so plainly when there is nothing secret to leave out', async () => {
    render(<App />);
    start('Migration job');
    await act(async () => {
      fireEvent.click(output().getByRole('button', { name: 'Share' }));
      await Promise.resolve();
    });
    expect(status()).toHaveTextContent(/^Link copied$/);
  });

  it('falls back to the legacy clipboard, and reports a failure', async () => {
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    render(<App />);
    start('Migration job');

    const click = async (name: string) => {
      await act(async () => {
        fireEvent.click(output().getByRole('button', { name }));
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    await click('Copy');
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(status()).toHaveTextContent('Copied to clipboard');
    expect(document.querySelector('textarea[readonly]')).not.toBeInTheDocument();

    execCommand.mockReturnValue(false);
    await click('Copy');
    expect(status()).toHaveTextContent('Copy failed: select the text instead');
    await click('Share');
    expect(status()).toHaveTextContent('Could not copy the link');

    execCommand.mockImplementation(() => {
      throw new Error('unsupported');
    });
    await click('Copy');
    expect(status()).toHaveTextContent('Copy failed: select the text instead');
  });
});

describe('persistence and shared links', () => {
  it('restores the saved project', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([createResource('Deployment', { name: 'saved' })]),
    );
    render(<App />);
    expect(sidebar().getByRole('button', { name: /^saved Deployment/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('saved');
  });

  it('announces a shared project and lets the notice be dismissed', () => {
    const fragment = encodeShareFragment([createResource('Job', { name: 'shared' })]);
    history.replaceState(null, '', `${location.pathname}#${fragment}`);
    render(<App />);

    expect(screen.getAllByRole('status')[0]).toHaveTextContent('Opened a shared project.');
    expect(sidebar().getByRole('button', { name: /^shared Job/ })).toBeInTheDocument();
    press('Dismiss');
    expect(screen.queryByText('Opened a shared project.')).not.toBeInTheDocument();
  });

  it('warns about a damaged link', () => {
    history.replaceState(null, '', `${location.pathname}#project=v1.broken`);
    render(<App />);
    expect(screen.getByRole('alert')).toHaveTextContent(/incomplete or damaged/);
    expect(items()).toHaveLength(0);
  });
});

describe('theme', () => {
  it('follows the system preference until a choice is made', () => {
    stubColorScheme('dark');
    render(<App />);
    const toggle = screen.getByRole('button', { name: 'Switch to light theme' });

    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  it('prefers the saved choice over the system', () => {
    stubColorScheme('light');
    localStorage.setItem(THEME_KEY, 'dark');
    render(<App />);
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument();
  });

  it('ignores an unknown saved value and survives blocked storage', () => {
    localStorage.setItem(THEME_KEY, 'sepia');
    render(<App />);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});

describe('small screens', () => {
  it('moves between panes and follows what the user opens', () => {
    render(<App />);
    const panels = within(screen.getByRole('navigation', { name: 'Panels' }));
    const current = () =>
      panels.getAllByRole('button').find((button) => button.getAttribute('aria-current'));

    expect(current()).toHaveTextContent('Configure');
    fireEvent.click(panels.getByRole('button', { name: 'Resources' }));
    expect(current()).toHaveTextContent('Resources');

    start('Web application');
    expect(current()).toHaveTextContent('Configure');

    fireEvent.click(screen.getByRole('button', { name: /^Security review/ }));
    expect(current()).toHaveTextContent('Output');

    fireEvent.click(panels.getByRole('button', { name: 'Resources' }));
    fireEvent.click(sidebar().getByRole('button', { name: 'web Service' }));
    expect(current()).toHaveTextContent('Configure');
  });
});
