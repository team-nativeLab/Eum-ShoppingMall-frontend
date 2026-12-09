import { ApiError } from '@eum/api/errors';
import type { ShopApi } from '@eum/api/shop-api';
import { describe, expect, it, vi } from 'vitest';
import {
  getReviewImageUploadErrorMessage,
  getReviewSubmitErrorMessage,
  ReviewImageUploadError,
  uploadReviewImages,
} from './review-photo-upload';

function shopApiWithUpload(uploadImage: ShopApi['members']['uploadImage']) {
  return { members: { uploadImage } } as unknown as ShopApi;
}

describe('uploadReviewImages', () => {
  it('uploads files in order and returns their fileKeys', async () => {
    const uploadImage = vi.fn(async (file: File) => ({ fileKey: `k-${file.name}`, url: 'u' }));
    const files = [new File(['a'], 'a.png'), new File(['b'], 'b.png')];

    await expect(
      uploadReviewImages(shopApiWithUpload(uploadImage), files, new Map()),
    ).resolves.toEqual(['k-a.png', 'k-b.png']);
    expect(uploadImage.mock.calls.map(([file]) => file.name)).toEqual(['a.png', 'b.png']);
  });

  it('wraps the first failure and stops uploading the rest', async () => {
    const uploadImage = vi
      .fn()
      .mockResolvedValueOnce({ fileKey: 'k1', url: 'u' })
      .mockRejectedValueOnce(new ApiError('HTTP', 'x', { status: 503 }));
    const files = [new File(['a'], 'a.png'), new File(['b'], 'b.png'), new File(['c'], 'c.png')];

    const error = await uploadReviewImages(shopApiWithUpload(uploadImage), files, new Map()).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ReviewImageUploadError);
    expect(uploadImage).toHaveBeenCalledTimes(2);
  });

  it('fails with NOT_IMPLEMENTED when the ShopApi has no member upload', async () => {
    const error = await uploadReviewImages(
      { members: {} } as unknown as ShopApi,
      [new File(['a'], 'a.png')],
      new Map(),
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ReviewImageUploadError);
    expect(getReviewImageUploadErrorMessage(error)).toBe('사진 첨부 기능을 준비하고 있습니다.');
  });
});

describe('getReviewImageUploadErrorMessage', () => {
  it.each([
    [
      { status: 413, serverCode: 'FILE_TOO_LARGE' },
      '사진 용량이 너무 큽니다. 더 작은 사진을 선택해 주세요.',
    ],
    [
      { status: 400, serverCode: 'INVALID_FILE' },
      '올릴 수 없는 사진 파일입니다. 다른 사진을 선택해 주세요.',
    ],
    [
      { status: 503, serverCode: 'UPLOAD_FAILED' },
      '사진 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.',
    ],
    [{ status: 500 }, '사진 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.'],
  ])('maps %j to a fixed message', (details, message) => {
    const error = new ReviewImageUploadError(new ApiError('HTTP', '서버 원문', details));

    expect(getReviewImageUploadErrorMessage(error)).toBe(message);
    expect(message).not.toContain('서버 원문');
  });
});

describe('getReviewSubmitErrorMessage', () => {
  it('uses the review message for failures after the upload step', () => {
    expect(getReviewSubmitErrorMessage(new ApiError('HTTP', 'x', { status: 500 }))).toBe(
      '리뷰를 등록하지 못했습니다. 구매 내역과 입력 내용을 확인해 주세요.',
    );
  });
});
