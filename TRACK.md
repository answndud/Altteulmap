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

1. 기준 측정과 후보 확정
   - Files: `perf/10wh/`, `docs/06-성능/결과/2026-12-25-10배-탐색/`
   - Change: DB 읽기, 쓰기·복구, 프론트엔드, Worker 런타임을 시드·초대형 DB에서 재고, 수치가 있는 후보만 순위표에 올린다. 효과가 없던 후보도 남긴다.
   - Verify: `npm run docs:check`
   - Done: 후보마다 전/시제품 후 수치, 발생 규모, 위험도가 기록돼 있다.
2. 확정 후보를 순위대로 구현
   - Files: 후보별로 다름(순위표에 기재)
   - Change: 후보마다 별도 작업 트리와 브랜치에서 구현하고, 같은 조건으로 전후를 재고, 초대형 계정·느린 네트워크·구형 기기·끊긴 연결을 시험한다. 항목별 기록 문서를 같은 PR에 넣는다.
   - Verify: `npm run verify`, `npm run verify:quality`, `npm run test:integration:local`, 관련 E2E
   - Done: 검증을 통과한 PR이 후보마다 열려 있다.

## Backlog
- 가격 제보(구문 4개)와 로그인이 staging에서도 1.3~1.5초라, 남은 구문 왕복과 Turnstile 검증 호출이 각각 얼마인지 구성 요소별로 재서 줄일 수 있는 것(`price_items` 조회와 insert 합치기 등)을 줄이기. 재측정은 `npm run deploy:staging` 후 `npm run measure:staging`(`deploy/vps/README.md` §6)
- 사용자 작업이 필요한 운영 증적: 오프사이트 백업 개인키(`backups/offsite/age-identity.txt`)를 비밀번호 관리자 등 맥 밖에 보관(분실 시 KV 사본 복호화 불가), R2 활성화 후 오프사이트 대상을 KV에서 R2로 전환, 실제 Kakao/Naver 로그인 callback 확인, Cloudflare 알림 수신 확인
