export const MAX_CLAIM_ATTACHMENTS = 5;
export const MAX_CLAIM_ATTACHMENT_SIZE = 5 * 1024 * 1024;

const CLAIM_ATTACHMENT_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

export function getClaimAttachmentError(file: File): string | null {
  if (!CLAIM_ATTACHMENT_MIME_TYPES.has(file.type.toLowerCase()))
    return 'JPG, PNG, GIF, WEBP 이미지 파일만 첨부할 수 있습니다.';
  if (file.size > MAX_CLAIM_ATTACHMENT_SIZE) return '5MB 이하의 이미지 파일만 첨부할 수 있습니다.';
  return null;
}
