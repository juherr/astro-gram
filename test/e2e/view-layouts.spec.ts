// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test, type Page } from '@playwright/test';

/** How far the page and every element of the view extend past their own box, in CSS pixels (0: none). */
async function overflow(page: Page): Promise<{ page: number; elements: string[] }> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const elements = [...document.querySelectorAll<HTMLElement>('.astro-gram-view, .astro-gram-view *')]
      .filter(
        (element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX === 'visible',
      )
      .filter((element) => element.clientWidth > 0)
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}`);
    return { page: Math.max(0, root.scrollWidth - root.clientWidth), elements };
  });
}

/** Gives the first ingredient of the page a long name, one word with no break opportunity. */
async function longIngredientName(page: Page): Promise<void> {
  await page
    .locator('.astro-gram-ingredient-name')
    .first()
    .evaluate((name) => {
      name.textContent = 'Farinedeblédetypecinquantecinqbiologiquemoulueàlameule';
    });
}

const widths = [320, 768, 1280];

for (const width of widths) {
  test(`the compact view fits ${width}px, list beside the steps only when there is room`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/vue/compact/crepes/');
    await longIngredientName(page);

    const side = await page.locator('.astro-gram-view-side').boundingBox();
    const main = await page.locator('.astro-gram-view-main').boundingBox();
    expect(side && main).toBeTruthy();
    if (width >= 768) {
      expect(Math.abs(side!.y - main!.y)).toBeLessThan(1);
      expect(side!.x + side!.width).toBeLessThanOrEqual(main!.x + 1);
    } else {
      expect(main!.y).toBeGreaterThanOrEqual(side!.y + side!.height - 1);
    }
    expect(await overflow(page)).toEqual({ page: 0, elements: [] });
  });

  test(`the preparations view fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/vue/preparations/brookie/');
    await longIngredientName(page);

    await expect(page.locator('.astro-gram-view-preparation-title').first()).toBeVisible();
    expect(await overflow(page)).toEqual({ page: 0, elements: [] });
  });
}

test('the compact view stacks and fits when the reader doubles the text size', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/vue/compact/crepes/');
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });

  const side = await page.locator('.astro-gram-view-side').boundingBox();
  const main = await page.locator('.astro-gram-view-main').boundingBox();
  // 16rem of list and half the row of steps no longer fit side by side.
  expect(main!.y).toBeGreaterThanOrEqual(side!.y + side!.height - 1);
  expect(await overflow(page)).toEqual({ page: 0, elements: [] });
});

for (const path of ['/vue/compact/crepes/', '/vue/preparations/brookie/']) {
  test(`${path} prints in one column, keeping each title with what follows`, async ({ page }) => {
    // An A4 page's printable width at 96 dpi, margins aside.
    await page.setViewportSize({ width: 700, height: 1000 });
    await page.goto(path);
    await longIngredientName(page);
    await page.emulateMedia({ media: 'print' });

    for (const columns of await page.locator('.astro-gram-view-columns').all()) {
      await expect(columns).toHaveCSS('display', 'block');
    }
    for (const title of await page.locator('.astro-gram-view-preparation-title').all()) {
      await expect(title).toHaveCSS('break-after', 'avoid-page');
    }
    expect(await overflow(page)).toEqual({ page: 0, elements: [] });
  });
}
