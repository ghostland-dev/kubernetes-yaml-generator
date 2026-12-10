import { expect, test as base, type Locator, type Page } from '@playwright/test';

/**
 * Every test fails on a console error or an uncaught exception. That is how
 * a Content Security Policy violation surfaces, so each scenario also proves
 * the feature it covers works under the production policy.
 */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(message.text());
      });
      page.on('pageerror', (error) => {
        problems.push(error.message);
      });
      await use(problems);
      expect(problems, 'console errors and uncaught exceptions').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export class App {
  constructor(readonly page: Page) {}

  async open(hash = ''): Promise<void> {
    await this.page.goto(`./${hash}`);
    await expect(this.page.getByRole('heading', { level: 1 })).toContainText('YAML Generator');
  }

  /** Loads a template from the start screen. */
  async startFrom(template: string): Promise<void> {
    await this.page.getByRole('button', { name: new RegExp(`^${template}`) }).click();
  }

  /** Adds a single resource through the catalogue. */
  async add(kind: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Add', exact: true }).click();
    const dialog = this.page.getByRole('dialog', { name: 'Add to your project' });
    await dialog.getByRole('searchbox').fill(kind);
    await dialog.getByRole('button', { name: new RegExp(`^${kind}\\b`) }).click();
    await expect(dialog).toBeHidden();
  }

  get sidebar(): Locator {
    return this.page.getByRole('navigation', { name: 'Resources' });
  }

  resource(name: string, kind: string): Locator {
    return this.sidebar.getByRole('button', { name: `${name} ${kind}`, exact: true });
  }

  get yaml(): Locator {
    return this.page.getByLabel('Generated YAML');
  }

  get output(): Locator {
    return this.page.getByRole('region', { name: 'Output' });
  }

  get flash(): Locator {
    return this.output.getByRole('status');
  }

  field(label: string): Locator {
    return this.page.getByRole('main').getByLabel(label, { exact: true });
  }

  async clipboard(): Promise<string> {
    return this.page.evaluate(() => navigator.clipboard.readText());
  }
}
