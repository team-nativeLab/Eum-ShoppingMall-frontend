# 카카오·Google 소셜 로그인 운영 체크리스트

확인일: 2026-12-04
상태: staging 준비 문서. 실제 allowlist, 콘솔 앱, client ID, staging origin, 운영 승인자는 아직 확인되지 않았습니다.

## 현재 기본값

- `NEXT_PUBLIC_KAKAO_OAUTH_ENABLED=false`
- `NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED=false`
- `NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY=false`
- 실제 API 모드와 API origin을 환경마다 분리합니다. 실제 키나 client secret은 저장소에 기록하지 않습니다.
- Kakao REST API key와 Google Web client ID만 브라우저 공개 설정으로 사용합니다. Provider client secret은 서버 secret store에서만 관리합니다.
- OAuth 신규 가입은 이용약관·개인정보 동의를 필수로 받고, 마케팅 동의는 선택이며 기본 미선택입니다.
- `/terms`와 `/privacy`는 현재 샘플 문구입니다. 실제 문구로 교체하고 검토하기 전에는 운영 provider를 활성화하지 않습니다. 별도 가입 차단은 현재 제품 결정에 포함되어 있지 않습니다.
- 사용자는 staging 우선 활성화를 선택했습니다. 승인된 약관·개인정보 문구를 받기 전까지 staging과 운영 모두 provider 비활성 상태를 유지합니다(사용자 확인, 2026-12-04).
- 기존 회원의 소셜 계정 연결은 현재 로그인 세션으로 허용하며 별도 비밀번호·최근 로그인 재인증은 요구하지 않습니다(사용자 확인, 2026-12-04).
- Backend PR #261은 병합되어 `POST /api/v1/me/social-accounts/{provider}`가 backend `develop` 및 live Swagger에 있습니다. Web은 기존 회원 Bearer access token과 `{ code, redirectUri, codeVerifier }`를 보냅니다. 서버 응답은 계정 목록이며, 구현은 403 관리자 거부와 409 `SOCIAL_ACCOUNT_IN_USE` / `SOCIAL_ALREADY_LINKED`도 정의합니다. live OpenAPI의 operation별 오류 응답 목록에는 403·409가 빠져 있으므로 실제 오류 처리는 서버 구현 계약을 따릅니다.

## 환경별 redirect 등록

`NEXT_PUBLIC_OAUTH_REDIRECT_URI`에는 **origin만** 설정합니다. Web은 provider별 경로를 붙여 callback 주소를 구성합니다.

| 환경     | Origin                                          | Kakao callback                                                      | Google callback                                                      | 상태                                                                  |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 로컬     | `http://localhost:3000`                         | `http://localhost:3000/auth/callback/kakao`                         | `http://localhost:3000/auth/callback/google`                         | Kakao 콘솔과 서버 allowlist 등록 확인 필요                            |
| 스테이징 | TBD                                             | `{staging-origin}/auth/callback/kakao`                              | `{staging-origin}/auth/callback/google`                              | 도메인·등록 상태 TBD                                                  |
| 운영     | `https://eum-shopping-mall-frontend.vercel.app` | `https://eum-shopping-mall-frontend.vercel.app/auth/callback/kakao` | `https://eum-shopping-mall-frontend.vercel.app/auth/callback/google` | 첨부 화면(2026-12-02)에서 확인한 후보. 서버/provider 등록 여부 미확인 |

운영 주소는 사용자가 첨부한 화면에서 확인한 후보이며, 서버 허용 목록이나 Kakao/Google 콘솔에 등록되었다는 뜻은 아닙니다. 실제 등록 상태를 운영 담당자가 확인해야 합니다.

