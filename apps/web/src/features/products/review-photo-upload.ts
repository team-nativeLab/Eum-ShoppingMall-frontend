import { ApiError } from '@eum/api/errors';
import type { ShopApi } from '@eum/api/shop-api';

/** 리뷰 한 건에 첨부할 수 있는 사진 수. 기본값입니다(관리자 기준 재사용). 서버 값이 다르면 서버를 따릅니다. */
export const REVIEW_IMAGE_MAX_COUNT = 5;
/** 사진 한 장의 최대 용량(바이트). 기본값 5MB이며 서버 값이 다르면 서버를 따릅니다. */
export const REVIEW_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** 첨부 가능한 사진 형식(MIME). 기본값이며 서버 값이 다르면 서버를 따릅니다. */
export const REVIEW_IMAGE_ACCEPT_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** 선택한 사진 한 장의 형식·용량을 검사합니다. 통과하면 null, 아니면 화면에 보일 문구입니다. */
export function validateReviewImageFile(file: File): string | null {
  if (!REVIEW_IMAGE_ACCEPT_TYPES.includes(file.type)) {
    return '지원하지 않는 사진 형식입니다. jpg·png·gif·webp 파일을 선택해 주세요.';
  }
  if (file.size > REVIEW_IMAGE_MAX_BYTES) {
    return '사진은 한 장당 5MB 이하만 첨부할 수 있습니다.';
  }
  return null;
}

/**
 * 사진 업로드 단계에서 난 실패를 표시합니다. 등록(createReview) 단계 실패와 문구를 나누기 위해 씁니다.
 * failure에는 원래 오류(ApiError 등)를 그대로 담습니다.
 */
export class ReviewImageUploadError extends Error {
  readonly failure: unknown;

  constructor(failure: unknown) {
    super('리뷰 사진 업로드에 실패했습니다.');
    this.name = 'ReviewImageUploadError';
    this.failure = failure;
  }
}

/**
 * 선택한 사진을 한 장씩 올리고 fileKey 목록을 돌려줍니다. 순서를 지키려고 순차로 올립니다.
 * uploadedKeyByFile에 이미 받은 fileKey가 있는 사진은 다시 올리지 않습니다(등록 실패 뒤 재시도 재사용).
 * 한 장이라도 실패하면 ReviewImageUploadError로 끊고, 호출 측은 리뷰를 등록하지 않습니다.
 */
export async function uploadReviewImages(
  shopApi: ShopApi,
  files: readonly File[],
  uploadedKeyByFile: Map<File, string>,
): Promise<string[]> {
  if (!shopApi.members.uploadImage) {
    throw new ReviewImageUploadError(
      new ApiError('NOT_IMPLEMENTED', '회원 사진 업로드 API가 연결되지 않았습니다.'),
    );
  }
  const imageKeys: string[] = [];
  for (const file of files) {
    const reusedKey = uploadedKeyByFile.get(file);
    if (reusedKey !== undefined) {
      imageKeys.push(reusedKey);
      continue;
    }
    try {
      const uploaded = await shopApi.members.uploadImage(file);
      uploadedKeyByFile.set(file, uploaded.fileKey);
      imageKeys.push(uploaded.fileKey);
    } catch (error) {
      throw new ReviewImageUploadError(error);
    }
  }
  return imageKeys;
}

/**
 * 사진 업로드 실패를 고정 문구로 바꿉니다. 서버 message 원문은 화면에 쓰지 않습니다.
 * 413 FILE_TOO_LARGE, 400 INVALID_FILE, 503 UPLOAD_FAILED를 serverCode 또는 HTTP 상태로 나눕니다.
 */
export function getReviewImageUploadErrorMessage(error: unknown): string {
  const failure = error instanceof ReviewImageUploadError ? error.failure : error;
  if (failure instanceof ApiError) {
    if (failure.status === 413 || failure.serverCode === 'FILE_TOO_LARGE') {
      return '사진 용량이 너무 큽니다. 더 작은 사진을 선택해 주세요.';
    }
    if (failure.status === 400 || failure.serverCode === 'INVALID_FILE') {
      return '올릴 수 없는 사진 파일입니다. 다른 사진을 선택해 주세요.';
    }
    if (failure.status === 503 || failure.serverCode === 'UPLOAD_FAILED') {
      return '사진 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.';
    }
    if (failure.status === 401 || failure.code === 'INVALID_CREDENTIALS') {
      return '로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    }
    if (failure.code === 'NOT_IMPLEMENTED') return '사진 첨부 기능을 준비하고 있습니다.';
  }
  return '사진 업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.';
}

/** 리뷰 등록 실패 문구. 사진 업로드 단계 실패는 사진 문구, 그 밖은 등록 문구를 씁니다. */
export function getReviewSubmitErrorMessage(error: unknown): string {
  if (error instanceof ReviewImageUploadError) return getReviewImageUploadErrorMessage(error);
  return '리뷰를 등록하지 못했습니다. 구매 내역과 입력 내용을 확인해 주세요.';
}
