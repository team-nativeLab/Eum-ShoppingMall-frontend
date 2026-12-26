import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRealApi } from './real-api';
import { buildMockConfig } from './test-fixtures';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function summary(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    categoryId: null,
    name: '상품',
    brand: null,
    imageUrl: null,
    price: 1222222123,
    listPrice: 1300000000,
    priceVisible: true,
    rating: null,
    defaultSkuId: id + 100,
    certifications: [],
    status: 'ON_SALE',
    soldOut: false,
    optionRequired: false,
    reviewCount: 0,
    featured: false,
    todayDeal: false,
    ...overrides,
  };
}

function response(data: unknown) {
  return new Response(JSON.stringify({ success: true, data }), { status: 200 });
}

function api() {
  return createRealApi(buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }));
}

describe('catalog sale prices', () => {
  it('uses the matching SKU final price and does not expose hidden or option prices', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/v1/products') {
        return response({
          content: [
            summary(1),
            summary(2, { optionRequired: true, defaultSkuId: null }),
            summary(3, { priceVisible: false, price: null, listPrice: null }),
            summary(4),
          ],
          page: 0,
          size: 20,
          totalElements: 4,
        });
      }
      expect(url.pathname).toBe('/api/v1/products/details');
      expect(url.searchParams.get('ids')).toBe('1,4');
      return response([
        {
          id: 1,
          priceVisible: true,
          skus: [{ id: 101, optionName: '기본', price: 132123, soldOut: false }],
        },
        {
          id: 4,
          priceVisible: true,
          skus: [{ id: 999, optionName: '다른 옵션', price: 100, soldOut: false }],
        },
      ]);
    });
    vi.stubGlobal('fetch', fetchMock);
    const page = await api().products.listCatalog();
    expect(page.items).toMatchObject([
      { id: '1', price: 132123, listPrice: null },
      { id: '2', price: null, priceDisplayState: 'options' },
      { id: '3', price: null, priceVisible: false },
      { id: '4', price: null, priceDisplayState: 'unavailable' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the list without displaying the base price if the batch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (new URL(String(input)).pathname === '/api/v1/products') {
          return response({ content: [summary(1)], page: 0, size: 20, totalElements: 1 });
        }
        throw new Error('network failure');
      }),
    );
    const page = await api().products.listCatalog();
    expect(page.items[0]).toMatchObject({
      id: '1',
      price: null,
      listPrice: null,
      priceDisplayState: 'unavailable',
    });
  });

  it('stops waiting for a stalled batch and aborts its request', async () => {
    vi.useFakeTimers();
    let batchStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      batchStarted = resolve;
    });
    let batchSignal: AbortSignal | null | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
        if (new URL(String(input)).pathname === '/api/v1/products') {
          return response({ content: [summary(1)], page: 0, size: 20, totalElements: 1 });
        }
        batchSignal = options?.signal;
        batchStarted();
        return new Promise<Response>(() => {});
      }),
    );
    const request = api().products.listCatalog();
    await started;
    await vi.advanceTimersByTimeAsync(2000);
    expect((await request).items[0]).toMatchObject({
      price: null,
      priceDisplayState: 'unavailable',
    });
    expect(batchSignal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('propagates cancellation and cleans up the batch timer and listener', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    let batchStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      batchStarted = resolve;
    });
    let batchSignal: AbortSignal | null | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
        if (new URL(String(input)).pathname === '/api/v1/products') {
          return response({ content: [summary(1)], page: 0, size: 20, totalElements: 1 });
        }
        batchSignal = options?.signal;
        batchStarted();
        return new Promise<Response>(() => {});
      }),
    );
    const request = api().products.listCatalog({}, { signal: controller.signal });
    await started;
    controller.abort();
    await expect(request).rejects.toBe(controller.signal.reason);
    expect(batchSignal?.aborted).toBe(true);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });
});
