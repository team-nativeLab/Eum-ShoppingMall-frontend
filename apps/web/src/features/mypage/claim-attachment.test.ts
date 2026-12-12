import { describe, expect, it } from 'vitest';
import { getClaimAttachmentError, MAX_CLAIM_ATTACHMENT_SIZE } from './claim-attachment';

describe('반품·교환 신청 첨부 검증', () => {
  it.each(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])(
    '허용된 이미지 형식 %s를 받습니다',
    (type) => {
      expect(
        getClaimAttachmentError(new File(['image'], 'photo', { type, lastModified: 1 })),
      ).toBeNull();
    },
  );

  it('5MiB 경계는 허용하고 초과는 거부합니다', () => {
    const withinLimit = new File([new Uint8Array(MAX_CLAIM_ATTACHMENT_SIZE)], 'photo.jpg', {
      type: 'image/jpeg',
    });
    const tooLarge = new File([new Uint8Array(MAX_CLAIM_ATTACHMENT_SIZE + 1)], 'photo.jpg', {
      type: 'image/jpeg',
    });

    expect(getClaimAttachmentError(withinLimit)).toBeNull();
    expect(getClaimAttachmentError(tooLarge)).toContain('5MB 이하');
  });

  it('이미지 MIME이 아닌 파일은 거부합니다', () => {
    expect(
      getClaimAttachmentError(new File(['text'], 'notes.txt', { type: 'text/plain' })),
    ).toContain('이미지 파일만');
  });
});
