import { cx } from '@eum/ui/lib/cx';
import type { ReactNode } from 'react';

/**
 * 1296 컨테이너(Figma 1440 프레임 · 좌우 72).
 * 좌우 20 여백을 기본으로 두고, 390px 미만에서는 좌우 16 여백을 둡니다. 최대 폭은 1296 + 여백 40입니다.
 * 1440에서는 바깥 여백 52 + 안쪽 20 = 72로 Figma와 같고, 작은 화면에서도 내용 여백을 유지합니다.
 * 컨테이너만 가운데 정렬합니다(HANDOFF 7.5).
 */
export function PageContainer({
  children,
  className,
  maxWidth = 'web',
}: {
  children: ReactNode;
  className?: string;
  maxWidth?: 'web' | 'web-detail';
}) {
  const maxWidthClassName =
    maxWidth === 'web-detail' ? 'max-w-[1240px]' : 'max-w-[calc(var(--container-web)+40px)]';

  return (
    <div
      className={cx(
        'page-container mx-auto w-full px-20 max-mweb:px-16',
        maxWidthClassName,
        className,
      )}
    >
      {children}
    </div>
  );
}
