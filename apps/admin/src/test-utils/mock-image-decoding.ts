import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';

/** JSDOM에서 업로드 다이얼로그의 브라우저 이미지 디코딩을 완료 상태로 모의합니다. */
export function mockImageDecoding() {
  class MockImage {
    naturalWidth = 1200;
    naturalHeight = 800;
    onload: ((this: GlobalEventHandlers, ev: Event) => unknown) | null = null;
    onerror: ((this: GlobalEventHandlers, ev: Event) => unknown) | null = null;

    set src(_value: string) {
      queueMicrotask(() =>
        this.onload?.call(this as unknown as GlobalEventHandlers, new Event('load')),
      );
    }

    get src() {
      return '';
    }
  }

  vi.stubGlobal('Image', MockImage as unknown as typeof Image);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:test-image'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn(),
  });
}

export async function confirmOriginalImageUpload() {
  const button = await screen.findByRole('button', { name: '원본 업로드' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
