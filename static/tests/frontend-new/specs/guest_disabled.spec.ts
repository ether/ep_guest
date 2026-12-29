import {expect, test} from '@playwright/test';
import {goToNewPad} from 'ep_etherpad-lite/tests/frontend-new/helper/padHelper';

// The frontend test settings have requireAuthentication false, which turns ep_guest off. The
// login flow itself is covered by the backend tests (static/tests/backend/specs/login.js).
test.describe('ep_guest with requireAuthentication false', () => {
  test('the pad has no log in or log out button', async ({page}) => {
    await goToNewPad(page);
    await expect(page.locator('#myuser')).toHaveCount(1);
    await expect(page.locator('[data-l10n-id^="ep_guest_"]')).toHaveCount(0);
  });

  test('the ep_guest endpoints are not served', async ({page}) => {
    await goToNewPad(page);
    for (const ep of ['login', 'forceauth', 'logout']) {
      const url = new URL(`/ep_guest/${ep}`, page.url()).href;
      const res = await page.request.get(url, {maxRedirects: 0});
      expect(res.status(), ep).toBe(404);
    }
  });
});
