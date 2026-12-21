import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockImageDecoding } from '../test-utils/mock-image-decoding';
import { AdminImageAdjustmentDialog } from './AdminImageAdjustmentDialog';

describe('AdminImageAdjustmentDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('scales the preview while retaining the selected output dimensions', async () => {
    mockImageDecoding();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(
      <AdminImageAdjustmentDialog
        file={new File(['image'], 'test.png', { type: 'image/png' })}
        selectionId={1}
        busy={false}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    const preview = await screen.findByRole('img', { name: 'test.png 이미지 조절 미리보기' });
    expect(preview).toHaveStyle({ transform: 'scale(1)' });
    const slider = screen.getByRole('slider', { name: /저장 크기/ });
    fireEvent.change(slider, { target: { value: '25' } });
    expect(preview).toHaveStyle({ transform: 'scale(0.25)' });
    expect(screen.getByText('저장 크기: 25% (300 × 200px)')).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: '100' } });
    expect(preview).toHaveStyle({ transform: 'scale(1)' });
    expect(screen.getByText('저장 크기: 100% (1200 × 800px)')).toBeInTheDocument();
  });

  it('scales relative to the capped full output for large images', async () => {
    mockImageDecoding();
    const MockImage = Image;
    vi.stubGlobal(
      'Image',
      class extends MockImage {
        constructor() {
          super();
          Object.defineProperty(this, 'naturalWidth', { value: 8000 });
          Object.defineProperty(this, 'naturalHeight', { value: 4000 });
        }
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(
      <AdminImageAdjustmentDialog
        file={new File(['image'], 'large.png', { type: 'image/png' })}
        selectionId={2}
        busy={false}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    const preview = await screen.findByRole('img', { name: 'large.png 이미지 조절 미리보기' });
    expect(screen.getByText('저장 크기: 100% (4096 × 2048px)')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider', { name: /저장 크기/ }), {
      target: { value: '25' },
    });
    expect(screen.getByText('저장 크기: 25% (2000 × 1000px)')).toBeInTheDocument();
    expect(preview).toHaveStyle({ transform: `scale(${2000 / 4096})` });
  });
});
