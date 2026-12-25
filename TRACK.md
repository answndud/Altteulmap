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

### Phase 1. 감사에서 재현된 심각 버그 수정

각 slice는 실패하는 테스트를 먼저 추가하고, 서로 겹치지 않는 파일만 고친다.

1. **Worker 안정성과 라우팅** (branch `claude/fix-critical-worker`)
   - Files: `src/worker/db.ts`, `src/worker/places/places-read-repository.ts`, `src/features/submission/schema.ts`, `src/client/routes/admin/AdminPlacesRoute.tsx`, `wrangler.jsonc`, `tests/unit`, `tests/integration`
   - Changes: DB 연결 장애를 오류 원인의 code로만 판정하고 저장할 수 없는 문자는 400으로 거절한다. 좌표 없는 승인을 서버와 화면에서 막는다. 브라우저 주소 이동도 Worker 라우트에 닿게 한다.
   - Verify: `npm run verify`, `INTEGRATION`, `npm run cf:build:vite && npm run deploy:check:vite`
   - Done: 잘못된 입력 뒤에도 정상 요청이 200이고, 빈 좌표 승인은 400이며, 주소창으로 연 `/api/docs`가 API 문서를 보여 준다.
2. **로컬 DB 명령의 대상 보호** (branch `claude/fix-critical-db-target`)
   - Files: `scripts/migrate-production.mjs`, `scripts/prepare-test-database.mjs`, `package.json`, `tests/unit`
   - Changes: 로컬·테스트 준비 명령은 env 파일의 운영 URL을 읽지 않고, 로컬이 아닌 대상을 거부한다.
   - Verify: `npm run verify`, `INTEGRATION`
   - Done: env 파일에 운영 URL이 있어도 로컬 명령은 지정한 로컬 DB만 바꾼다.
3. **지도 상세 시트와 미리보기** (branch `claude/fix-critical-map-ui`)
   - Files: `src/client/features/map/*`, `src/features/map/naver-map-panel.tsx`, `src/features/map/naver-map-preview*.tsx`, `tests/e2e/map.spec.ts`
   - Changes: 장소를 바꾸면 시트 상태를 새로 만들고, 선택으로 생긴 지도 이동에서는 선택을 유지하며, 미리보기 마커를 px 크기로 그린다.
   - Verify: `npm run verify`, `npm run test:e2e:full`
   - Done: 다른 장소의 상태가 보이지 않고, 시트가 저절로 닫히지 않으며, 마커 크기가 호스트와 무관하게 같다.

## Backlog
- 가격 제보(구문 4개)와 로그인이 staging에서도 1.3~1.5초라, 남은 구문 왕복과 Turnstile 검증 호출이 각각 얼마인지 구성 요소별로 재서 줄일 수 있는 것(`price_items` 조회와 insert 합치기 등)을 줄이기. 재측정은 `npm run deploy:staging` 후 `npm run measure:staging`(`deploy/vps/README.md` §6)
- 사용자 작업이 필요한 운영 증적: 오프사이트 백업 개인키(`backups/offsite/age-identity.txt`)를 비밀번호 관리자 등 맥 밖에 보관(분실 시 KV 사본 복호화 불가), R2 활성화 후 오프사이트 대상을 KV에서 R2로 전환, 실제 Kakao/Naver 로그인 callback 확인, Cloudflare 알림 수신 확인
