import { expect, test, type Page } from '@playwright/test';

async function gotoHomeAndDismissPopup(page: Page) {
  const popupResponsePromise = page.waitForResponse((response) => {
    const requestUrl = new URL(response.url());
    return requestUrl.pathname === '/api/v1/popups' && response.request().method() === 'GET';
  });
  await page.goto('/');

  const popupResponse = await popupResponsePromise;
  expect(popupResponse.ok()).toBe(true);
  const responseBody: unknown = await popupResponse.json();
  if (
    typeof responseBody !== 'object' ||
    responseBody === null ||
    !('data' in responseBody) ||
    !Array.isArray(responseBody.data)
  ) {
    throw new Error('팝업 API 응답에 data 배열이 없습니다.');
  }
  if (responseBody.data.length === 0) return;

  const popupCloseButton = page.getByRole('button', { name: '팝업 닫기' });
  await expect(popupCloseButton).toBeVisible();
  await popupCloseButton.click();
}

test('홈은 히어로, 카테고리, 베스트 상품을 보여 줍니다', async ({ page }) => {
  await gotoHomeAndDismissPopup(page);

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const bestSection = page.getByRole('region', { name: '베스트' });
  await expect(bestSection).toBeVisible();
  const categoryNavigation = page.getByRole('navigation', { name: '상품 카테고리' }).first();
  const categoryLinks = categoryNavigation.getByRole('link');
  await expect(categoryLinks.first()).toBeVisible();

  const featuredProductLinks = bestSection.locator(
    'a[href^="/products/"]:not([aria-hidden="true"])',
  );
  await expect(featuredProductLinks.first()).toBeVisible();
  await expect(featuredProductLinks.first()).toHaveAccessibleName(/\S/);

  const pageFitsViewport = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(pageFitsViewport).toBe(true);
});

test('일반 카테고리는 기존 상품 목록으로 이동합니다', async ({ page }) => {
  await gotoHomeAndDismissPopup(page);

  const categoryLink = page
    .getByRole('navigation', { name: '상품 카테고리' })
    .first()
    .getByRole('link', { name: '개인보호장비' });
  await expect(categoryLink).toBeVisible();
  await categoryLink.click();

  await expect(page).toHaveURL(/\/category\/personal-protective-equipment$/);
  await expect(page.getByRole('heading', { level: 1, name: '개인보호장비' })).toBeVisible();
});

test('전체 메뉴는 X 버튼으로 닫을 수 있습니다', async ({ page }) => {
  await gotoHomeAndDismissPopup(page);
  await page.getByRole('button', { name: '전체 메뉴 열기' }).click();

  const allMenu = page.getByRole('navigation', { name: '전체 메뉴' });
  await expect(allMenu).toBeVisible();
  await expect(allMenu.getByRole('region', { name: '개인보호장비' })).toBeVisible();

  await allMenu.getByRole('button', { name: '전체 메뉴 닫기' }).click();
  await expect(allMenu).toBeHidden();
});
