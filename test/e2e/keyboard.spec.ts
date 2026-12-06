// SPDX-FileCopyrightText: 2026 Julien Herr
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { expect, test } from '@playwright/test';

// `crepes` has one inline comment, rendered by GramSteps as note 1.
const noteRef = '#crepes-note-ref-1';
const note = '#crepes-note-1';

test('a step note is reachable and left with the keyboard alone', async ({ page }) => {
  await page.goto('/natif/crepes/');

  // Tab through the page until the note mark has focus.
  const ref = page.locator(noteRef);
  for (let presses = 0; presses < 50; presses++) {
    await page.keyboard.press('Tab');
    if (await ref.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(ref).toBeFocused();
  expect(await ref.evaluate((el) => el.matches(':focus-visible'))).toBe(true);

  // Enter follows the mark to the note; the next Tab starts from there.
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${note}$`));
  await expect(page.locator(`${note}:target`)).toHaveCount(1);
  await page.keyboard.press('Tab');
  const back = page.locator(`${note} a`);
  await expect(back).toBeFocused();
  expect(await back.evaluate((el) => el.matches(':focus-visible'))).toBe(true);

  // The return link brings the reader back to the mark in the step, and
  // keyboard focus with it: the mark is a link, so Chromium focuses the
  // fragment target and the next Tab resumes from the step.
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${noteRef}$`));
  await expect(page.locator(`${noteRef}:target`)).toHaveCount(1);
  await expect(ref).toBeFocused();
});
