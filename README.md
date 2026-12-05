# Eum-ShoppingMall-frontend

안전맛집 쇼핑몰의 구매자용 Web과 관리자용 Admin을 한 저장소에서 개발하는 프론트엔드 모노레포입니다.

## 목차
- [개요](#개요)
- [기술 스택](#기술-스택)
- [요구 환경](#요구-환경)
- [시작하기](#시작하기)
- [스크립트](#스크립트)
- [프로젝트 구조](#프로젝트-구조)
- [목 API와 환경변수](#목-api와-환경변수)
- [디자인 토큰](#디자인-토큰)
- [비즈니스 규칙](#비즈니스-규칙)
- [배포(Vercel Preview 목 데모)](#배포vercel-preview-목-데모)
- [테스트와 CI](#테스트와-ci)
- [브랜치 전략](#브랜치-전략)
- [진행 단계](#진행-단계)
- [보안 제보](#보안-제보)

## 개요
안전맛집 쇼핑몰(산업 안전용품 온라인 쇼핑몰)의 hi-fi 디자인을 실제로 동작하는 프론트엔드로 구현합니다.
npm workspaces 모노레포로 구성되며, 두 앱이 디자인 토큰·공통 컴포넌트(`@eum/ui`)와 타입·API 레이어(`@eum/api`)를 함께 씁니다.

- **Web** (`apps/web`): 구매자용 쇼핑몰. 데스크톱(1440) 디자인과, 모바일 디자인이 있는 일부 화면(메인, 상품 상세)의 모바일웹(390) 디자인을 함께 대응합니다. 스타일은 모바일 우선으로 작성합니다([디자인 토큰](#디자인-토큰) 참고).
- **Admin** (`apps/admin`): 상품·카테고리·주문·회원·고객지원 문의와 홈 배송·서비스 혜택을 관리하는 관리자 SPA. 데스크톱만 대응합니다.

Web의 구매자 쇼핑 API는 `real` 모드에서 일부 조회를 실제 서버에 연결합니다. 현재 홈 조회(`home.getContent`, `GET /api/v1/home`; 화면 사용 필드 `heroSlides`, `promoBanners`, `serviceBenefits`, `featuredProducts`), 노출 중인 팝업 조회(`popups.list`, `GET /api/v1/popups`), 상품 목록·검색·자동완성·카테고리·브랜드 목록·필터 집계·추천 상품·상품 상세·관련 상품과 추천 검색어(`search.recommendedKeywords`, `GET /api/v1/search/recommended-keywords`)를 지원합니다. Web 구매자 로그인·회원가입은 쇼핑 API 모드와 관계없이 항상 실인증 API를 사용합니다. 공용 로그인(`POST /api/v1/auth/login`) 응답의 역할에 따라 구매자는 쇼핑몰로, 관리자는 MFA 인증 단계로 이동합니다. 구매자 로그인·현재 회원 조회(`GET /api/v1/me`)·refresh·로그아웃, 이메일 인증번호 발송·확인과 인증 token을 포함한 가입이 서버 API에 연결되어 있습니다. Vercel Production에서는 `NEXT_PUBLIC_AUTH_MODE=real`과 HTTPS origin인 `NEXT_PUBLIC_AUTH_API_BASE_URL`이 필수이며, 전역 `NEXT_PUBLIC_API_MODE`나 `NEXT_PUBLIC_API_BASE_URL`을 인증 설정 fallback으로 사용하지 않습니다. OAuth UI와 PKCE callback 흐름은 구현되어 있지만 provider 키, redirect 등록, callback 보안 readiness 설정이 필요합니다. 그 밖의 연결되지 않은 API는 `NOT_IMPLEMENTED` 오류를 반환합니다. 상품명·가격·이름·전화번호처럼 서버에서 와야 할 값을 화면 코드에 하드코딩하지 않습니다.

Admin의 `real` 모드는 로그인·MFA 설정/검증·세션 갱신/종료와 현재 관리자 조회, 대시보드 집계(`dashboard.getAdminSummary`, `GET /api/v1/admin/dashboard`), 홈 편성(`home.getAdminContent`, `GET /api/v1/admin/home`; `home.saveAdminContent`, `PUT /api/v1/admin/home`), 고객지원의 1:1 문의·상품 문의·리뷰·FAQ·공지 Swagger API를 지원합니다. 로그인은 Web의 공용 로그인 화면에서 시작하며, Admin 계정은 서버가 반환한 역할로 Admin 흐름에 진입합니다. MFA 인증 후 발급된 Admin Access token은 메모리에만 보관하고, 관리자 refresh cookie로 갱신합니다. 보호 API 요청에는 Admin bearer token을 사용하며 회원 세션과 분리됩니다. 조회 기간은 `TODAY`(오늘), `WEEK`(최근 7일), `MONTH`(최근 30일)이며, 결제 완료 주문 수·매출·신규 회원 수·현재 대기 문의 수를 표시합니다. 대기 문의 수는 조회 기간과 무관한 현재 값입니다. API 응답의 대기 견적 수는 제거된 견적 흐름에 따라 화면에 표시하지 않습니다. 홈 추천 상품 편집은 상품 목록 API 연결 전까지 real mode에서 사용할 수 없으며, 기존 서버 추천 상품 ID는 전체 저장 payload에 보존됩니다. 그 밖의 연결되지 않은 API는 `NOT_IMPLEMENTED` 오류를 반환합니다. 프론트엔드 빌드·테스트는 실서버 smoke test를 대신하지 않으며 실제 서버 연동 성공 여부는 확인되지 않았습니다.

Admin real mode는 기존 고객지원 API와 함께 주문·회원 목록 및 상세 조회와 회원 상태 변경 계약을 지원합니다. 회원 상태 변경은 현재 회원 상세를 먼저 조회하며, `WITHDRAWN` 상태이거나 상세 상태를 확인할 수 없으면 PATCH하지 않습니다. 클라이언트의 사전 조회만으로 조회와 변경 사이의 상태 경쟁을 막을 수 없으므로, 서버도 상태 변경 시점에 회원 상태를 원자적으로 검증해야 합니다. 주문 상태 변경·송장 등록은 상태 전이 규칙 확인 전까지, 주문 취소는 취소 허용 상태 계약 확인 전까지 연결되지 않았습니다.

Admin 운영 정보 화면은 회사 정보 조회·저장(`GET/PUT /api/v1/admin/company`), 법률 문서 목록·유형별 저장(`GET /api/v1/admin/legal-documents`, `PUT /api/v1/admin/legal-documents/{id}`), 배송 정책 조회·저장(`GET/PUT /api/v1/admin/shipping-policy`)을 사용합니다. 배송 정책은 서버 스키마가 지원하는 배송 관련 필드만 real mode에서 편집할 수 있습니다. UI에 남아 있는 할인율 등 서버 계약이 지원하지 않는 설정은 real mode에서 사용할 수 없으며, mock mode에서는 기존 mock 동작을 유지합니다.

각 앱의 쇼핑 API가 `mock` 모드이면 Web과 Admin의 쇼핑 데이터에 목 API를 사용합니다. Admin 인증도 `VITE_API_MODE=mock`일 때 개발용 목 인증을 사용하지만, Web 구매자 로그인·회원가입은 쇼핑 API가 `mock`이어도 항상 실인증 API를 사용합니다. 상품명·가격·이름·전화번호처럼 서버에서 와야 할 값을 화면 코드에 하드코딩하지 않습니다.

## 기술 스택
| 영역 | 사용 기술 |
|---|---|
| 언어 | TypeScript ~6.0 |
| UI | React 19 |
| Web | Next.js 16 (App Router) |
| Admin | Vite 8 SPA + React Router 8 |
| 스타일 | Tailwind CSS v4 (web: `@tailwindcss/postcss`, admin: `@tailwindcss/vite`), Pretendard 폰트, lucide-react 아이콘 |
| 서버 상태 | TanStack Query v5 |
| 단위 테스트 | Vitest 5, Testing Library, jsdom |
| E2E | Playwright |
| 품질 | ESLint 10 (flat config), Prettier 3 + `prettier-plugin-tailwindcss` |
| 패키지 관리 | npm workspaces (`packageManager: npm@11.12.1`) |

## 요구 환경
- Node.js **24.15.0 이상** (`.nvmrc`: `24.15.0`, `package.json` `engines.node: >=24.15.0`)
- npm **11** (`packageManager: npm@11.12.1`). 락파일은 `package-lock.json`이며 pnpm·yarn·bun은 쓰지 않습니다.

```bash
nvm use   # .nvmrc 기준 Node 24.15.0
```

## 시작하기
### 1. 설치
```bash
git clone https://github.com/team-nativeLab/Eum-ShoppingMall-frontend.git
cd Eum-ShoppingMall-frontend
npm ci
```

### 2. 환경변수
루트 `.env.example`에 앱별 변수와 규칙이 정리되어 있습니다. 해당 부분을 복사해 앱별 `.env.local`을 만듭니다. `.env*` 파일은 `.env.example`을 빼고 커밋하지 않습니다.

```bash
# apps/web/.env.local
NEXT_PUBLIC_API_MODE=real
NEXT_PUBLIC_API_BASE_URL=https://eum.https.gsmsv.site
NEXT_PUBLIC_MOCK_SCENARIO=normal

# apps/admin/.env.local
VITE_API_MODE=real
VITE_API_BASE_URL=https://eum.https.gsmsv.site
VITE_MOCK_SCENARIO=normal
VITE_WEB_BASE_URL=http://localhost:3000
```

> `NEXT_PUBLIC_*`, `VITE_*` 변수는 브라우저 번들에 포함되므로 비밀값을 넣지 않습니다.
> base URL은 origin이며 API endpoint는 `/api/v1/...` 경로를 사용합니다. `real` 모드는 mock 호출을 멈추며, 연결되지 않은 기능은 `NOT_IMPLEMENTED` 오류를 반환합니다.
> 개발 서버에서는 모드 값이 비어 있으면 자동으로 `mock`이 쓰입니다. 자세한 규칙은 [목 API와 환경변수](#목-api와-환경변수)를 참고하세요.

### 3. 개발 서버 실행
```bash
npm run dev:web     # Web   → http://localhost:3000 (Next.js 기본 포트)
npm run dev:admin   # Admin → http://localhost:5173 (strictPort)
```

- Admin 포트는 `apps/admin/vite.config.ts`에 고정되어 있습니다(dev `5173`, preview `4173`, `strictPort: true` — 포트가 사용 중이면 다른 포트로 넘어가지 않고 실패합니다).
- Web 포트는 별도 설정 없이 Next.js 기본값(3000)을 씁니다. Playwright 설정도 `http://localhost:3000`을 기준으로 합니다.

## 스크립트
루트에서 실행합니다.

| 명령 | 설명 |
|---|---|
| `npm run dev:web` | Web 개발 서버 (`next dev`) |
| `npm run dev:admin` | Admin 개발 서버 (`vite`) |
| `npm run build` | Admin → Web 순서로 빌드 (`scripts/build-all.mjs`). 로컬에서 API 모드를 지정하지 않으면 **목 모드 검증 빌드(배포용 아님)**, CI(`CI=true`)에서는 모드 미지정 시 실패 — [빌드와 배포](#빌드와-배포) 참고 |
| `npm run build:web` | Web만 빌드 (`next build`, 배포 env 검증 적용) |
| `npm run build:admin` | Admin만 빌드 (`vite build`, 배포 env 검증 적용) |
| `npm run typecheck` | 루트 설정 파일 + 모든 워크스페이스 타입 검사 (web은 `next typegen` 포함) |
| `npm run lint` | ESLint 검사 |
| `npm run lint:fix` | ESLint 자동 수정 |
| `npm run format` | Prettier로 전체 포맷 |
| `npm run format:check` | Prettier 포맷 검사 |
| `npm run test` | Vitest 단위 테스트 1회 실행 |
| `npm run test:watch` | Vitest watch 모드 |
| `npm run test:e2e` | Playwright E2E (아래 [E2E](#e2e-playwright) 참고) |

워크스페이스 전용 스크립트: `apps/web`의 `start`(`next start`), `typegen`(`next typegen`), `apps/admin`의 `preview`(`vite preview`). 예: `npm run preview --workspace @eum/admin`

## 프로젝트 구조
```
Eum-ShoppingMall-frontend/
├── apps/
│   ├── web/                     # @eum/web — Next.js App Router 구매자 쇼핑몰
│   │   └── src/
│   │       ├── app/             # layout, page, providers, globals.css
│   │       ├── components/      # site-header, site-footer, cart-link, page-container
│   │       ├── features/        # 기능 단위 코드 (cart, products)
│   │       └── lib/             # api-config.ts(env 검증), shop-api.ts, member-auth.ts
│   └── admin/                   # @eum/admin — Vite + React Router 관리자 SPA
│       └── src/
│           ├── components/      # AdminSidebar, AdminTopBar, AdminUI, PriceVisibilityConfirmDialog
│           ├── layouts/         # AdminLayout
│           ├── pages/           # 대시보드, 상품·카테고리·주문·회원·고객지원 관리, 로그인, 오류 화면
│           ├── lib/             # API·인증 설정, 관리자 가격 미리보기, 동시성 유틸리티
│           └── routes.tsx       # 관리자 라우트 정의
├── packages/
│   ├── ui/                      # @eum/ui — 디자인 토큰(tokens.css) + 공통 컴포넌트
│   │   └── src/
│   │       ├── tokens.css
│   │       ├── components/      # Button, TextField, Checkbox, Modal, Pagination 등
│   │       └── lib/             # cx, pagination
│   └── api/                     # @eum/api — 타입, 목 API, mock/real 전환
│       └── src/
│           ├── config.ts        # 환경변수 검증 → ApiConfig
│           ├── shop-api.ts      # ShopApi 인터페이스
│           ├── mock-api.ts      # 목 구현 (createMockApi)
│           ├── real-api.ts      # 실제 API (구매자 조회, 공용/Admin 인증, 지원되는 Admin API 연결; 미구현 메서드는 NOT_IMPLEMENTED)
│           ├── mock/            # 목 데이터 (패키지 내부 전용)
│           ├── price.ts         # 금액 표시 규칙
│           ├── cart.ts          # 장바구니 그룹·합계 규칙
│           ├── auth.ts          # 인증 클라이언트 타입, real 회원·관리자 인증
│           ├── mock-auth.ts     # 개발용 목 인증 스텁
│           └── types.ts, errors.ts, query-keys.ts, redirect.ts
├── e2e/                         # Playwright 스펙 (web.*.spec.ts, admin.*.spec.ts)
├── test/                        # Vitest 공통 setup (jest-dom, 정리)
├── scripts/build-all.mjs        # 루트 npm run build (목 모드 검증 빌드 기본값)
├── .github/
│   ├── workflows/ci.yml
│   └── dependabot.yml           # npm·GitHub Actions 주간 업데이트 PR
├── .env.example                 # 환경변수 이름과 규칙
├── SECURITY.md                  # 보안 취약점 제보 정책
├── vitest.config.ts
├── playwright.config.ts
├── eslint.config.mjs
└── tsconfig.base.json
```

워크스페이스 패키지(`@eum/ui`, `@eum/api`)는 빌드 없이 TypeScript 소스로 배포되며, Web은 `next.config.ts`의 `transpilePackages`로 함께 변환합니다. 두 앱 모두 `@/`가 각 앱의 `src`를 가리킵니다.

## 목 API와 환경변수
화면은 각 앱의 `src/lib/shop-api.ts`의 `getShopApi()`가 돌려주는 `ShopApi`(`@eum/api/shop-api` 인터페이스)로만 데이터를 조회합니다. 이 함수가 설정에 따라 `createMockApi()`(`@eum/api/mock-api`) 또는 `createRealApi()`(`@eum/api/real-api`)를 고릅니다. 두 구현은 같은 인터페이스를 따르며, `real` 모드는 연결된 API만 서버에 요청합니다. 아직 연결되지 않은 메서드는 mock 결과로 대체하지 않고 `NOT_IMPLEMENTED` 오류를 반환합니다. 목 구현은 동적 import로 불러와 `real` 모드 번들에 목 데이터가 들어가지 않게 합니다.

`packages/api`는 환경변수를 직접 읽지 않습니다. 각 앱의 `src/lib/api-config.ts`와 빌드 설정(`next.config.ts`, `vite.config.ts`)이 자기 환경변수를 읽어 `resolveApiConfig()`에 넘깁니다.

| 용도 | Web (`apps/web`) | Admin (`apps/admin`) | 값 |
|---|---|---|---|
| API 모드 | `NEXT_PUBLIC_API_MODE` | `VITE_API_MODE` | `mock` 또는 `real` |
| 실제 API 주소 | `NEXT_PUBLIC_API_BASE_URL` | `VITE_API_BASE_URL` | 쇼핑 API `real` 모드에서 필수 |
| Web 구매자 인증 모드 | `NEXT_PUBLIC_AUTH_MODE` | — | Vercel Production에서 `real` 필수; Local/Preview는 미설정 시 `NEXT_PUBLIC_API_MODE` fallback |
| Web 구매자 인증 API 주소 | `NEXT_PUBLIC_AUTH_API_BASE_URL` | — | Vercel Production에서 HTTPS origin 필수; Local/Preview는 미설정 시 `NEXT_PUBLIC_API_BASE_URL` fallback |
| 목 응답 시나리오 | `NEXT_PUBLIC_MOCK_SCENARIO` | `VITE_MOCK_SCENARIO` | `normal`(기본), `empty`, `error` |
| 쇼핑몰 보기 링크 | — | `VITE_WEB_BASE_URL` | Admin TopBar "쇼핑몰 보기" 링크 주소. 비우면 링크를 숨김 |

앱별 기본 API 변수는 `.env.example`에 문서화되어 있습니다(`ALLOW_MOCK_IN_PRODUCTION`은 주석 처리된 예시). 구매자 인증 전용 API origin 설정은 [인증](#인증)을 참고하세요. `MOCK_SCENARIO`를 `empty`/`error`로 바꾸면 빈 상태·에러 화면을 재현할 수 있습니다.

### 모드 결정 규칙 (`packages/api/src/config.ts`)
- 앱 진입점(`apps/*/src/lib/api-config.ts`)과 빌드 설정(`apps/web/next.config.ts`, `apps/admin/vite.config.ts`)이 같은 `resolveApiConfig()`로 검증합니다.
- 런타임(`resolveApiConfig()`)에서는 모드가 비어 있으면 **개발에서는 `mock`, 운영에서는 `real`** 로 봅니다. 단, 운영 빌드 시점 검사(`assertBuildApiEnv()`)는 모드 생략을 허용하지 않습니다([빌드와 배포](#빌드와-배포) 참고).
- Production은 각 앱에서 `real` 모드 또는 해당 앱의 `*_ALLOW_MOCK_IN_PRODUCTION=true`를 명시한 테스트용 `mock` 모드를 허용합니다. opt-in 없이는 실패합니다.
- `real` 모드에는 공백이 아닌 `API_BASE_URL`이 필요합니다. `real` 모드에서는 `MOCK_SCENARIO` 값을 검사하지 않습니다.
- `mock`/`real`, `normal`/`empty`/`error` 외의 값은 조용히 넘어가지 않고 `ApiConfigError`를 던집니다.
- 개발 서버에서는 설정 오류가 첫 조회에서 드러나며, 화면은 에러 상태를 보여 줍니다. 운영 빌드에서는 아래처럼 빌드 단계에서 먼저 실패합니다.
- 목 API·목 인증 팩토리도 `assertMockAllowed()`로 같은 조건을 한 번 더 확인합니다.

### 빌드와 배포
- **루트 `npm run build`는 검증용입니다.** `scripts/build-all.mjs`가 Admin → Web 순서로 빌드합니다.
  - 로컬에서 `NEXT_PUBLIC_API_MODE`/`VITE_API_MODE`가 없으면 해당 앱에 `mock`을 넣어 **목 모드 검증 빌드(배포용 아님)** 로 진행하고 경고를 출력합니다.
  - **CI(`CI=true`)에서는 모드가 없으면 기본값을 넣지 않고 실패합니다.** 워크플로 env에 `*_API_MODE`를 명시해야 합니다.
  - 모드를 지정하면(빈 문자열 포함) 그 값을 그대로 넘기며, 검사는 각 앱 빌드 설정이 합니다. 빈 문자열은 아래 규칙에 따라 앱 빌드에서 실패합니다.
- **배포는 앱별 빌드 명령과 배포 환경변수로 합니다.** Production에서 `real` 모드를 쓰면 HTTPS API 주소가 필요합니다. 테스트 전용 `mock` 모드는 각 앱의 `*_ALLOW_MOCK_IN_PRODUCTION=true`를 별도로 명시해야 합니다. 루트의 `build:web`/`build:admin`은 각각 `npm run build -w @eum/web`, `npm run build -w @eum/admin`과 같습니다. 예:

  ```bash
  NEXT_PUBLIC_API_MODE=real NEXT_PUBLIC_API_BASE_URL=https://eum.https.gsmsv.site npm run build -w @eum/web
  VITE_API_MODE=real VITE_API_BASE_URL=https://eum.https.gsmsv.site npm run build -w @eum/admin
  ```

  테스트 전용 Production mock 빌드는 앱에 맞는 opt-in 변수를 함께 지정합니다. Web과 Admin을 묶어 빌드할 때 두 변수 모두 필요합니다.

  ```bash
  NEXT_PUBLIC_API_MODE=mock NEXT_PUBLIC_ALLOW_MOCK_IN_PRODUCTION=true \
    VITE_API_MODE=mock VITE_ALLOW_MOCK_IN_PRODUCTION=true npm run build
  ```

- 운영 빌드는 빌드 시점에 `assertBuildApiEnv()`(`packages/api/src/config.ts`)로 API 설정을 검사해, 아래 경우 **빌드를 실패시킵니다**.
  - Production에서 `*_API_MODE=mock`인데 해당 앱의 `*_ALLOW_MOCK_IN_PRODUCTION=true`가 없을 때
  - `real`인데 `*_API_BASE_URL`이 없거나 공백일 때
- 단, Web은 커밋된 `apps/web/.env.production`이 로컬에서 모드가 비어 있으면 검증용 목 빌드가 됩니다([배포(Vercel Preview 목 데모)](#배포vercel-preview-목-데모)). 셸·CI·Vercel에서 지정한 환경변수가 이 파일보다 우선합니다.
- 검사 시점: Web은 `next build`(`next typegen` 제외), Admin은 `vite build`면 `--mode`와 무관하게(예: `--mode staging`) 항상 검사합니다. Admin의 운영 여부는 `NODE_ENV`(없으면 `production`) 기준입니다.
- 각 앱의 `src/lib/shop-api.ts`는 빌드 때 치환되는 모드 상수로 mock/real 쇼핑 API를 선택합니다. Web 구매자 인증 로더(`apps/web/src/lib/member-auth.ts`)는 항상 real adapter를 사용하고 `@eum/api/mock-auth`를 불러오지 않습니다. Admin 인증 로더는 Admin 앱의 인증 모드에 따라 adapter를 선택합니다.
- `real` API는 구매자 로그인·이메일 회원가입·OAuth 흐름, Admin 로그인/MFA·별도 세션, 구매자 홈·팝업·상품 조회와 Admin 대시보드·홈 편성·고객지원·회사 정보·법률 문서·배송 정책을 연결했습니다. 미구현 API는 `NOT_IMPLEMENTED` 오류를 반환합니다. cookie 속성, CORS/Origin·CSRF 정책, MFA 운영 설정 및 실서버 smoke test는 배포 환경에서 확인이 필요합니다. real mode 홈 추천 상품 선택은 상품 목록 API가 연결될 때까지 비활성화되며 서버 추천 상품 ID는 저장 시 보존됩니다.

### 목 데이터 접근 제한
`packages/api/src/mock/*`는 패키지 내부 전용입니다. 앱과 `packages/ui`에서 `@eum/api/mock`을 import하면 ESLint(`no-restricted-imports`) 오류가 납니다. 반드시 `getShopApi()`가 돌려주는 `ShopApi`로 조회합니다.

### 1:1 문의 mock 저장
Web 고객센터의 1:1 문의는 로그인한 회원만 접수할 수 있습니다. 가격 미표시 상품에서 문의 화면으로 이동하면 상품·선택 옵션·수량을 조회해 문의 내용에 미리 반영하며, Admin의 고객지원 > 1:1 문의에서 확인하고 답변할 수 있습니다.

- Preview처럼 Web과 Admin을 같은 origin으로 제공하는 경우 문의·답변·내부 메모는 브라우저 `localStorage` mock 저장소를 공유합니다. Web `localhost:3000`과 Admin `localhost:5173`을 따로 실행하면 origin이 달라 서로 공유되지 않습니다.
- 이 데이터는 자동 만료되지 않습니다. 브라우저의 해당 사이트 데이터를 삭제하면 함께 지워집니다. 저장소는 페이지 스크립트에서 읽을 수 있으므로 실제 개인정보·민감정보 대신 테스트 데이터만 입력하세요.
- 실제 API의 문의 제출은 아직 `NOT_IMPLEMENTED` 스텁입니다. 이 mock 저장 기능을 운영 고객 문의의 영속 저장으로 사용하지 마세요.

### 배송·서비스 혜택 Preview mock 저장
Admin의 배송·서비스 혜택 항목은 제목·설명·순서·노출 여부를 포함해 브라우저 `localStorage`에 저장합니다. Preview에서 Web과 Admin을 같은 origin으로 열면 Web 홈에서도 저장된 항목을 읽으며, Web을 새로고침하면 저장 상태를 다시 불러옵니다.

- 로컬 Web `localhost:3000`과 Admin `localhost:5173`은 서로 다른 origin이라 혜택 저장소를 공유하지 않습니다.
- 저장소는 Preview 목 데이터 전용이며 만료되지 않습니다. 브라우저의 해당 사이트 데이터를 삭제하면 혜택 편집 내용도 초기화됩니다.
- mock mode의 히어로·프로모션·추천 상품은 기존 메모리 mock 동작을 유지합니다. real mode의 히어로·프로모션·서비스 혜택·추천 상품 ID는 Admin 홈 API에 저장합니다. 추천 상품 선택 UI는 real mode에서 상품 목록 API 미연결 상태로 비활성화되며, Admin real 인증 연결 후에도 실제 보호 API E2E는 배포 서버에서 별도 검증해야 합니다.

### 인증
`@eum/api/auth`는 회원·관리자 인증 타입과 real 인증 adapter를 정의합니다. Web의 공용 로그인 API(`POST /api/v1/auth/login`)는 서버 응답 역할에 따라 구매자 인증과 Admin MFA 흐름을 분기합니다. Web 구매자 인증은 쇼핑 API 모드와 관계없이 항상 `createRealMemberAuth`와 `createRealUnifiedAuth`를 사용하며, `NEXT_PUBLIC_AUTH_API_BASE_URL`을 인증 origin으로 사용합니다. 구매자 인증은 `@eum/api/mock-auth`로 fallback하지 않습니다. Admin MFA는 설정(`POST /api/v1/admin/auth/mfa/setup`) 또는 검증(`POST /api/v1/admin/auth/mfa/verify`)을 거쳐 Admin 전용 세션으로 이어지며 구매자 세션과 분리됩니다. Vercel Production에서는 `NEXT_PUBLIC_AUTH_MODE=real`과 HTTPS origin인 전용 인증 API 주소가 필수이고, 전역 API 모드·주소를 fallback으로 사용하지 않습니다. Local과 Preview는 인증 전용 값이 비어 있을 때 전역 API 설정을 fallback으로 사용할 수 있습니다.

- 구매자 이메일 로그인은 서버 응답의 Access token을 인증 클라이언트 인스턴스 메모리에 수용하고 `GET /api/v1/me`로 회원 정보를 확인합니다. refresh와 로그아웃은 회원 인증 API 및 HttpOnly refresh cookie를 사용합니다.
- 회원가입은 서버에 이메일 인증번호를 요청하고 입력한 코드를 확인한 뒤, 서버가 발급한 인증 token을 `POST /api/v1/auth/signup`에 보냅니다. 가입 성공 뒤에는 회원 세션을 확인합니다. 이메일 중복 여부는 가입 요청의 서버 응답으로 안내하며 화면에서 가짜 중복 조회나 인증번호를 만들지 않습니다.
- Google·Kakao OAuth는 provider authorization code, redirect URI, PKCE verifier를 서버 API에 전달합니다. 브라우저 transaction은 state·verifier를 묶고 state를 한 번만 소비합니다. Provider 활성화 플래그와 `NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY`가 모두 준비되어야 사용할 수 있습니다. Provider 콘솔·서버 redirect allowlist·PKCE·cookie/CORS 운영 준비는 [`docs/OAUTH_OPERATIONS_CHECKLIST.md`](docs/OAUTH_OPERATIONS_CHECKLIST.md)를 따릅니다.
- `로그인 상태 유지` 선호도는 토큰이 아닌 `remember`/`session` 문자열로 브라우저 저장소에 기록되어 refresh 요청 여부를 정하며 API body에는 전송하지 않습니다. 체크를 해제해도 서버 HttpOnly refresh cookie가 바로 지워지지 않을 수 있습니다. `sessionStorage`는 브라우저 세션 복원 기능에 따라 복원될 수 있으므로 현재 세션에서만 refresh된다는 보장은 없습니다. 서버 refresh cookie의 만료 기간과 이 선호도의 관계는 공개 API 계약에 정의되어 있지 않습니다.
- 브라우저가 Web Locks를 지원하면 로그인·refresh·로그아웃의 cookie 변경 요청을 탭 사이에서 직렬화합니다. 미지원 환경의 fallback은 같은 인증 클라이언트 인스턴스 안에서만 직렬화하므로, 별도 탭 사이의 동시 refresh 경합은 남습니다.
- Web 구매자 인증의 `GET /api/v1/me` 응답에는 `joinedAt`과 `pointBalance`가 없으므로 값을 합성하지 않습니다. 회원가입일과 포인트 표시·사용은 현재 Web 실회원 인증에서 제공하지 않습니다. 쇼핑 API를 `mock` 모드로 두어도 회원 인증은 실 API를 사용합니다.
- Admin MFA 완료 뒤 cookie 발급·속성(`Secure`·`SameSite`·`Domain`), Admin refresh cookie 및 별도 Access token 동작, CORS 허용 출처와 Origin/CSRF 방어는 서버·배포 환경에서 확인해야 합니다. 공용 API 설정 검증(`packages/api/src/config.ts`)은 URL scheme을 제한하지 않지만 Web production build는 HTTPS auth origin을 요구합니다. CORS만으로 CSRF가 방지되지는 않습니다. 실제 브라우저 연동 성공 여부는 배포 환경에서 검증해야 합니다.
- 로그인 UI는 `LOGIN_LOCKED`, `ACCOUNT_SUSPENDED` 등 서버 코드를 별도 안내로 연결합니다. 해당 코드가 자격 증명 검증 전 반환되는지 서버 계약에서 확인해야 계정 상태 노출 여부를 판단할 수 있습니다.
- 관리자 인증은 회원 인증과 분리되어 있습니다. 공용 Web 로그인 응답 역할로 Admin 흐름에 진입하고, 별도의 MFA·refresh cookie·Access token을 사용합니다. 서버 배포에서 MFA 활성화 정책 및 cookie/CORS/Origin 속성이 계약대로 적용되는지는 확인 필요입니다.

- `@eum/api/mock-auth`는 개발·검증용 스텁으로 남아 있으며 Admin 등 mock 인증 사용처에서만 사용합니다. 비밀번호를 검증·저장하지 않고 토큰도 만들지 않으며, 어떤 목 계정으로 로그인했는지(userId)만 저장합니다. Web 구매자 로그인·회원가입은 이를 사용하지 않습니다. 운영 빌드에서 허용 플래그 없이 mock adapter를 만들면 `ApiConfigError`로 거부됩니다.
- 목 모드의 관리자 계정 분기는 개발 검증 전용입니다. 실제 역할 판정과 세션 인가는 서버가 담당하며, 화면 가드는 권한 경계가 아닙니다.
- **화면의 로그인 확인·라우트 가드는 UX를 위한 것이며, 실제 인가는 서버가 한다는 전제입니다.** 실제 연동은 HttpOnly 쿠키 세션을 전제로 하며, 토큰을 `localStorage`처럼 스크립트가 읽는 저장소에 두지 않습니다.
- 로그인 후 `?redirect=` 값은 `sanitizeRedirectPath()`로 같은 사이트 안의 경로만 허용합니다.

## 디자인 토큰
토큰은 `packages/ui/src/tokens.css`의 Tailwind v4 `@theme`에 정의되어 있고, 두 앱의 전역 CSS가 이를 import합니다.

```css
@import 'tailwindcss';
@import '@eum/ui/tokens.css';
```

**Tailwind 기본 팔레트·텍스트 크기·반경·그림자는 꺼져 있고(`initial`) 프로젝트 토큰만 쓸 수 있습니다.**

| 종류 | 사용법 |
|---|---|
| 간격 | `--spacing: 1px`이라 **숫자 유틸리티가 곧 px**입니다. `p-16` = 16px, `gap-24` = 24px. 허용 값은 `2·4·6·8·12·16·20·24·32·40·48·64·80·120`이며, 목록 밖 값은 가장 가까운 토큰으로 맞춥니다. 예외는 아래 참고 |
| 색 | `bg-bg`, `bg-surface`, `text-text-1`, `text-text-2`, `border-line`, `bg-danger`, `bg-success-tint` 등 26개 (`--color-*`) |
| 반경 | `rounded-4`(체크박스·상태 배지), `rounded-6`(카드 이미지), `rounded-8`(버튼·입력·스테퍼·상품카드), `rounded-12`(섹션 박스·패널·배너·토스트), `rounded-capsule`(검색바·히어로 CTA·칩) |
| 텍스트 | `text-display`, `text-h1`~`text-h3`, `text-title`, `text-body-l`/`-m`/`-s`, `text-label-*`, `text-caption`, `text-price-l`/`-m`, `text-web-*` 등. 크기·행간·자간·굵기가 함께 적용됩니다. |
| 그림자 | `shadow-1`, `shadow-2`, `shadow-3` |
| 컨테이너 | `max-w-web`(1296px), `max-w-admin-content`(1136px) |
| 포커스 | `focus-ring`, `focus-ring-danger` (`:focus-visible`에만 2px 외곽선) |
| 브레이크포인트 | `mweb`(390, `24.375rem`) 추가. Tailwind 기본 `sm`~`2xl`은 그대로 |

- **간격 예외**: 공통 컴포넌트 자체가 쓰는 값이라 그대로 둔 컴포넌트 고유 값이 있습니다.
  - `14` — TextField·SelectField 안쪽 좌우 여백, 선택 아이콘 위치(`right-14`), Chip·NoticeInline 좌우 여백
  - `10` — RemovableChip 오른쪽 여백, Toast 아이콘 간격, NoticeInline(전체 폭) 위아래 여백
  - 너비·높이·크기(`w`/`h`/`size`)는 컴포넌트 치수라 간격 규칙 대상이 아닙니다(예: 버튼 `h-56`).
- **브레이크포인트**: 모바일 우선입니다. 기본 스타일이 모바일웹(390) 디자인이고, 데스크톱(1440) 디자인은 `lg`(1024) 이상에 적용합니다. 390보다 좁은 기기만 따로 다룰 때 `max-mweb:`을 씁니다.

- 폰트는 Pretendard(Variable)입니다.
- 클래스 조합은 `@eum/ui/lib/cx`의 `cx()`를 쓰며, Prettier가 `cx()` 안의 Tailwind 클래스도 정렬합니다.
- 공통 컴포넌트는 `@eum/ui/components/<이름>`으로 import합니다. 예: `import { Button } from '@eum/ui/components/Button'` (컴포넌트별 export 이름은 각 파일에서 확인하세요.)

## 비즈니스 규칙
화면이 공유하는 규칙은 `packages/api`에 순수 함수로 두고 단위 테스트로 검증합니다.

- **금액 표시 토글** (`price.ts`): 상품마다 관리자가 금액 표시/미표시(`priceVisible`)를 정하며, 가격 값과는 독립입니다.
  - 표시: 가격을 `₩12,000` 형식으로 보여 주고 구매할 수 있습니다. `₩0`도 그대로 표시합니다.
  - 미표시: 가격 자리에 **"구매 불가"** 를 표시하고 주문할 수 없습니다. 상품 상세와 장바구니에서 고객센터 상품 문의로 연결할 수 있습니다.
  - `canBuyNow()`는 금액 표시이면서 재고가 있을 때만 `true`, `canAddToCart()`는 품절만 막습니다.
  - Admin에서 홈 배송·서비스 혜택의 제목·설명, 항목 추가·삭제, 순서와 노출 여부를 편집할 수 있습니다. 기존 항목에 노출 필드가 없으면 표시 상태로 취급합니다.
  - 상품 가격·카테고리 순서·배송·서비스 혜택을 제외한 일반 운영 콘텐츠의 mock 변경은 메모리 인스턴스에서 동작합니다. Admin 회사 정보·법률 문서·배송 정책은 real mode에서 지원되는 서버 필드를 저장하며, 서버 계약에 없는 배송 할인율 설정은 real mode에서 편집할 수 없습니다. 배송·서비스 혜택 mock 저장은 위 Preview mock 저장 안내를 따르고, 1:1 문의는 위 [문의 저장 안내](#11-문의-mock-저장)를 따릅니다. 실제 금액이 API 응답에서 `null`이면 임의의 가격을 만들지 않고 `실제 금액 미제공`으로 표시합니다.
- **장바구니** (`cart.ts`): 금액 미표시 상품과 품절 상품은 **'주문할 수 없는 상품'** 그룹으로 분리되고 합계에서 빠집니다. 수량은 1~999로 제한합니다(상한은 임시 값).
- **회원**: Web 회원가입은 개인회원만 지원합니다. 회원·주문 기능은 로그인이 필요하며, 실제 역할 판정과 권한 검사는 서버가 담당합니다.
- **구매자 로그인**: Web 이메일 로그인은 구매자 인증 API를 사용하고 쇼핑몰 내부 경로로 이동합니다. 관리자 로그인은 별도이며, Web 구매자 인증 결과로 `/admin`에 진입하지 않습니다. Web 회원가입은 개인회원으로 고정되어 있습니다.
- **회사 정보와 세금계산서**: Web의 공개 회사·사업자 정보와 세금계산서 발행 안내는 유지됩니다. 이는 사업자 회원가입을 제공한다는 뜻은 아닙니다.
- **상품 분류**: 베스트와 오늘의 상품은 상품 등록에서 각각 선택합니다. 브랜드몰은 상품에 선택된 브랜드를 기준으로 자동 구성됩니다.
- **맞춤 제작·납품 서비스**: Web과 API 기본 mock에서 전용 서비스 진입과 `custom-order` 카테고리를 제거했습니다. 홈 API mock의 `CUSTOM SOLUTION` 홍보는 일반 안전 솔루션 소개이며, 맞춤 제작·납품 서비스 안내가 아닙니다. 해당 배너는 일반 상품 카테고리로 연결됩니다.
- **발주처**: Admin에서 회사·담당자·주문 수신 방식(이메일/팩스)을 관리하고 상품마다 발주처를 연결합니다. 목 API에서 상품에 연결된 발주처 삭제를 차단합니다. 실제 주문 알림은 서버가 확정된 주문과 상품 연결을 조회해 관리자 이메일과 발주처 채널로 발송해야 합니다. 브라우저에서 고객정보를 직접 이메일·팩스로 보내지 않습니다.
- **단일 도메인**: Admin SPA를 `apps/web/public/admin`으로 복사해 Web과 함께 빌드하며, `/admin`과 하위 경로로 제공합니다. Preview에서 Web/Admin mock 문의가 같은 브라우저 저장소를 공유하는 기준도 같은 origin입니다.
- **문구**: 구매자에게 보이는 문구는 합니다체로 씁니다.

## 배포(Vercel Preview 목 데모)
Vercel Preview에서 Web과 Admin을 한 도메인으로 검증합니다. Preview는 화면 검증용 mock 데이터를 사용합니다. 현재 테스트 단계에 한해 Production에서도 앱별 opt-in을 명시한 mock 빌드를 허용합니다.

| 항목 | 값 |
|---|---|
| Root Directory | `apps/web` (Framework: Next.js, 저장소 루트의 `package-lock.json`으로 workspaces 설치) |
| Production Branch | `dev` |
| Node.js | 24.x |
| Build Command | `cd ../.. && npm run build` |
| Preview API 모드 | 기본값 `mock` (Preview SSO 보호가 적용된 테스트 환경) |
| Production API 환경변수 | 실 API: 앱별 `*_API_MODE=real`, HTTPS `*_API_BASE_URL`; 테스트용 mock: 앱별 `*_API_MODE=mock`, `*_ALLOW_MOCK_IN_PRODUCTION=true` |

- Preview에서는 Web과 Admin이 mock 데이터를 사용합니다. 실제 고객 데이터를 Preview에 넣지 마세요. 1:1 문의와 배송·서비스 혜택 mock은 same-origin 브라우저 `localStorage`에 저장되므로 테스트 데이터만 사용하고, 정리할 때는 브라우저의 해당 사이트 데이터를 삭제하세요.
- Production에서 실 API를 쓰면 실제 HTTPS 주소가 필요합니다. 현재 테스트 단계에서만 앱별 `*_API_MODE=mock`과 `*_ALLOW_MOCK_IN_PRODUCTION=true`를 함께 설정해 mock 쇼핑 데이터 배포를 허용합니다. Web 구매자 인증은 이 모드에서도 실 API를 사용하므로 인증 API origin 설정이 필요하며, 주소가 없으면 인증은 설정 오류로 종료됩니다. 문의를 제외한 mock 데이터는 테스트용 초기 데이터이며 실제 서버 영속 저장이 없습니다. 문의 mock은 브라우저에 자동 만료 없이 저장되고 실제 API 제출은 미구현입니다. 실제 사용자 운영에는 사용하지 마세요. opt-in이 없으면 빌드가 실패합니다.
- Production opt-in은 Vercel 환경변수에서 제거할 때까지 유지되므로, 실제 서비스 전에 mock 변수를 제거하고 실 API 설정으로 전환해야 합니다.
- 로컬에서 API 모드를 지정하지 않으면 검증용 mock 빌드를 사용합니다. Vercel Production에는 이 기본값을 적용하지 않습니다.
- 상품 저장과 장바구니·주문·결제 등 아직 연결되지 않은 API는 `NOT_IMPLEMENTED` 상태입니다. Admin 로그인/MFA·별도 세션, 대시보드·홈 편성·고객지원·회사 정보·법률 문서·배송 정책과 Web 역할 로그인·회원 인증·이메일 회원가입·OAuth 및 구매자 홈·팝업·상품 조회(목록·검색·상세 등)는 real API에 연결되어 있습니다. 실서버 smoke test는 수행하지 않았으며 cookie 속성·CORS/Origin·CSRF 및 MFA 운영 설정은 배포 환경에서 확인이 필요합니다. 주문 완료 이메일/팩스 전송 및 발주처 직배송 처리는 서버 구현이 필요합니다.
- Admin mock 인증은 비밀번호를 검증하지 않고 실제 세션을 발급하지 않습니다. 목 관리자 분기는 화면 시연 기능일 뿐 권한 경계가 아닙니다. Web 구매자 로그인·회원가입은 mock 인증을 사용하지 않습니다.
- Vercel Preview의 SSO 보호는 Preview 접근만 보호하며 앱 인증·인가를 대체하지 않습니다. 실제 운영 권한 검사는 서버가 담당해야 합니다.

## 테스트와 CI
### 단위 테스트 (Vitest)
`vitest.config.ts`가 워크스페이스별 project를 나눠 실행합니다.

| project | 환경 | 대상 |
|---|---|---|
| `api` | node | `packages/api/src/**/*.test.ts` |
| `scripts` | node | `scripts/**/*.test.ts` |
| `ui` | jsdom | `packages/ui/src/**/*.test.{ts,tsx}` |
| `web` | jsdom | `apps/web/src/**/*.test.{ts,tsx}` |
| `admin` | jsdom | `apps/admin/src/**/*.test.{ts,tsx}` |

jsdom 프로젝트는 `test/setup-dom.ts`에서 jest-dom 매처를 등록하고 테스트마다 렌더 결과와 `localStorage`를 정리합니다. 특정 project만 돌리려면 `npx vitest run --project api`처럼 실행합니다.

### E2E (Playwright)
- 브라우저를 먼저 설치합니다: `npx playwright install chromium`
- `npm run test:e2e`는 `dev:web`(3000)과 `dev:admin`(5173)을 자동으로 띄우고(로컬에서는 이미 떠 있는 서버를 재사용) 아래 project를 실행합니다.

| project | 대상 스펙 | 뷰포트 |
|---|---|---|
| `web-desktop` | `e2e/web.*.spec.ts` | 1440×900 |
| `web-mobile` | `e2e/web.*.spec.ts` | 390×844 (모바일·터치) |
| `admin-desktop` | `e2e/admin.*.spec.ts` | 1440×900 |

### 린트 규칙 요약 (`eslint.config.mjs`)
- `apps/web`: `eslint-config-next`(core-web-vitals, typescript) + jsx-a11y recommended
- `apps/admin`, `packages/*`: typescript-eslint recommended + react-hooks + jsx-a11y recommended
- 공통: `no-explicit-any`, `consistent-type-imports`, 미사용 변수 오류(`_` 접두사는 예외), 목 데이터 직접 import 금지

단위 테스트는 `packages/api`의 비즈니스 규칙·설정·목 API·목 인증·redirect, `packages/ui` 공통 컴포넌트·페이지네이션, Web 장바구니 상태·저장소를 다룹니다. Admin(`apps/admin`) 테스트는 관리자 날짜 입력 유틸리티, 대시보드·주문 목록의 부분 주문 조회 재시도, 상품 금액 표시 미리보기 흐름을 다룹니다.

### CI (`.github/workflows/ci.yml`)
`dev`, `main` 브랜치에 대한 push와 pull request에서 실행됩니다. `.nvmrc`의 Node 버전으로 아래를 순서대로 검사합니다.

1. `npm ci`
2. `npm audit --omit=dev --audit-level=high` (운영 의존성에 high 이상 취약점이 있으면 실패)
3. `npm run typecheck`
4. `npm run lint`
5. `npm run format:check`
6. `npm run test`
7. `npm run build` (잡 env로 `*_API_MODE=mock`을 지정한 **목 모드 검증 빌드**, 배포 빌드 아님)

- 공식 액션(`checkout`, `setup-node`, `cache`)은 태그 대신 커밋 SHA로 고정합니다. 권한은 `contents: read`이고, checkout은 자격 증명을 남기지 않습니다.
- Next.js 빌드 캐시(`apps/web/.next/cache`)를 재사용합니다.
- E2E는 CI 기본 잡에서 실행하지 않습니다. 같은 브랜치·PR에 새 실행이 오면 이전 실행은 취소됩니다.

### 의존성 업데이트 (`.github/dependabot.yml`)
npm과 GitHub Actions를 주간으로 확인해 업데이트 PR을 엽니다. 새 버전이 나온 뒤 일정 기간(cooldown)을 기다리며, npm minor·patch 업데이트는 한 PR로 묶습니다.

## 브랜치 전략
- 원격 저장소의 기본 브랜치는 `dev`이고, `main`과 함께 CI 대상입니다. (예전에 클론한 로컬은 `git remote set-head origin -a`로 `origin/HEAD`를 갱신할 수 있습니다.)
- 이슈를 먼저 만들고, `feature/#<이슈번호>-<요약>` 브랜치에서 작업한 뒤 `dev`로 PR을 엽니다. 예: `feature/#1-monorepo-setup`
- 한 단계(아래 진행 단계)마다 이슈 하나, PR 하나를 냅니다.
- PR 전에 `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`를 통과시킵니다.

## 진행 단계
화면을 6단계로 나눠 구현하고 단계마다 검증합니다.

| 단계 | 범위 | 주요 화면 |
|---|---|---|
| 1단계 | 모노레포 기반 구축 | 워크스페이스, 디자인 토큰, 공통 컴포넌트, 목 API, 테스트·CI, Web/Admin 골격 |
| 2단계 | Web 공통 레이아웃 + 탐색 | GNB·Footer, 메인(데스크톱·모바일), 카테고리 상품목록, 상품 상세(금액 미표시 포함), 검색 결과, 전체메뉴 |
| 3단계 | 구매·인증 | 장바구니(금액 미표시 혼합 포함), 주문(배송지·결제·완료), 로그인, 회원가입 |
| 4단계 | 마이페이지 | 주문/배송 조회, 취소/반품/교환, 찜, 최근 본 상품, 쿠폰, 적립금, 내 정보, 배송지, 1:1 문의 내역 |
| 5단계 | 회사소개·고객지원 | 회사소개, 공지사항, FAQ, 1:1 문의 |
| 6단계 | 관리자(Admin) | 로그인, 대시보드, 상품 목록·등록·수정, 카테고리, 고객지원 문의, 홈 배송·서비스 혜택, 주문, 회원 관리 |

Admin 라우트(`apps/admin/src/routes.tsx`)는 로그인, 대시보드, 상품·카테고리, 고객지원의 1:1 문의·FAQ·공지·상품 문의, 회사·정책 정보, 주문, 회원 관리 화면을 연결합니다. Admin의 1:1 문의 화면에서 공개 답변과 내부 메모를 저장할 수 있습니다. `PlaceholderPage` 파일은 남아 있지만 현재 라우트에서 사용하지 않습니다. 상품 등록·수정과 Admin 금액 표시 변경은 데모 미리보기이며 서버에 저장되지 않습니다. 단계별 병합·완료 여부는 GitHub 이슈와 PR에서 확인합니다.

## 보안 제보
보안 취약점은 공개 이슈로 올리지 말고 GitHub의 비공개 취약점 제보(저장소 **Security** 탭 → **Report a vulnerability**)를 이용해 주십시오. 제보 절차와 지원 범위는 [SECURITY.md](SECURITY.md)를 참고하세요.

## 라이선스
라이선스 미정 (확인 필요)
