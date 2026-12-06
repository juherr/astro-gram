// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';

test('native components hide the notes’ return links on paper', async ({ page }) => {
  await page.goto('/natif/crepes/');
  const back = page.locator('.astro-gram-steps-notes-list a');
  await expect(back).toHaveCount(1);
  await expect(back).not.toHaveCSS('display', 'none');

  await page.emulateMedia({ media: 'print' });
  await expect(back).toHaveCSS('display', 'none');
});

test('the default view prints a closed shopping list open, without controls', async ({ page }) => {
  await page.goto('/rendu/crepes/');
  const list = page.locator('.gram-recipe details.shopping-list');
  const items = list.locator('.kit-list').first();

  // The reader closes the list: its content is no longer rendered.
  await list.locator('summary').click();
  await expect(list).not.toHaveAttribute('open');
  await expect(items).toBeHidden();

  await page.emulateMedia({ media: 'print' });
  await expect(list).not.toHaveAttribute('open');
  await expect(items).toBeVisible();
  // A dead control on screen (no renderer script), and none on paper either.
  await expect(list.locator('.copy-shopping-btn')).toBeHidden();
});
