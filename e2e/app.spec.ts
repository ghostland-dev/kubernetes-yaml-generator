import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { parseAllDocuments } from 'yaml';
import { App, expect, test } from './support';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('starts empty, with self-hosted assets only', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  const app = new App(page);
  await app.open();

  await expect(page.getByRole('heading', { level: 2, name: /Production-ready/ })).toBeVisible();
  await expect(app.output).toContainText('Your manifests will appear here');
  await expect(app.output.getByRole('button', { name: 'Copy' })).toBeDisabled();

  // The policy is in the document, and nothing was fetched from another origin.
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    'content',
    /default-src 'none'/,
  );
  const origin = new URL(page.url()).origin;
  expect(requests.filter((url) => !url.startsWith(origin))).toEqual([]);

  // Fonts are bundled rather than falling back to a system face.
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('14px "Geist Variable"'))).toBe(true);
});

test('builds a stack from a template and keeps the YAML in sync', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('Web application');

  await expect(app.sidebar.getByRole('listitem')).toHaveCount(7);
  await expect(app.resource('web', 'Deployment')).toHaveAttribute('aria-current', 'true');
  await expect(app.yaml).toContainText('kind: Deployment');
  await expect(app.output.getByText('Valid')).toBeVisible();

  await app.field('Replicas').fill('5');
  await expect(app.yaml).toContainText('replicas: 5');

  await app.field('Image').fill('ghcr.io/acme/shop:2.1.0');
  await expect(app.yaml).toContainText('image: ghcr.io/acme/shop:2.1.0');

  // The combined view holds every resource, in apply order.
  await app.output.getByRole('radio', { name: 'All 7' }).click();
  await app.output.getByRole('button', { name: 'Copy' }).click();
  await expect(app.flash).toHaveText('Copied to clipboard');

  const documents = parseAllDocuments(await app.clipboard()).map(
    (document) => document.toJS() as { kind: string },
  );
  expect(documents.map((document) => document.kind)).toEqual([
    'Namespace',
    'Deployment',
    'Service',
    'Ingress',
    'HorizontalPodAutoscaler',
    'PodDisruptionBudget',
    'NetworkPolicy',
  ]);
});

test('reports invalid input where it happens', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('Web application');

  await app.field('Name').fill('Not A Valid Name');
  await expect(app.field('Name')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('main').getByText(/lowercase letters, digits/)).toBeVisible();
  await expect(app.sidebar.getByLabel(/problem/)).toBeVisible();
  await expect(app.output.getByRole('button', { name: /problems? to fix/ })).toBeVisible();

  await app.field('Name').fill('shop');
  await expect(app.field('Name')).not.toHaveAttribute('aria-invalid');
  await expect(app.output.getByText('Valid')).toBeVisible();
});

test('reviews security as settings change', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('Web application');

  const score = page.getByRole('button', { name: /^Security review: grade/ });
  await expect(score).toHaveAccessibleName(/grade A, 100 out of 100/);
  await expect(app.yaml).toContainText('allowPrivilegeEscalation: false');

  await page.getByRole('switch', { name: 'Run as non-root' }).uncheck();
  await page.getByRole('switch', { name: 'Allow privilege escalation' }).check();
  await expect(score).not.toHaveAccessibleName(/100 out of 100/);
  await expect(app.yaml).not.toContainText('runAsNonRoot: true');
  await expect(app.yaml).not.toContainText('allowPrivilegeEscalation: false');

  await score.click();
  const findings = app.output.getByRole('list', { name: 'Findings' });
  await expect(findings.getByRole('heading', { name: /root/i })).toBeVisible();
  await expect(findings.getByRole('heading', { name: /privilege escalation/i })).toBeVisible();

  // A finding leads back to the resource it is about.
  await app.resource('web', 'Service').click();
  await findings.getByRole('button', { name: 'Deployment/web' }).first().click();
  await expect(app.resource('web', 'Deployment')).toHaveAttribute('aria-current', 'true');

  await page.getByRole('button', { name: 'Restore hardened defaults' }).click();
  await expect(score).toHaveAccessibleName(/grade A, 100 out of 100/);
  await expect(app.output.getByText('Every check passes.')).toBeVisible();
});

test('undoes and redoes, from the toolbar and the keyboard', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('Migration job');
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Delete resource' }).click();
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(0);

  // Outside a text field the usual shortcuts drive the project history.
  await page.locator('body').press('ControlOrMeta+z');
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(1);
  await page.locator('body').press('ControlOrMeta+Shift+z');
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(0);
});

