import { resolveApiConfig } from '@eum/api/config';
import { createRealApi } from '@eum/api/real-api';
import { describe, expect, it } from 'vitest';

const apiBaseUrl = process.env.EUM_WEB_API_BASE_URL?.trim();
const productId = process.env.EUM_WEB_API_PRODUCT_ID?.trim();

function createConfiguredRealApi() {
  if (!apiBaseUrl) {
    throw new Error('EUM_WEB_API_BASE_URL must be set to run the real-server smoke test.');
  }

  const config = resolveApiConfig({
    mode: 'real',
    baseUrl: apiBaseUrl,
    mockScenario: undefined,
    allowMockInProduction: undefined,
    isProduction: false,
  });

  return createRealApi(config);
}

describe.skipIf(!apiBaseUrl)('real server smoke', () => {
  it('connects to the configured server and validates the public product page', async () => {
    const catalog = await createConfiguredRealApi().products.listCatalog(
      {
        page: 0,
        pageSize: 1,
      },
      { signal: AbortSignal.timeout(10_000) },
    );

    expect(catalog.items).toEqual(expect.any(Array));
    expect(catalog.page).toBeGreaterThan(0);
    expect(catalog.pageSize).toBeGreaterThan(0);
    expect(catalog.totalCount).toBeGreaterThanOrEqual(catalog.items.length);
  });

  it.skipIf(!productId)('loads a configured product detail from the server', async () => {
    if (!productId)
      throw new Error('EUM_WEB_API_PRODUCT_ID must be set for the detail smoke test.');

    const detail = await createConfiguredRealApi().products.getDetailById(productId, {
      signal: AbortSignal.timeout(10_000),
    });

    expect(detail.id).toBe(productId);
  });
});
