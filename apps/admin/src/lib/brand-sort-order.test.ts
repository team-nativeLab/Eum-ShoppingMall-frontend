import { describe, expect, it } from 'vitest';
import { parseBrandSortOrder } from './brand-sort-order';

describe('parseBrandSortOrder', () => {
  it.each(['0', '1', '42', '9999', ' 7 '])('정수 %j를 허용한다', (text) => {
    expect(parseBrandSortOrder(text)).toEqual({ ok: true, value: Number(text.trim()) });
  });

  it.each(['', ' ', '-1', '1.5', '1e2', 'abc', '10000', '99999999999999999999'])(
    '%j는 0으로 바꾸지 않고 거부한다',
    (text) => {
      const result = parseBrandSortOrder(text);
      expect(result.ok).toBe(false);
    },
  );
});
