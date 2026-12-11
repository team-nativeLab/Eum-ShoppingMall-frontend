import { expect, test, type Locator } from '@playwright/test';

// 홈 팝업은 첫 방문에 열려 메뉴 클릭을 가립니다. 브랜드 화면 검증과 무관하므로 이 탭 세션에서는 숨겨 둡니다(home-popup.tsx의 세션 키).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.sessionStorage.setItem('eum-home-popup-hidden', 'hidden');
  });
});

/** 브랜드 카드를 펼친 상품 영역의 상품 카드는 상품 상세로 가는 링크입니다. 상품 목록이 보이는지 확인할 때 씁니다. */
const PRODUCT_CARD_LINK = 'a[href^="/products/"]';

test('데스크톱 GNB·모바일 전체 메뉴의 브랜드 링크에서 브랜드 목록 → 브랜드 카드 펼치기까지', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  if (testInfo.project.name === 'web-desktop') {
    await page
      .getByRole('navigation', { name: '주요 메뉴' })
      .getByRole('link', { name: '브랜드' })
      .click();
  } else {
    // 모바일은 GNB가 없으므로 전체 메뉴의 「브랜드」 링크(lg 미만에서만 보임)로 들어갑니다.
    const menuTrigger = page.locator(
      'button[aria-controls="site-header-all-menu"]:visible, button[aria-haspopup="dialog"]:visible',
    );
    await expect(menuTrigger).toHaveCount(1);
    await menuTrigger.click();

    const allMenu = page.locator('#site-header-all-menu');
    await expect(allMenu).toBeVisible();
    await allMenu.getByRole('link', { name: '브랜드', exact: true }).click();
  }

  await expect(page).toHaveURL(/\/brands$/);
  await expect(page.getByRole('heading', { level: 1, name: '브랜드' })).toBeVisible();
  if (testInfo.project.name === 'web-desktop') {
    await expect(
      page.getByRole('navigation', { name: '주요 메뉴' }).getByRole('link', { name: '브랜드' }),
    ).toHaveAttribute('aria-current', 'page');
  }

  // 목록은 브랜드 카드만 보여 줍니다. 카드를 누르기 전에는 상품 목록이 없습니다.
  await expect(page.getByRole('link', { name: '제품 보기' })).toHaveCount(0);
  const workfitCard = page.getByRole('button', { name: /^워크핏, 제품 \d+개$/ });
  await workfitCard.click();

  // 카드를 누르면 같은 페이지 아래에 그 브랜드 상품이 펼쳐지고, 주소는 바뀌지 않습니다.
  await expect(workfitCard).toHaveAttribute('aria-expanded', 'true');
  await expect(page).toHaveURL(/\/brands$/);
  await expect(page.locator(PRODUCT_CARD_LINK).first()).toBeVisible();

  // 펼친 영역에는 「전체 보기」 링크가 없습니다.
  await expect(
    page.locator('#brand-directory-panel').getByRole('link', { name: '전체 보기', exact: true }),
  ).toHaveCount(0);
});

test('키보드로 브랜드 카드에 포커스를 옮겨 Enter를 누르면 상품이 펼쳐지고 주소는 그대로입니다', async ({
  page,
}) => {
  await page.goto('/brands');
  const workfitCard = page.getByRole('button', { name: /^워크핏, 제품 \d+개$/ });
  await expect(workfitCard).toBeVisible();

  // 탭 순서에는 앞 카드들이 끼어 있으므로, 워크핏 카드에 닿을 때까지 Tab을 누릅니다.
  for (let step = 0; step < 60; step += 1) {
    if (await workfitCard.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(workfitCard).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(workfitCard).toHaveAttribute('aria-expanded', 'true');
  await expect(page).toHaveURL(/\/brands$/);
  await expect(page.locator(PRODUCT_CARD_LINK).first()).toBeVisible();
});

test('예전 브랜드 주소(/search?browse=brands)는 브랜드 목록으로 보냅니다', async ({ page }) => {
  await page.goto('/search?browse=brands');
  await expect(page).toHaveURL(/\/brands$/);
  await expect(page.getByRole('heading', { level: 1, name: '브랜드' })).toBeVisible();
});

test('브랜드 목록 화면은 가로로 넘치지 않습니다', async ({ page }) => {
  await page.goto('/brands');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasHorizontalOverflow, '/brands 가로 넘침').toBe(false);
});

test('카드는 펼침 버튼이고, 접힌 상태에는 상품 목록 링크가 없습니다', async ({ page }) => {
  await page.goto('/brands');
  const workfitTile = page.getByRole('button', { name: /^워크핏, 제품 \d+개$/ });
  await expect(workfitTile).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('link', { name: /워크핏 제품 보기$/ })).toHaveCount(0);
  await expect(page.locator(PRODUCT_CARD_LINK)).toHaveCount(0);
});

