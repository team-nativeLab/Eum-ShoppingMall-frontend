import { afterEach, describe, expect, it, vi } from 'vitest';
import { consumeKakaoOAuthTransaction, startKakaoOAuth } from './kakao-oauth';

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
  it('rejects mock mode and missing provider settings', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://shop.example.test' } });
    await expect(
      startKakaoOAuth({
        mode: 'mock',
        clientId: 'public-key',
        redirectUri: 'https://shop.example.test/',
      }),
    ).rejects.toThrow('목 데모');
    await expect(
      startKakaoOAuth({ mode: 'real', redirectUri: 'https://shop.example.test/' }),
    ).rejects.toThrow('설정이 완료되지 않았습니다');
    await expect(startKakaoOAuth({ mode: 'real', clientId: 'public-key' })).rejects.toThrow(
      '설정이 완료되지 않았습니다',
    );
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
});
