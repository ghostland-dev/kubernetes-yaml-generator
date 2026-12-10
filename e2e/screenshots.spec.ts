import type { Page } from '@playwright/test';
import { App, expect, test } from './support';

/**
 * The images in the documentation are taken from the running application,
 * so they cannot drift from what it looks like: `npm run screenshots`.
 */
const shot = async (page: Page, name: string) => {
  // Let hover and focus transitions settle, and the pointer leave the page.
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `docs/assets/${name}.png` });
};

test('start screen', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const app = new App(page);
  await app.open();
  await shot(page, 'start');
});

test('editor and generated YAML', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const app = new App(page);
  await app.open();
  await app.startFrom('API with configuration');
  await expect(app.resource('api', 'Deployment')).toHaveAttribute('aria-current', 'true');
  await expect(app.yaml).toContainText('kind: Deployment');
  await shot(page, 'editor');
});

test('security review', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const app = new App(page);
  await app.open();
  await app.startFrom('Web application');

  // Undo some of the hardening, so the review has something to say.
  await page.getByRole('switch', { name: 'Run as non-root' }).uncheck();
  await page.getByRole('switch', { name: 'Allow privilege escalation' }).check();
  await app.field('Image').fill('nginx:latest');

  await page.getByRole('button', { name: /^Security review: grade/ }).click();
  await expect(app.output.getByRole('list', { name: 'Findings' })).toBeVisible();
  await shot(page, 'security-review');
});
