import { AdminNotice, AdminPageHeader } from '@/components/AdminUI';

export function AdminClaimsPage() {
  return (
    <section aria-label="취소·반품·교환 관리">
      <AdminPageHeader title="취소·반품·교환" />
      <AdminNotice tone="warning">
        클레임 조회와 상태 변경 API 계약 및 취소·반품 처리 규칙이 확정되지 않아 사용할 수 없습니다.
      </AdminNotice>
    </section>
  );
}
