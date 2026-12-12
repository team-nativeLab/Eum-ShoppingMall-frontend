import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('member inquiry cancel requests', () => {
  it('sends DELETE with bearer auth to the inquiry path', async () => {
    const { api, fetchMock } = createMemberApi(200);
    await expect(api.inquiries.cancelMine?.('42')).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://api.example.test/api/v1/support/inquiries/42');
    expect(init?.method).toBe('DELETE');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
  });

  it('treats a 204 No Content cancel response as success', async () => {
    const { api } = createMemberApi(204, null);
    await expect(api.inquiries.cancelMine?.('42')).resolves.toBeUndefined();
  });
});
