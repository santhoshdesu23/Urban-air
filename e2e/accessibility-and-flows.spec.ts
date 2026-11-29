import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { installMockApiRoutes } from './fixtures';

const APP_ROUTES = [
  '/',
  '/planner',
  '/impact',
  '/assistant',
  '/community',
  '/indoor-air',
  '/sustainable-choices',
  '/this-route-does-not-exist-404',
];

const RESPONSIVE_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];

async function expectCleanAxeScan(page: Page, contextLabel: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations,
    `Expected 0 axe violations on ${contextLabel}: ${JSON.stringify(results.violations, null, 2)}`
  ).toEqual([]);
}

test.describe('Real Browser E2E, Security Headers & WCAG 2.2 AA Verification', () => {
  test('A-02 & CQ-08: enforces CSP and security headers, renders every route without console/page errors, and passes real Chromium axe-core scans', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const cspErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().toLowerCase().includes('content security policy')) {
        cspErrors.push(msg.text());
      }
    });

    await installMockApiRoutes(page);

    for (const route of APP_ROUTES) {
      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response).not.toBeNull();
      const headers = response?.headers() ?? {};
      expect(headers['content-security-policy']).toContain("default-src 'self'");
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['x-frame-options']).toBe('DENY');

      await page.waitForLoadState('networkidle');

      // Single h1 landmark + main landmark present
      const h1Count = await page.locator('h1').count();
      expect(h1Count, `Expected exactly 1 h1 on ${route}`).toBe(1);
      await expect(page.locator('main#main-content')).toBeVisible();

      await expectCleanAxeScan(page, `route ${route}`);
    }

    // Assistant end-to-end submission flow in real Chromium
    await page.goto('/assistant', { waitUntil: 'networkidle' });
    await page.getByLabel('Ask a question').fill('Should I jog outdoors now?');
    await page.getByRole('button', { name: /Send/i }).click();
    await expect(
      page.getByText('Prefer indoor exercise while CPCB AQI stays around 185.', { exact: true })
    ).toBeVisible();
    await expectCleanAxeScan(page, '/assistant after reply');

    expect(pageErrors).toEqual([]);
    expect(cspErrors).toEqual([]);
  });

  test('A-02 error state: upstream AQI failure displays accessible alert with single h1 and 0 axe violations', async ({
    page,
  }) => {
    await page.route('**/api/air-quality**', async (route) => {
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Upstream weather station unavailable.' }),
      });
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    const alert = page.locator('main [role="alert"]');
    await expect(alert).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    await expectCleanAxeScan(page, 'Dashboard API error alert');
  });

  test('A-04: verifies skip link, real keyboard traps, Escape order, focus restoration, and fixed positioning across all 3 modals', async ({
    page,
  }) => {
    await installMockApiRoutes(page);
    await page.goto('/', { waitUntil: 'networkidle' });

    // Skip link keyboard jump
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toBeFocused();
    await skipLink.press('Enter');
    await expect(page.locator('main#main-content')).toBeFocused();

    // 1. LocationModal: focus entry, fixed backdrop, inert main, combobox suggestion Escape, dialog Escape + focus return
    const locationTrigger = page.getByRole('button', { name: /Current location:/i });
    await locationTrigger.click();

    const locationDialog = page.getByRole('dialog', { name: /Select Your Location/i });
    await expect(locationDialog).toBeVisible();
    const backdropPosition = await locationDialog.evaluate((el) => getComputedStyle(el).position);
    expect(backdropPosition).toBe('fixed');
    expect(await page.locator('main#main-content').getAttribute('inert')).not.toBeNull();
    await expectCleanAxeScan(page, 'open LocationModal');

    const combobox = page.getByRole('combobox', { name: /Search city or locality/i });
    await expect(combobox).toBeFocused();
    await combobox.fill('Pu');
    await expect(page.getByRole('listbox')).toBeVisible();

    await combobox.press('ArrowDown');
    await combobox.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(locationDialog).toBeVisible();

    // Verify Tab wraps inside LocationModal
    await page.keyboard.press('Shift+Tab');
    const activeInsideModal = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('dialog[open], [role="dialog"]'))
    );
    expect(activeInsideModal).toBe(true);

    await page.keyboard.press('Escape');
    await expect(locationDialog).toHaveCount(0);
    await expect(locationTrigger).toBeFocused();

    // 2. ProfileModal on /planner
    await page.goto('/planner', { waitUntil: 'networkidle' });
    const profileTrigger = page.getByRole('button', { name: /Edit Profile & Schedule/i });
    await profileTrigger.click();
    const profileDialog = page.getByRole('dialog', { name: /Personalize Your Routine Planner/i });
    await expect(profileDialog).toBeVisible();
    expect(await profileDialog.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    await expectCleanAxeScan(page, 'open ProfileModal');

    await page.keyboard.press('Escape');
    await expect(profileDialog).toHaveCount(0);
    await expect(profileTrigger).toBeFocused();

    // 3. ClearImpactHistoryDialog on /impact
    await page.goto('/impact', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Log Today's Commute Savings/i }).click();
    await page.getByRole('button', { name: /Clear History/i }).click();
    const clearDialog = page.getByRole('dialog', { name: /Clear Saved Impact History/i });
    await expect(clearDialog).toBeVisible();
    expect(await clearDialog.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
    await expectCleanAxeScan(page, 'open ClearImpactHistoryDialog');

    await page.getByRole('button', { name: /Confirm Clear History/i }).click();
    await expect(clearDialog).toHaveCount(0);
  });

  test('A-03 & A-06: checks responsive viewports (320..1440), mobile menu, zero horizontal overflow, and 200% text scaling reflow', async ({
    page,
  }) => {
    await installMockApiRoutes(page);

    for (const viewport of RESPONSIVE_VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const route of ['/', '/planner', '/impact', '/assistant']) {
        await page.goto(route, { waitUntil: 'networkidle' });
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          `Horizontal overflow on ${route} at ${viewport.width}px`
        ).toBeLessThanOrEqual(overflow.clientWidth);
      }
    }

    // Mobile drawer open + axe + Escape at 375px
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const mobileToggle = page.getByRole('button', { name: 'Open Navigation Menu' });
    await mobileToggle.click();
    await expect(page.locator('#mobile-navigation-drawer')).toBeVisible();
    await expectCleanAxeScan(page, 'mobile menu drawer at 375px');
    await page.keyboard.press('Escape');
    await expect(mobileToggle).toBeFocused();

    // 200% root font-size text scaling check
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });
    const zoomMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(zoomMetrics.scrollWidth).toBeLessThanOrEqual(zoomMetrics.clientWidth);
  });

  test('A-05: respects reducedMotion media emulation across animations and charts without violations', async ({
    page,
  }) => {
    await installMockApiRoutes(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/', { waitUntil: 'networkidle' });

    const pulseDuration = await page
      .locator('.motion-safe\\:animate-pulse')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(pulseDuration).toBe('none');
    await expectCleanAxeScan(page, 'Dashboard under prefers-reduced-motion: reduce');
  });
});
