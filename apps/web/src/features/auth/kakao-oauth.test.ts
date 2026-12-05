import { afterEach, describe, expect, it, vi } from 'vitest';
import { consumeKakaoOAuthTransaction, startKakaoOAuth, startSocialOAuth } from './kakao-oauth';

function createSessionStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Kakao OAuth transaction', () => {
  it('requires provider settings and the exact provider callback URL', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://shop.example.test' } });
    await expect(
      startKakaoOAuth({
        mode: 'mock',
        clientId: 'public-key',
        redirectUri: 'https://shop.example.test/',
      }),
    ).rejects.toThrow('callback 주소 설정');
    await expect(
      startKakaoOAuth({ mode: 'real', redirectUri: 'https://shop.example.test/' }),
    ).rejects.toThrow('설정이 완료되지 않았습니다');
    await expect(startKakaoOAuth({ mode: 'real', clientId: 'public-key' })).rejects.toThrow(
      '설정이 완료되지 않았습니다',
    );
    await expect(
      startSocialOAuth({
        mode: 'real',
        provider: 'google',
        redirectUri: 'https://shop.example.test/',
      }),
    ).rejects.toThrow('Google 로그인 설정이 완료되지 않았습니다.');
  });

  it('allows exact localhost HTTP callbacks and rejects non-loopback HTTP callbacks', async () => {
    const storage = createSessionStorage();
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost:3000' },
      sessionStorage: storage,
    });
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => bytes.fill(7),
      subtle: { digest: async () => new ArrayBuffer(32) },
    });

    const authorizationUrl = new URL(
      await startSocialOAuth({
        mode: 'real',
        provider: 'kakao',
        clientId: 'public-client-id',
        redirectUri: 'http://localhost:3000/auth/callback/kakao',
      }),
    );

    expect(authorizationUrl.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/auth/callback/kakao',
    );
    await expect(
      startSocialOAuth({
        mode: 'real',
        provider: 'kakao',
        clientId: 'public-client-id',
        redirectUri: 'http://shop.example.test/auth/callback/kakao',
      }),
    ).rejects.toThrow('callback 주소 설정');
  });

  it('rejects a state mismatch and consumes a valid transaction once', () => {
    const storage = createSessionStorage();
    vi.stubGlobal('window', {
      location: { origin: 'https://shop.example.test' },
      sessionStorage: storage,
    });
    const transaction = {
      provider: 'kakao',
      state: 'valid-state-token-that-is-long-enough',
      codeVerifier: 'verifier',
      redirectUri: 'https://shop.example.test/',
      returnPath: '/orders?page=2',
      createdAt: Date.now(),
    };
    storage.setItem(
      `eum.oauth.kakao.transaction.v1.${transaction.state}`,
      JSON.stringify(transaction),
    );

    expect(
      consumeKakaoOAuthTransaction('kakao', 'different-state-token-that-is-long-enough'),
    ).toBeNull();
    expect(consumeKakaoOAuthTransaction('kakao', transaction.state)).toEqual(transaction);
    expect(consumeKakaoOAuthTransaction('kakao', transaction.state)).toBeNull();
    expect(storage.values.size).toBe(0);
  });

  it('removes and rejects an expired transaction', () => {
    const storage = createSessionStorage();
    vi.stubGlobal('window', {
      location: { origin: 'https://shop.example.test' },
      sessionStorage: storage,
    });
    const state = 'expired-state-token-that-is-long-enough';
    storage.setItem(
      `eum.oauth.kakao.transaction.v1.${state}`,
      JSON.stringify({
        provider: 'kakao',
        state,
        codeVerifier: 'verifier',
        redirectUri: 'https://shop.example.test/',
        returnPath: '/',
        createdAt: Date.now() - 6 * 60 * 1000,
      }),
    );

    expect(consumeKakaoOAuthTransaction('kakao', state)).toBeNull();
    expect(storage.values.size).toBe(0);
  });

  it('builds a Google authorization request for its provider callback with the documented scopes', async () => {
    const storage = createSessionStorage();
    vi.stubGlobal('window', {
      location: { origin: 'https://shop.example.test' },
      sessionStorage: storage,
    });
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => bytes.fill(5),
      subtle: { digest: async () => new ArrayBuffer(32) },
    });
    const authorizationUrl = new URL(
      await startSocialOAuth({
        mode: 'real',
        provider: 'google',
        clientId: 'public-client-id',
        redirectUri: 'https://shop.example.test/auth/callback/google',
      }),
    );
    expect(authorizationUrl.origin).toBe('https://accounts.google.com');
    expect(authorizationUrl.pathname).toBe('/o/oauth2/v2/auth');
    expect(authorizationUrl.searchParams.get('scope')).toBe('openid email profile');
    expect(authorizationUrl.searchParams.get('redirect_uri')).toBe(
      'https://shop.example.test/auth/callback/google',
    );
    const state = authorizationUrl.searchParams.get('state');
    expect(consumeKakaoOAuthTransaction('google', state)?.provider).toBe('google');
    expect(consumeKakaoOAuthTransaction('google', state)).toBeNull();
  });
});
