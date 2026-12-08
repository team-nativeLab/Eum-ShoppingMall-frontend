import { describe, expect, it, vi } from 'vitest';
import { ApiError, isRetryableError } from './errors';
import { createApiClient, withAuthorizationHeader } from './http-client';

const origin = 'https://eum.https.gsmsv.site';

describe('createApiClient', () => {
  it('redirect는 차단되고 network 오류로 재시도 가능합니다', async () => {
    const redirectFetch = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      expect(init?.redirect).toBe('error');
      throw new TypeError('redirect blocked');
    });
    const error = await createApiClient(origin, redirectFetch)
      .request('/api/v1/products')
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'NETWORK' });
    expect(isRetryableError(error)).toBe(true);
  });

  it('response body read failure는 network 오류로 바꾸고 AbortError는 전달합니다', async () => {
    const readFailure = new TypeError('stream failed');
    const failedBodyFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(new ReadableStream({ start: (controller) => controller.error(readFailure) })),
      );
    const failedBody = await createApiClient(origin, failedBodyFetch)
      .request('/api/v1/products')
      .catch((caught: unknown) => caught);
    expect(failedBody).toMatchObject({ code: 'NETWORK' });
    expect(isRetryableError(failedBody)).toBe(true);

    const abort = new DOMException('cancelled while reading', 'AbortError');
    const abortedBodyFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(new ReadableStream({ start: (controller) => controller.error(abort) })),
      );
    await expect(
      createApiClient(origin, abortedBodyFetch).request('/api/v1/products'),
    ).rejects.toBe(abort);
  });

  it('API origin을 유지하고 envelope data를 반환하며 기본 credentials를 omit합니다', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ success: true, data: { id: 1 } })));
    const client = createApiClient(`${origin}/`, fetcher);
    await expect(client.request('/api/v1/products?query=a%20b')).resolves.toEqual({ id: 1 });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(`${origin}/api/v1/products?query=a%20b`);
    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe('omit');
  });

  it('origin 탈출, 잘못된 prefix와 중복 prefix를 거부합니다', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = createApiClient(origin, fetcher);
    await expect(client.request('https://attacker.example/api/v1/x')).rejects.toBeInstanceOf(
      ApiError,
    );
    await expect(client.request('/api/api/v1/x')).rejects.toBeInstanceOf(ApiError);
    await expect(client.request('/api/v1/../../outside')).rejects.toBeInstanceOf(ApiError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('error envelope의 상태, 코드, 메시지와 필드 오류를 보존합니다', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_INPUT',
          message: '입력 오류',
          errors: [{ field: 'name', reason: '필수' }],
        }),
        { status: 422 },
      ),
    );
    await expect(
      createApiClient(origin, fetcher).request('/api/v1/products'),
    ).rejects.toMatchObject({
      status: 422,
      serverCode: 'INVALID_INPUT',
      message: '입력 오류',
      fieldErrors: [{ field: 'name', reason: '필수' }],
    });
  });

  it('204 및 잘못된 JSON 응답을 구분합니다', async () => {
    const empty = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(
      createApiClient(origin, empty).request('/api/v1/products'),
    ).resolves.toBeUndefined();
    const malformed = vi.fn<typeof fetch>().mockResolvedValue(new Response('{', { status: 200 }));
    await expect(
      createApiClient(origin, malformed).request('/api/v1/products'),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('network failure는 NETWORK로 바꾸고 AbortError는 전달합니다', async () => {
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
    await expect(
      createApiClient(origin, offline).request('/api/v1/products'),
    ).rejects.toMatchObject({ code: 'NETWORK' });
    const abort = new DOMException('cancelled', 'AbortError');
    const cancelled = vi.fn<typeof fetch>().mockRejectedValue(abort);
    await expect(createApiClient(origin, cancelled).request('/api/v1/products')).rejects.toBe(
      abort,
    );
  });

  it('FormData body에 Content-Type을 임의로 설정하지 않습니다', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const form = new FormData();
    form.set('name', 'item');
    await createApiClient(origin, fetcher).request('/api/v1/products', {
      method: 'POST',
      body: form,
    });
    const requestInit = fetcher.mock.calls[0]?.[1];
    expect(new Headers(requestInit?.headers).has('content-type')).toBe(false);
  });
});

