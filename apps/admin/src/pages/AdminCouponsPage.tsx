import { AdminNotice, AdminPageHeader } from '@/components/AdminUI';

export function AdminCouponsPage() {
  return (
    <section aria-label="쿠폰 관리">
      <AdminPageHeader title="쿠폰 관리" />
      <AdminNotice tone="warning">
        쿠폰 생성·수정·발급 API와 운영 정책이 확정되지 않아 사용할 수 없습니다.
      </AdminNotice>
    </section>
  );
}
