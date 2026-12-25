# TRACK.md

## Goal

모바일 환경·모바일 브라우저·모바일 접근성은 품질 목표에서 제외한다. 데스크톱 웹과 서버 운영 품질을 중심으로 백엔드 신입 채용 리뷰에서 지적될 보안·설계·저장소 위생 결함을 제거한다.

Observable finish state:
- 운영 데모가 실제 데이터로 동작하고, 정기 smoke가 실패하면 알 수 있다.
- 관리자 대시보드와 화면에 가짜 지표·빈 화면이 없고, UI가 `.impeccable.md` 기준과 일치한다.
- 운영 인증 경로에 하드코딩 계정·mock 분기가 없고, 세션은 DB에서 폐기 가능하다.
- 익명 rate limit은 쿠키 없이 우회되지 않는다.
- route → service → repository 계층과 도메인 에러 타입이 있고, 도메인 규칙은 DB 없이 unit test된다.
- `npm run verify`, `npm run test:integration`, `npm run test:e2e:full`, `npm audit --omit=dev --audit-level=high`가 통과한다.

공통 integration 실행 명령(이하 `INTEGRATION`): `npm run test:integration:local`

## Active

### Phase 1. 감사 2차 버그 수정

각 slice는 실패하는 테스트를 먼저 추가하고, 서로 겹치지 않는 파일만 고친다.

1. **서버 응답, 로그인, 관리자 화면** (branch `claude/fix-round2-server`)
   - Files: `src/worker/auth/*`, `src/worker/index.ts`, `src/worker/routes/static.ts`, `src/worker/admin/*`, `src/worker/places/places-write-submissions-repository.ts`, `src/client/main.tsx`, `src/client/App.tsx`, `src/client/routes/LoginRoute.tsx`, `src/client/routes/SignupRoute.tsx`, `src/client/routes/admin/*`, `src/client/components/PublicWriteTurnstile.tsx`, `src/client/lib/*`
   - Changes: DB 장애를 로그아웃과 구분하고, 없는 API는 404로 답하며, sitemap을 DB에서 만들고, 네트워크 오류가 빈 화면이 되지 않게 하고, 관리자 신고 목록을 페이지로 나눈다. 방문 기록 전송과 안내.
   - Verify: `npm run verify`, `INTEGRATION`, `npm run test:e2e:full`
   - Done: 각 항목의 회귀 테스트가 통과한다.
2. **지도 화면** (branch `claude/fix-round2-map`)
   - Files: `src/client/features/map/*`, `src/features/map/*`, `src/client/components/ViteBookmarkToggleButton.tsx`, `src/client/styles.css`, `src/worker/places/places-read-map-repository.ts`, `tests/e2e/map*.spec.ts`, `tests/integration/map-clusters.test.ts`
   - Changes: 조회 범위가 보고 있는 지도와 일치하고, 요청 중에도 화면을 옮길 수 있으며, 내 반응과 저장 상태가 서버 값과 같고, 검색 결과 수에 상한을 둔다.
   - Verify: `npm run verify`, `INTEGRATION`, `npm run test:e2e:full`
   - Done: 비로컬 호스트의 지도 경로를 포함한 E2E가 통과한다.
3. **CI, 스크립트, 데이터, 운영 문서** (branch `claude/fix-round2-ops`)
   - Files: `.github/workflows/*`, `scripts/*`, `package.json`, `playwright.config.ts`, `tests/e2e/performance.spec.ts`, `src/db/seed.ts`, `src/features/places/note.ts`, `deploy/vps/README.md`, `README.md`
   - Changes: 실패를 통과시키던 게이트가 실제로 실패하고, 로컬 실행이 지정한 DB를 쓰며, 운영 복구 절차가 현재 구성과 맞는다.
   - Verify: `npm run verify`, `npm run verify:quality`, `INTEGRATION`
   - Done: 각 게이트가 일부러 만든 실패를 잡는다.

## Backlog
- 가격 제보 승인 1건이 운영 왕복 지연에서 약 5초 걸리므로 승인 트랜잭션의 구문을 줄이기. `admin-price-review-repository.ts`의 조회와 갱신을 합치고, 왕복을 더한 로컬 프록시로 전후를 잰다
- 배포 뒤 VPS에 `deploy/vps/backup.sh`와 `deploy/vps/grant-app-role.sh`를 다시 복사하고, 체크섬 없는 덤프와 각 app role의 DB별 권한 범위를 확인하기
- 다음 배포 뒤 브라우저 주소창으로 `/api/docs`, `/robots.txt`, OAuth 시작 주소를 열고, 실제 NAVER 지도에서 장소 선택 뒤 상세 시트가 유지되는지 확인하기
- 가격 제보(구문 4개)와 로그인이 staging에서도 1.3~1.5초라, 남은 구문 왕복과 Turnstile 검증 호출이 각각 얼마인지 구성 요소별로 재서 줄일 수 있는 것(`price_items` 조회와 insert 합치기 등)을 줄이기. 재측정은 `npm run deploy:staging` 후 `npm run measure:staging`(`deploy/vps/README.md` §6)
- 사용자 작업이 필요한 운영 증적: 오프사이트 백업 개인키(`backups/offsite/age-identity.txt`)를 비밀번호 관리자 등 맥 밖에 보관(분실 시 KV 사본 복호화 불가), R2 활성화 후 오프사이트 대상을 KV에서 R2로 전환, 실제 Kakao/Naver 로그인 callback 확인, Cloudflare 알림 수신 확인
