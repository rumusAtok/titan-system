// Supplier portal, maintenance calendar, the technician's phone view, people and roles, and the
// pack builder, in a real browser against the real stack (tenant Meridian). No mocks.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { login, unique } from './helpers';

const axe = async (page: import('@playwright/test').Page) => {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
};

test('a buyer sends a supplier a portal link; the supplier prices the request without an account', async ({ page, browser }) => {
  await login(page, 'priya.procurement', '/procurement/sourcing/');
  // Its own request, so the test needs nothing from the seed beyond the supplier and items.
  const title = unique('E2E conveyor parts');
  await page.getByRole('button', { name: 'New request for quotation' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox', { name: /^Title/ }).fill(title);
  await form.getByRole('combobox', { name: 'Item 1' }).selectOption({ index: 1 });
  await form.getByRole('checkbox', { name: 'Synthetic Conveyor Components' }).check();
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(form).toBeHidden();
  const rfqRow = () => page.getByRole('row').filter({ hasText: title });
  await rfqRow().getByRole('button').first().click();
  await expect(page.getByRole('heading', { name: 'Supplier portal' })).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'SYN-BELT' });
  await row.getByRole('button', { name: /Send (new )?link/ }).click();
  const link = await page.getByRole('textbox', { name: 'Supplier link' }).inputValue();
  expect(link).toMatch(/\/supplier\/#[A-Za-z0-9_-]{43}$/);
  await page.getByRole('button', { name: 'Done' }).click();

  // A fresh browser: no TITAN session, only the link.
  const supplier = await browser.newContext();
  const portal = await supplier.newPage();
  await portal.goto(link.replace('http://localhost:3000', ''));
  await expect(portal.getByText('Supplier portal')).toBeVisible();
  await expect(portal.getByText('Synthetic Conveyor Components')).toBeVisible();
  await axe(portal);
  const prices = portal.getByRole('spinbutton', { name: /Unit price for/ });
  for (let i = 0; i < (await prices.count()); i++) await prices.nth(i).fill(String(10 + i));
  await portal.getByRole('spinbutton', { name: 'Delivery time in days' }).fill('9');
  await portal.getByRole('button', { name: /Send (updated )?quotation/ }).click();
  await expect(portal.getByRole('status')).toContainText('Your quotation has reached the buyer');
  await supplier.close();

  await page.reload();
  await rfqRow().getByRole('button').first().click();
  await expect(page.getByText('Via portal').first()).toBeVisible();
});

test('a broken or withdrawn link says so and shows nothing else', async ({ browser }) => {
  const context = await browser.newContext();
  const portal = await context.newPage();
  await portal.goto(`/supplier/#${'A'.repeat(43)}`);
  await expect(portal.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  await context.close();
});

test('the maintenance calendar shows the month with opened, due and planned work', async ({ page }) => {
  await login(page, 'paula.planner', '/maintenance/calendar/');
  await expect(page.getByRole('heading', { name: 'Maintenance calendar' })).toBeVisible();
  await expect(page.getByText('Planned', { exact: true }).last()).toBeVisible();
  const month = await page.getByRole('heading', { level: 2 }).first().textContent();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { level: 2 }).first()).not.toHaveText(month ?? '');
  await axe(page);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a technician sees their work and opens a job', async ({ page }) => {
    await login(page, 'tim.technician', '/maintenance/my-work/');
    await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Work orders' })).toBeVisible();
    const jobs = page.getByRole('main').getByRole('button').filter({ hasText: /WO-/ });
    if ((await jobs.count()) > 0) {
      await jobs.first().click();
      await expect(page.getByRole('button', { name: 'All my work' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Open the full record and history' })).toBeVisible();
    }
    // No horizontal scrolling at phone width.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await axe(page);
  });
});

test('an administrator sees who holds which role; platform roles cannot be granted', async ({ page }) => {
  await login(page, 'maya.admin', '/admin/people/');
  await expect(page.getByText('Tim Technician')).toBeVisible();
  await page.getByRole('button', { name: 'Edit roles of Tim Technician' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox', { name: /Maintenance technician/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Platform admin/ })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('the pack builder checks a new pack against what exists and saves it as a draft', async ({ page }) => {
  await login(page, 'maya.admin', '/admin/pack-builder/');
  await page.getByRole('button', { name: 'New pack' }).click();
  const name = unique('E2E pack');
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Industry' }).fill('Testing');
  await page.getByRole('button', { name: 'Add entry' }).click();
  await page.getByRole('textbox', { name: 'Label' }).fill('Repairs');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Valid. Every name it uses exists in the platform.')).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
});
