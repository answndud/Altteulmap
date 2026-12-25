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

### Phase 1. 10배 성능 향상 탐색 (10WH)

Finish state: 측정으로 확인된 개선마다 전후 수치가 있는 PR이 하나씩 있고, 개선 폭·위험도 순위와 측정 기록이 `docs/06-성능/결과/2026-12-25-10배-탐색/`에 남아 있다.

순서대로 하나씩 별도 작업 트리와 브랜치에서 구현한다. 각 항목은 같은 조건의 전후 수치, 악조건 시험, 기록 문서 하나를 같은 PR에 넣는다.

공통 Verify: `npm run verify`, `npm run verify:quality`, `npm run test:integration:local`, 관련 E2E. 공통 Done: 검증을 통과한 PR이 열려 있고 순위표에 반영됐다.

1. DB 차단기 오작동 수정: `src/worker/db.ts`, `tests/integration/`. 오류 코드로만 판정하고, 연속 실패 때만 짧게 열고, 한 요청으로 복구를 확인한다.
2. 저장한 장소 요청 합치기: `src/worker/routes/bookmarks.ts`, `src/worker/places/bookmarks-repository.ts`, `src/client/routes/bookmarks/`. 북마크마다 보내던 상세 요청을 페이지 단위 요청 하나로 바꾼다.
3. 반응 저장 잠금 단축: `src/worker/places/places-write-reactions-repository.ts`. 왕복 여러 번 동안 잡던 행 잠금을 한 문장으로 줄인다.
4. 지도·검색 장소 스냅샷: `src/worker/places/`. 규모 상한 안에서 활성 장소를 isolate 메모리에 두고 화면 이동과 검색을 DB 없이 처리한다.
5. 장소 상세 크기 제한과 동시 요청 합치기: `src/worker/places/places-read-detail-repository.ts`, `src/worker/routes/places-read.ts`.

## Backlog
- 가격 제보(구문 4개)와 로그인이 staging에서도 1.3~1.5초라, 남은 구문 왕복과 Turnstile 검증 호출이 각각 얼마인지 구성 요소별로 재서 줄일 수 있는 것(`price_items` 조회와 insert 합치기 등)을 줄이기. 재측정은 `npm run deploy:staging` 후 `npm run measure:staging`(`deploy/vps/README.md` §6)
- 사용자 작업이 필요한 운영 증적: 오프사이트 백업 개인키(`backups/offsite/age-identity.txt`)를 비밀번호 관리자 등 맥 밖에 보관(분실 시 KV 사본 복호화 불가), R2 활성화 후 오프사이트 대상을 KV에서 R2로 전환, 실제 Kakao/Naver 로그인 callback 확인, Cloudflare 알림 수신 확인
