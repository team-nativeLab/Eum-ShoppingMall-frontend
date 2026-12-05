import { AdminNotice, AdminPageHeader } from '@/components/AdminUI';

export function AdminPointsPage() {
  return (
    <section aria-label="적립금 관리">
      <AdminPageHeader title="적립금 관리" />
      <AdminNotice tone="warning">
        적립금 잔액 조정과 원장 등록은 API 계약 및 운영 규칙이 확정될 때까지 사용할 수 없습니다.
      </AdminNotice>
    </section>
  );
}