describe('createApiClient requestWithStatus', () => {
  it('202 성공 응답을 상태 코드와 data와 함께 돌려주고 요청을 한 번만 보냅니다', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ success: true, code: 'PAYMENT_PENDING_CONFIRMATION', data: null }),
        {
          status: 202,
        },
      ),
    );
    const result = await createApiClient(origin, fetchMock).requestWithStatus(
      '/api/v1/payments/confirm',
      {
        method: 'POST',
        json: { paymentKey: 'pk', orderId: 'EUM-1', amount: 1000 },
        requireEnvelope: true,
      },
    );
    expect(result).toEqual({ status: 202, data: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('200 성공 응답의 data를 돌려주고 request는 기존처럼 data만 반환합니다', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ success: true, data: { id: 1 } }), { status: 200 }),
      );
    const client = createApiClient(origin, fetchMock);
    expect(await client.requestWithStatus('/api/v1/x', { requireEnvelope: true })).toEqual({
      status: 200,
      data: { id: 1 },
    });
    expect(await client.request('/api/v1/x', { requireEnvelope: true })).toEqual({ id: 1 });
  });

  it('오류 envelope(success:false)는 상태와 함께 ApiError로 던집니다', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          code: 'PAYMENT_PENDING_CONFIRMATION',
          message: '확인 중',
        }),
        {
          status: 202,
        },
      ),
    );
    const error = await createApiClient(origin, fetchMock)
      .requestWithStatus('/api/v1/payments/confirm', { method: 'POST', json: {} })
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'HTTP',
      status: 202,
      serverCode: 'PAYMENT_PENDING_CONFIRMATION',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('500 응답은 자동 재시도하지 않습니다', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ success: false, code: 'INTERNAL', message: '서버 오류' }), {
        status: 500,
      }),
    );
    await expect(
      createApiClient(origin, fetchMock).requestWithStatus('/api/v1/payments/confirm', {
        method: 'POST',
        json: {},
      }),
    ).rejects.toMatchObject({ code: 'HTTP', status: 500, serverCode: 'INTERNAL' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('allowVoidEnvelope는 data 없는 성공 envelope에서 data undefined를 돌려줍니다', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: null }), { status: 200 }),
      );
    expect(
      await createApiClient(origin, fetchMock).requestWithStatus('/api/v1/admin/users/1/mfa', {
        method: 'DELETE',
        allowVoidEnvelope: true,
        requireEnvelope: true,
      }),
    ).toEqual({ status: 200, data: null });
  });
});

describe('withAuthorizationHeader', () => {
  it('객체·배열·Headers로 넘긴 호출자 헤더를 모두 보존하고 Authorization만 덮어씁니다', () => {
    const fromRecord = withAuthorizationHeader(
      { 'X-Trace': 'abc', Authorization: 'old' },
      'Bearer new',
    );
    expect(fromRecord.get('x-trace')).toBe('abc');
    expect(fromRecord.get('authorization')).toBe('Bearer new');

    const fromPairs = withAuthorizationHeader([['Idempotency-Key', 'k-1']], 'Bearer new');
    expect(fromPairs.get('idempotency-key')).toBe('k-1');
    expect(fromPairs.get('authorization')).toBe('Bearer new');

    const fromHeaders = withAuthorizationHeader(new Headers({ 'X-Locale': 'ko-KR' }), 'Bearer new');
    expect(fromHeaders.get('x-locale')).toBe('ko-KR');
    expect(fromHeaders.get('authorization')).toBe('Bearer new');
  });

  it('호출자 헤더가 없으면 Authorization만 담습니다', () => {
    expect(withAuthorizationHeader(undefined, 'Bearer t').get('authorization')).toBe('Bearer t');
  });
});