test('목록 타일의 로고 줄은 60px 안에 있고, 로고는 이름 줄과 겹치지 않으며 타일 높이는 164px입니다', async ({
  page,
}) => {
  await page.goto('/brands');
  const tile = page.getByRole('button', { name: /^워크핏, 제품 \d+개$/ });
  await expect(tile).toBeVisible();
  const logo = tile.getByRole('img', { name: '워크핏 로고' });
  const name = tile.getByText('워크핏', { exact: true });

  const tileBox = await requireBox(tile);
  const logoBox = await requireBox(logo);
  const nameBox = await requireBox(name);
  // 로고는 타일 안에 있고, 이름 줄 위에서 끝나며, 로고 영역은 카드 높이(164px)를 크게 넘지 않습니다.
  expect(logoBox.x, '로고 왼쪽 경계').toBeGreaterThanOrEqual(tileBox.x);
  expect(logoBox.x + logoBox.width, '로고 오른쪽 경계').toBeLessThanOrEqual(
    tileBox.x + tileBox.width,
  );
  expect(logoBox.y + logoBox.height, '로고와 이름 줄 겹침').toBeLessThanOrEqual(nameBox.y + 0.5);
  expect(tileBox.height, '타일 높이 유지').toBeCloseTo(164, 0);
  expect(logoBox.height, '로고 높이 60px 이하').toBeLessThanOrEqual(60.5);
  const logoRowBox = await requireBox(tile.locator('> span').first());
  expect(logoRowBox.height, '로고 줄 높이 60px').toBeCloseTo(60, 0);
  expect(logoBox.width, '로고 박스 최대 폭 120px 이하').toBeLessThanOrEqual(120.5);
});

test('한 줄 이름 타일과 여러 줄 이름 타일은 이름 시작 위치가 같습니다', async ({ page }) => {
  await page.goto('/brands');
  const shortTile = page.getByRole('button', { name: /^워크핏, 제품 \d+개$/ });
  const longTile = page.getByRole('button', {
    name: /^ALONGUNBROKENBRANDNAMEFORTEST, 제품 \d+개$/,
  });
  await expect(shortTile).toBeVisible();
  await expect(longTile).toBeVisible();
  const shortName = shortTile.getByText('워크핏', { exact: true });
  const longName = longTile.getByText('ALONGUNBROKENBRANDNAMEFORTEST', { exact: true });

  // 줄 수를 글자 조각의 줄 위치로 셉니다. line-clamp-2는 넘는 줄을 말줄임으로 가리지만 조각은 남아 있으므로, 긴 이름은 2줄 이상으로 셉니다.
  const lineCount = (locator: Locator) =>
    locator.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))).size;
    });
  expect(await lineCount(shortName), '한 줄 이름의 줄 수').toBe(1);
  expect(await lineCount(longName), '여러 줄 이름의 줄 수').toBeGreaterThanOrEqual(2);

  // 타일 안에서 이름 줄의 시작 위치(타일 위쪽부터의 거리)가 두 카드에서 같습니다.
  const shortOffset = (await requireBox(shortName)).y - (await requireBox(shortTile)).y;
  const longOffset = (await requireBox(longName)).y - (await requireBox(longTile)).y;
  expect(longOffset, '이름 시작 위치 차이').toBeCloseTo(shortOffset, 0);
});

/** 화면에 그려진 요소의 박스를 가져오고, 없으면 원인을 드러내며 실패합니다. */
async function requireBox(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('화면에 그려진 박스를 찾지 못했습니다.');
  return box;
}