test('adds resources that are wired to the selected workload', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await page.getByRole('button', { name: 'Add a single resource' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('searchbox')).toBeFocused();
  await dialog.getByRole('searchbox').fill('zzz');
  await expect(dialog.getByText(/Nothing matches/)).toBeVisible();
  await dialog.getByRole('searchbox').fill('stateful');
  await dialog.getByRole('button', { name: /^StatefulSet/ }).click();

  await app.field('Name').fill('cache');
  await app.field('Namespace').fill('data');
  await app.add('Service');

  await expect(app.resource('cache', 'Service')).toHaveAttribute('aria-current', 'true');
  await expect(app.yaml).toContainText('namespace: data');
  await expect(app.yaml).toContainText('app.kubernetes.io/name: cache');
  await expect(app.yaml).toContainText('targetPort: http');

  await app.add('HorizontalPodAutoscaler');
  await expect(app.yaml).toContainText('kind: StatefulSet');

  await page.getByRole('button', { name: 'Duplicate resource' }).click();
  await expect(app.resource('cache-copy', 'HorizontalPodAutoscaler')).toBeVisible();

  // Escape closes the catalogue and hands focus back.
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await add.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(add).toBeFocused();
});

test('downloads a single file and a kustomize-ready archive', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('API with configuration');

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    app.output.getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('api.deployment.yaml');
  expect(await readFile(await file.path(), 'utf8')).toContain('kind: Deployment');

  const [archive] = await Promise.all([
    page.waitForEvent('download'),
    app.output.getByRole('button', { name: 'Zip' }).click(),
  ]);
  expect(archive.suggestedFilename()).toBe('kubernetes-manifests.zip');
  const entries = unzipSync(new Uint8Array(await readFile(await archive.path())));
  const names = Object.keys(entries);
  expect(names).toContain('kustomization.yaml');
  expect(names).toContain('api.deployment.yaml');
  expect(names).toHaveLength(10);
  expect(strFromU8(entries['kustomization.yaml'] ?? new Uint8Array())).toContain(
    '- api.deployment.yaml',
  );
});

test('shares a project by link, without secret values', async ({ page, context }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('API with configuration');
  await app.resource('api-secrets', 'Secret').click();
  await app.field('Entry 1 value').fill('s3cr3t-do-not-leak');
  await expect(app.yaml).toContainText('s3cr3t-do-not-leak');

  await app.output.getByRole('button', { name: 'Share' }).click();
  await expect(app.flash).toHaveText('Link copied, without secret values');
  const link = await app.clipboard();
  expect(link).toMatch(/#project=v1\.[\w-]+$/);

  // Someone else opens the link in a clean browser profile.
  const other = await context.browser()?.newContext();
  if (!other) throw new Error('No browser');
  const visitor = new App(await other.newPage());
  await visitor.page.goto(link);
  await expect(visitor.page.getByText('Opened a shared project.')).toBeVisible();
  await expect(visitor.sidebar.getByRole('listitem')).toHaveCount(9);
  expect(visitor.page.url()).not.toContain('#project');

  await visitor.resource('api-secrets', 'Secret').click();
  await expect(visitor.yaml).toContainText('DATABASE_URL');
  await expect(visitor.yaml).not.toContainText('s3cr3t-do-not-leak');
  await other.close();
});

test('rejects a damaged link and keeps the current project', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('Migration job');
  await app.open('#project=v1.not-a-project');

  await expect(page.getByRole('alert')).toContainText('incomplete or damaged');
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('restores the project after a reload, minus secret values', async ({ page }) => {
  const app = new App(page);
  await app.open();
  await app.startFrom('PostgreSQL');
  await app.field('Replicas').fill('3');
  await app.resource('postgres-credentials', 'Secret').click();
  await app.field('Entry 1 value').fill('hunter2-hunter2');

  await page.reload();
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(5);
  await app.resource('postgres', 'StatefulSet').click();
  await expect(app.field('Replicas')).toHaveValue('3');

  const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  expect(stored).toContain('postgres-credentials');
  expect(stored).not.toContain('hunter2');

  await page.getByRole('button', { name: 'Remove all' }).click();
  await expect(app.sidebar.getByRole('listitem')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: /Production-ready/ })).toBeVisible();
});

test('remembers the chosen theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const app = new App(page);
  await app.open();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
});
