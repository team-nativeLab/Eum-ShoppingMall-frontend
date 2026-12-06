# Web 장바구니·checkout 서버 API 연동 — 2026-12-05

## 현재 상태

- 이슈: [#218 웹 장바구니·checkout 서버 API 연동](https://github.com/team-nativeLab/Eum-ShoppingMall-frontend/issues/218) — OPEN
- 브랜치: `feature/#218-cart-checkout-api`
- 기준 SHA: `48cdb8a1cbcd7faf8eeaa499f610c264a258f7cc` (`origin/dev` 확인 시점 기준)
- Worktree: `/Users/bagjiseong/.codex/worktrees/cart-checkout-api/Eum-ShoppingMall-frontend`
- 코드 변경은 로컬 worktree에만 있습니다. 커밋·push·PR은 하지 않았습니다.

## 범위와 결정

- 사용자는 2026-12-04에 이번 요청을 Issue #218의 기존 보류보다 우선해 장바구니·배송·server preview와 쿠폰/포인트를 반영하고 SKU UI는 보류한다고 확인했습니다. 결제창 연동은 보류하고 주문 생성까지 진행합니다.
- 사용자는 2026-12-05에 상품 카드·상세 호출부까지 범위를 넓혀 서버 응답 성공 후 성공 안내를 표시하도록 확인했습니다.
- real/mock ShopApi에 회원 장바구니 CRUD, checkout options, 원격지역 배송 확인, 회원 가용 쿠폰, 주문 preview와 주문 생성을 연결했습니다. 주문 금액은 서버 cart/preview 응답을 사용합니다.
- 주문 생성은 `Idempotency-Key`를 사용합니다. 결제 승인·결제창, 주문 취소, 환불 계좌 확인은 UI에서 호출하지 않습니다. Webhook도 브라우저에서 호출하지 않습니다.
- 주문 성공 후 서버 cart를 자동 삭제하지 않습니다. 사용자가 UI에서 삭제한 항목에만 DELETE를 호출합니다.
- SKU 가격/옵션 의미는 보류 상태입니다. 직접 주문에 쓸 SKU ID를 정확히 매핑하지 못하는 경우 주문 대상에서 제외합니다.

## 검증

- API 집중 테스트: 253/253 PASS
- 관련 Web 테스트: 193/193 PASS
- `npm run typecheck --workspace @eum/web` — PASS
- 변경 Web 파일 ESLint 및 Prettier 검사 — PASS
- `npm run build --workspace @eum/web` — PASS
- `git diff --check` — PASS
- 사용자 실행 판정은 browser/screenshot 도구가 없어 수행할 수 없었습니다. 실서버 계정도 없어 회원 실서버 smoke는 미수행입니다.

## 미연결·남은 확인

- `GET /api/v1/shipping-policy`는 별도 UI 동작이 없어 직접 연결하지 않았습니다. 현재 배송비 합계는 서버 cart/preview, 배송 안내 옵션은 checkout options 응답을 사용합니다.
- 결제 승인 `/api/v1/payments/confirm`, 회원 주문 취소, 환불 계좌 확인은 사용자 결정 및 현재 UI 범위에 따라 미연결입니다.
- SKU 옵션 의미와 다중 SKU direct checkout의 정확한 SKU ID 매핑은 사용자 결정 전까지 미확정입니다.
- Swagger에서 장바구니 endpoint별 확정 `serverCode` 매핑과 `POST /api/v1/cart/items` 중복 요청/deduplication 정책을 확인하지 못했습니다. UI는 미확정 코드를 만들지 않고 일반 안전 오류 안내를 사용합니다. 추가 요청 결과가 미확인인 경우 회원별 표식을 유지하고, 응답 장바구니 또는 GET에서 요청 SKU의 기대 수량이 확인된 경우에만 해제합니다.
- 주문 생성에 사용하는 order-level `Idempotency-Key`는 적용했지만, cart add endpoint 자체의 서버 중복 요청 또는 read-after-write 보장은 확인되지 않았습니다. 같은 SKU를 다른 기기에서 동시에 추가하면 수량 비교만으로는 요청 주체의 반영을 확정할 수 없습니다.

---

# Web/Admin 기능 호환성 — 작업 인계

기준일: 2026-10-19

## 현재 상태

- 이슈: [#89](https://github.com/team-nativeLab/Eum-ShoppingMall-frontend/issues/89) — OPEN
- 브랜치: `feature/#89-admin-web-parity`
- Worktree: `/private/tmp/eum-admin-web-parity-89`
- 범위: 전체 Admin 화면과 구매자 Web 흐름의 프론트엔드 mock 연결. 실제 API/DB, 실서비스 인증/인가, 환불/택배 처리는 미구현.

## 완료 내용

- 상품·카테고리·브랜드·홈 편성·이벤트·공지·FAQ·문의·리뷰·주문·클레임·견적·회원·적립금·배송/할인·회사/정책·쿠폰 운영 화면을 추가/보완했습니다.
- 같은 ShopApi mock 인스턴스 안에서 상품/SKU, 주문/배송, 쿠폰/적립금/배송비, 견적, 클레임 및 운영 콘텐츠의 구매자 표시와 Admin 편집·응답을 연결했습니다.
- 회원별 mock 조회, 주문/클레임/반품 수량 검증, 주문 취소 재고·포인트·쿠폰 복원, 내부 정보 구매자 projection 제외를 반영했습니다.
- Admin/Web은 별도 프로세스에서 각자의 mock 메모리를 사용하므로 저장 상태가 프로세스 사이에서 공유되지 않습니다.

## 검증

- `npm test` — PASS, 75 files / 626 tests
- `npm run lint` — PASS
- `npm run typecheck` — PASS
- Admin mock production build — PASS (500KB 이상 chunk 경고)
- Web `npx next build --webpack` — PASS; 기본 Turbopack은 sandbox worker port bind 권한 문제로 대체했습니다.
- `git diff --check` — PASS
- Browser QA: Admin 핵심 화면을 1440×1000으로 확인. 모바일/좁은 화면과 키보드 접근성은 미검증.
- 보안 리뷰: Critical 없음. `.env.production`의 mock 허용과 브라우저에서 변경 가능한 mock 회원 세션은 실제 인증이 아니므로 실데이터와 함께 운영하면 안 됩니다.

## 남은 작업

- 실제 API/DB와 서버 측 관리자 역할 및 회원 소유권 검증을 연결합니다.
- Admin과 Web의 별도 실행 프로세스 사이 저장 상태 공유를 위한 영속 API를 구현합니다.
- 실제 환불/회수/택배 연동과 서버 쿠폰 속도 제한을 구현합니다.
- 변경은 아직 커밋/PR하지 않았습니다. GitHub workflow 진행은 사용자 요청 후 위임합니다.

현재 프론트엔드 mock 구현에는 미해결 질문이 없습니다.

---

# 전역 메뉴 팝업 개선 — 작업 인계

기준일: 2026-10-16

## 현재 상태

- 이슈: [#50 전역 메뉴 팝업 레이아웃 및 애니메이션 개선](https://github.com/team-nativeLab/Eum-ShoppingMall-frontend/issues/50) — OPEN
- PR: [#53 전역 메뉴 팝업 및 애니메이션 개선](https://github.com/team-nativeLab/Eum-ShoppingMall-frontend/pull/53) — Draft, 미병합
- 브랜치: `feature/#50-web-global-menu-popup-animation`
- Worktree: `/private/tmp/eum-worktree-50`

## 완료 내용

- 전체 메뉴 팝업을 viewport 정중앙에 고정하고, 데스크톱 좌우 24px·모바일 16px 여백과 최대 폭 1200px을 적용했습니다.
- 화면 높이에 맞춘 최대 높이와 내부 스크롤을 유지합니다.
- 팝업 shell 전체가 열릴 때 아래로, 닫힐 때 위로 이동합니다. 다섯 대표 카테고리는 별도로 부드럽게 접고 펼칩니다.
- 활성 링크의 초록색 배경은 제거하고 초록색 텍스트·밑줄과 `aria-current`는 유지합니다.
- 상단의 “전체 메뉴” 제목과 하단 고객센터·이용 안내 행은 제거했습니다. 고객지원 카테고리는 유지합니다.

## 검증

- `npx vitest run --project web apps/web/src/components/site-header-navigation.test.tsx` — PASS, 29 tests
- `npm run typecheck -w @eum/web` — PASS
- `npx eslint apps/web/src/components/site-header.tsx apps/web/src/components/site-header-navigation.test.tsx` — PASS
- `npx prettier --check apps/web/src/components/site-header.tsx apps/web/src/components/site-header-navigation.test.tsx` — PASS
- `git diff --check` — PASS
- Browser QA: 1440×1000 데스크톱 중심 `(720, 500)`, 390×300 모바일 중심 `(195, 150)`; 페이지 스크롤 후에도 중심 유지, 모바일 내부 스크롤, 활성 링크 배경 투명, 진입·종료 방향 확인.
- GitHub CI의 typecheck·lint·test·build 및 Web real-mode build, Vercel preview checks — PASS. E2E workflow는 SKIPPED.
- 전체 테스트와 전체 빌드는 로컬에서 별도로 실행하지 않았습니다.

## 남은 작업

- PR #53의 리뷰와 피드백을 처리합니다.
- 저장소 GitHub 규칙에 따라 사용자가 요청한 뒤 Draft를 Ready로 바꾸거나 병합합니다.
- 병합 후 이슈 #50 종료와 CI 상태를 확인하고 전용 worktree를 정리합니다.

현재 구현 관련 미해결 질문은 없습니다.

---

# Admin 대시보드 누락 값 UI — 작업 인계

기준일: 2026-12-06

## 현재 상태

- 이슈: [#194 Admin 대시보드 API 연동](https://github.com/team-nativeLab/Eum-ShoppingMall-frontend/issues/194) — OPEN
- PR: [#263 대시보드 누락 값 기본 UI 표시](https://github.com/team-nativeLab/Eum-ShoppingMall-frontend/pull/263) — OPEN / Draft, base `dev`
- 브랜치: `feature/#194-admin-dashboard-empty-state`
- 최신 커밋: `eedd788234e0bd175ddb9212bab0a0e3f0d06b02` (`style: [#194] 대시보드 포맷 수정`), 앞선 기능 커밋 `f103208c5935f27a63c7ae2760330f69915cab69`
- Worktree: `/Users/bagjiseong/.codex/worktrees/admin-dashboard-empty-state/Eum-ShoppingMall-frontend`
- 원래 checkout의 `feature/#200-admin-member-status-filter`에 있던 staged·unstaged 변경은 보존했습니다.

## 완료 내용

- 로딩·요청 실패·응답 필드 누락에도 제목, 기간 선택기, KPI 카드 구조를 표시합니다.
- 누락된 KPI와 `from`은 `—`, 실제 0은 `0`으로 표시합니다. 요청 실패에는 기존 오류 안내와 재시도를 제공합니다.
- API adapter는 누락값을 `null`로 나타내고 잘못된 값·기간·날짜 검증을 유지합니다.
- `docs/PRODUCT_BRIEF.md`에 결정과 출처를 기록했습니다. 제품 의도 브리프는 2026-12-06 사용자가 “그대로 맞음 (추천)”으로 재확인했습니다.

## 검증 및 리뷰

- 관련 테스트: `npx vitest run apps/admin/src/pages/AdminDashboardPage.test.tsx packages/api/src/real-api.test.ts` — PASS, 2 files / 212 tests.
- `npm run typecheck --workspace @eum/admin` — PASS.
- `npm run typecheck --workspace @eum/api` — PASS.
- 대상 파일 Prettier 검사와 `git diff --check` — PASS.
- reviewer 사후 검토 — CLEAN.
- user_reviewer 브라우저 실행 판정 — INCONCLUSIVE. 브라우저 도구·인증된 세션이 없어 런타임 화면과 흐름은 확인하지 못했습니다.
- PR 최신 외부 상태 확인 시각: `2026-12-06T14:38:53Z`. PR #263은 OPEN/Draft, `mergeStateStatus=UNSTABLE`. 최신 체크의 `typecheck · lint · test · build`, `Web real-mode build`, `Vercel Preview Comments`는 PASS; Web E2E는 skipped. `Vercel – eum-shopping-mall-frontend`는 FAIL, 다른 Vercel 체크는 ignored build step으로 취소됐습니다. CI 진단에서 최초 Actions 실패는 두 파일의 format 오류로 확인됐고, 포맷 수정 후 최신 필수 체크는 통과했습니다. Vercel 실패 원인은 미확인입니다.
- PR 생성 전 sync-check는 보호 API 조회 `UNKNOWN` 때문에 exit 2였고, 최신 `dev`가 브랜치 기준보다 2개 커밋 앞서 있었습니다. merge/rebase하지 않았습니다.

## 남은 작업

- PR #263의 최신 CI 상태를 확인합니다. Vercel 실패가 지속되면 `ci_cd`/Vercel 진단 절차로 원인을 확인합니다.
- 사용자 별도 요청 전에는 PR을 Draft에서 Ready로 바꾸거나 병합하지 않습니다.
- UI 런타임 점검이 필요하면 브라우저 도구와 인증된 테스트 세션을 준비한 뒤 다시 판정합니다.

현재 코드 검토상 남은 Critical·Warning은 없습니다.
