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

### Phase 1. 감사 1차 나머지 버그 수정

각 slice는 실패하는 테스트를 먼저 추가하고, 서로 겹치지 않는 파일만 고친다.

1. **인증과 요청 제한** (branch `claude/fix-round1-auth`)
   - Files: `src/worker/auth/*`, `src/worker/abuse/*`, `src/worker/routes/auth-*.ts`, `src/worker/routes/telemetry.ts`, `src/worker/http/errors.ts`, `src/worker/http/urls.ts`, `src/lib/auth-navigation.ts`, `scripts/set-credentials-password.ts`
   - Changes: 로그인 뒤 이동은 같은 출처만 허용하고, 비밀번호 계정에 소셜 계정을 자동 연결하지 않으며, 인증·방문 기록에 IP 상한을 두고, 오류 로그에서 요청 값을 뺀다. 비밀번호를 바꾸면 세션을 폐기한다.
   - Verify: `npm run verify`, `INTEGRATION`
   - Done: 각 항목의 회귀 테스트가 통과하고, 로그인 요청의 DB 구문 수가 늘지 않는다.
2. **가격 데이터** (branch `claude/fix-round1-price`)
   - Files: `src/worker/admin/admin-price-*.ts`, `src/worker/places/*`, `src/worker/services/price-report-*.ts`, `src/features/submission/*`, `src/client/features/map/PlaceCard.tsx`
   - Changes: 같은 장소의 가격 변경을 순서대로 처리하고, 오래된 제보가 최신 가격을 덮지 않으며, 처리된 제보의 재제보를 받고, 가격 없는 장소를 0원으로 다루지 않는다. 가격 항목 수에 상한을 둔다.
   - Verify: `npm run verify`, `INTEGRATION`
   - Done: 동시 승인 반복 시험에서 대표 가격 오류와 deadlock이 0건이다.
3. **백업과 DB 대상 보호** (branch `claude/fix-round1-ops`)
   - Files: `deploy/vps/*`, `scripts/pull-vps-backup.sh`, `scripts/offsite-backup.sh`, `src/db/seed.ts`, `scripts/prepare-test-database.mjs`, `package.json`, `.github/workflows/ci.yml`
   - Changes: 검증을 통과한 덤프만 최종 이름을 갖고, seed는 명시적 허용 없이는 실행되지 않으며, 권한 부여 대상 DB를 호출자가 정한다.
   - Verify: `npm run verify`, `INTEGRATION`, `bash -n deploy/vps/*.sh scripts/*.sh`
   - Done: 중간에 끊긴 덤프가 최신 백업으로 선택되지 않고, 허용 표시 없는 seed가 DB를 바꾸지 않는다.

## Backlog
- 다음 배포 뒤 브라우저 주소창으로 `/api/docs`, `/robots.txt`, OAuth 시작 주소를 열고, 실제 NAVER 지도에서 장소 선택 뒤 상세 시트가 유지되는지 확인하기
- 가격 제보(구문 4개)와 로그인이 staging에서도 1.3~1.5초라, 남은 구문 왕복과 Turnstile 검증 호출이 각각 얼마인지 구성 요소별로 재서 줄일 수 있는 것(`price_items` 조회와 insert 합치기 등)을 줄이기. 재측정은 `npm run deploy:staging` 후 `npm run measure:staging`(`deploy/vps/README.md` §6)
- 사용자 작업이 필요한 운영 증적: 오프사이트 백업 개인키(`backups/offsite/age-identity.txt`)를 비밀번호 관리자 등 맥 밖에 보관(분실 시 KV 사본 복호화 불가), R2 활성화 후 오프사이트 대상을 KV에서 R2로 전환, 실제 Kakao/Naver 로그인 callback 확인, Cloudflare 알림 수신 확인