각 callback URI는 프로토콜, 호스트, 포트, 경로까지 provider와 서버의 허용 목록에 정확히 일치해야 합니다. 로컬 HTTP는 `localhost`/loopback으로만 제한하고, 스테이징과 운영은 HTTPS를 사용합니다. Google의 로컬 URI 예외와 Kakao redirect 등록 규칙은 각 provider 공식 문서를 2026-12-02에 확인했습니다: [Google Web Server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Kakao 앱 redirect URI 설정](https://developers.kakao.com/docs/ko/app-setting/app).

## 콘솔 설정

### Kakao Developers

- 사용할 Kakao 앱과 REST API 키 발급 주체: TBD
- Kakao Login 활성화 및 동의 항목에서 이메일 권한 설정
- 로컬, 스테이징, 운영 callback URI를 각 환경에 등록
- `NEXT_PUBLIC_KAKAO_REST_API_KEY`에는 공개 REST API key만 설정
- 앱 상태가 개발/테스트 제한인 경우 테스트 계정이 앱 멤버로 등록돼 있는지 확인

### Google Cloud Console

- 사용할 Google Cloud 프로젝트와 OAuth Web client 발급 주체: TBD
- OAuth 동의 화면, 게시 상태, 필요한 scope(`openid email profile`) 점검
- Authorized JavaScript origins에 각 Web origin 등록
- Authorized redirect URIs에 로컬·스테이징·운영 callback URI 등록
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID`에는 Web client ID만 설정

### 서버 및 배포 환경

- 서버 `SOCIAL_REDIRECT_URIS`가 위 환경별 callback 주소와 정확히 일치하는지 서버 운영자가 확인
- 서버의 OAuth provider 키·client secret은 서버 secret store에만 설정
- 실제 실행 환경에서 `NEXT_PUBLIC_API_MODE=real` 및 해당 환경의 `NEXT_PUBLIC_API_BASE_URL` 설정
- Web 전용 auth-only staging을 쓸 경우 `NEXT_PUBLIC_AUTH_MODE=real` 및 staging auth API origin을 설정하고, 모든 앱 API가 `NEXT_PUBLIC_API_MODE=real`임을 가정하지 않습니다. 2026-12-04 조회 당시 Vercel Production Web 설정은 API mode `mock`이었고, OAuth/auth API 변수는 없었습니다. staging 프로젝트·origin은 아직 확정되지 않았습니다.
- 필요 환경에서 provider별 `NEXT_PUBLIC_*_OAUTH_ENABLED=true`를 설정하되 readiness gate가 열리기 전까지 기본 false 유지
- CORS 허용 origin, credentials 허용 및 refresh cookie의 `HttpOnly`, `Secure`, `SameSite`, domain/path 속성을 staging에서 확인
- 테스트 데이터와 실데이터가 환경별로 분리되어 있는지 운영자가 확인

## `NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY=true` 전환 조건

아래 항목이 모두 확인되고 운영 승인자가 전환을 승인하기 전까지 값은 `false`로 둡니다.

- [ ] Callback origin과 provider·server allowlist가 환경별로 정확히 일치
- [ ] 서버가 code를 provider에 교환할 때 PKCE S256 `codeVerifier`를 검증
- [ ] 브라우저 transaction이 state와 verifier를 요청별로 묶고, 한 번만 소비하며, 만료 시 폐기
- [ ] 소셜 계정 연결을 시작한 회원 세션이 콜백 뒤에도 같은 회원인지 확인하고, 전환 시 연결 요청을 중단
- [ ] 계정 연결은 로그인·로그아웃 API를 호출하지 않고 연결 전후 `/me`의 회원과 access/refresh 세션을 유지
- [ ] 현재 로그인 세션만으로 연결하는 사용자 결정을 적용하고 별도 step-up을 가정하지 않음
- [ ] 연결 성공·동일 계정 재연결·다른 회원 소유 409·같은 provider 충돌 409·관리자 403을 staging에서 확인
- [ ] 팝업 응답에서 `event.origin`, `event.source`, provider, state를 검사
- [ ] callback code와 state가 브라우저 주소에서 제거되며 access/log/analytics에서 code, state, verifier, signup token이 기록되지 않는지 운영 로그 설정 확인
- [ ] refresh cookie의 HttpOnly·Secure·SameSite, CORS credentials와 origin allowlist를 staging에서 확인
- [ ] staging에서 기존 회원 로그인, 신규 가입, 취소, 팝업 차단, state 불일치, transaction 만료, signup token 만료를 직접 검증
- [ ] 관리자 계정 소셜 로그인이 서버에서 거부되고, 회원 인증으로 `/admin` 경로에 들어가지 않는지 확인
- [ ] 운영 `/terms` 및 `/privacy`가 샘플 문구가 아닌 승인된 문서로 교체
- [ ] 실제 운영 활성화 시점과 승인자 확인 (현재 TBD)

## 사용자 수행 테스트

코드·자동화 테스트만으로 실제 provider 인증은 확인할 수 없습니다. 승인된 테스트 계정으로 로컬 또는 staging에서 카카오와 Google 각각 아래 흐름을 직접 확인합니다.

1. 기존 회원 연결 및 `/me` 확인 후 원래 구매자 경로로 돌아오는지 확인
2. 신규 이메일의 `signupRequired` 응답, 약관 필수 동의, 마케팅 선택 동의, 가입 완료 후 회원 세션 확인
3. provider 취소, 팝업 차단·닫기, 잘못된 state, 5분 OAuth transaction 만료 및 서버 signup token 만료 확인
4. 서버 계정이 이미 연결된 이메일 충돌을 정책대로 거부/처리하는지 확인
5. 실제 계정·client secret·access token이 브라우저 로그, URL, 저장소, 저장소 파일에 남지 않는지 확인

## 미확정 운영 항목

- 서버 및 provider 콘솔에 등록된 실제 redirect URI 목록과 환경별 origin
- Kakao 앱 / Google Cloud 프로젝트의 소유자, client ID 설정 담당
- 서버 `SIGNUP_IDENTITY_VERIFICATION_REQUIRED` 정책과 가입 시 본인인증 필요 여부
- staging origin 및 staging API origin
- Kakao 앱 / Google Cloud 프로젝트 소유자, Web client ID·REST API key 설정 담당자
- server secret store의 provider client secrets 및 redirect allowlist 확인 담당자
- 마이페이지 소셜 계정 연결·조회·해제 UI 포함 (사용자 확인 완료, 2026-12-04)
- 승인된 `/terms`·`/privacy` 문구: 사용자가 제공 예정 (2026-12-04)
- CAPTCHA UI와 token 전달은 이번 범위에서 보류하고 `CAPTCHA_REQUIRED` 안내만 제공 (사용자 확인, 2026-12-04)
- OAuth staging 활성화 시점과 승인자
