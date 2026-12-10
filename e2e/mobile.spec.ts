import { App, expect, test } from './support';

test('shows one pane at a time on a phone', async ({ page }) => {
  const app = new App(page);
  await app.open();
  const panels = page.getByRole('navigation', { name: 'Panels' });
  const tab = (name: string) => panels.getByRole('button', { name });

  await expect(tab('Configure')).toHaveAttribute('aria-current', 'page');
  await expect(app.sidebar).toBeHidden();
  await expect(app.output).toBeHidden();

  await app.startFrom('Web application');
  await expect(app.field('Replicas')).toBeVisible();

  await tab('Output').click();
  await expect(tab('Output')).toHaveAttribute('aria-current', 'page');
  await expect(app.yaml).toContainText('kind: Deployment');
  await expect(app.field('Replicas')).toBeHidden();

  // Picking a resource brings its form back.
  await tab('Resources').click();
  await app.resource('web', 'Ingress').click();
  await expect(tab('Configure')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 2, name: 'Ingress' })).toBeVisible();

  // The score in the header opens the review.
  await page.getByRole('button', { name: /^Security review: grade A/ }).click();
  await expect(app.output.getByText('No issues found')).toBeVisible();

  // Nothing is wider than the screen.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
