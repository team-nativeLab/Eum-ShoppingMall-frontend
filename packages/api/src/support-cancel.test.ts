import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './errors';
import { createRealApi } from './real-api';
import { buildMockConfig } from './test-fixtures';

afterEach(() => vi.unstubAllGlobals());

function createMemberApi(status: number, body: unknown = { success: true, data: null }) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(body === null ? null : JSON.stringify(body), { status }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const api = createRealApi(
    buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    {
      getAuthorizationHeader: async () => 'Bearer member-access',
    },
  );
  return { api, fetchMock };
}

describe('member inquiry and quote cancel requests', () => {
  it('sends DELETE with bearer auth to the inquiry path', async () => {
    const { api, fetchMock } = createMemberApi(200);
    await expect(api.inquiries.cancelMine?.('42')).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.example.test/api/v1/support/inquiries/42');
    expect(init?.method).toBe('DELETE');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
  });

  it('sends DELETE with bearer auth to the quote path', async () => {
    const { api, fetchMock } = createMemberApi(200);
    await expect(api.quotes.cancelMine?.('7')).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.example.test/api/v1/quotes/7');
    expect(init?.method).toBe('DELETE');
  });

  it('treats a 204 No Content cancel response as success', async () => {
    const { api } = createMemberApi(204, null);
    await expect(api.inquiries.cancelMine?.('42')).resolves.toBeUndefined();
    await expect(api.quotes.cancelMine?.('7')).resolves.toBeUndefined();
  });

  it('treats a 200 response with an empty body as success', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );
    await expect(api.quotes.cancelMine?.('7')).resolves.toBeUndefined();
  });

  it('still fails a 200 envelope that reports success:false', async () => {
    const { api } = createMemberApi(200, {
      success: false,
      code: 'CONFLICT',
      message: 'already done',
    });
    await expect(api.quotes.cancelMine?.('7')).rejects.toBeInstanceOf(ApiError);
  });

  it.each([404, 405])(
    'keeps HTTP %s as ApiError.status so the screen can show the unavailable notice',
    async (status) => {
      const { api } = createMemberApi(status, { success: false, message: 'not supported' });
      const error = await api.quotes.cancelMine?.('7').catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(status);
    },
  );
});
