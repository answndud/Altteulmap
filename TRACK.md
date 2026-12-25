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

### Phase 1. 감사에서 찾은 불필요한 코드 정리 (위험 낮음)

동작을 바꾸지 않는다. 각 항목은 지우기 전에 현재 코드에서 참조가 없는지 다시 확인하고, 근거가 달라진 항목은 건너뛴다.

1. **서버와 테스트**
   - Files: `src/worker/**`, `src/shared/**`, `src/lib/**`, `tests/**`
   - Changes: 테스트만 부르는 함수, 도달할 수 없는 분기, 중복 타입, 실패할 수 없는 단언과 복사된 테스트 절차를 지운다.
   - Verify: `npm run verify`, `npm run verify:quality`, `npm run test:integration`, `npm run test:e2e:full`
   - Done: 검사가 모두 통과하고 공개 API 응답이 그대로다.
2. **화면**
   - Files: `src/client/**`, `src/features/**`
   - Changes: 도달할 수 없는 mock 데이터, 이전 프레임워크 잔재, 쓰이지 않는 스타일, prop, 중복 타입을 지운다.
   - Verify: `npm run verify`, `npm run verify:quality`, `npm run test:e2e:full`
   - Done: 검사가 모두 통과하고 주요 화면의 전후 스크린샷이 같다.
3. **스크립트, CI, seed, 문서**
   - Files: `scripts/**`, `.github/**`, `package.json`, `src/db/seed.ts`, `data/goodprice/import-meta.json`, `README.md`, `docs/**`, 루트 설정 파일
   - Changes: 부르는 곳이 없거나 이미 실패하는 스크립트와 npm script, 끝난 이전 작업의 잔재, 사실과 다른 문장을 지운다.
   - Verify: `npm run verify`, `npm run verify:quality`, `npm run db:check:drift`, `npm run test:integration`
   - Done: 검사가 모두 통과하고 문서가 가리키는 명령이 모두 존재한다.

## Backlog
- 가격 제보 승인 1건이 운영 왕복 지연에서 약 5초 걸리므로 승인 트랜잭션의 구문을 줄이기. `admin-price-review-repository.ts`의 조회와 갱신을 합치고, 왕복을 더한 로컬 프록시로 전후를 잰다
- 배포 뒤 확인: VPS에 `deploy/vps/backup.sh`와 `deploy/vps/grant-app-role.sh`를 다시 복사하고 체크섬 없는 덤프와 각 app role의 DB별 권한 범위를 확인하기. 주소창으로 `/api/docs`, `/robots.txt`, `/sitemap.xml`, OAuth 시작 주소를 열고, 실제 NAVER 지도에서 상세 시트가 유지되는지와 대시보드 방문 수가 늘어나는지 확인하기
- NAVER 지도 로드 실패 때 쓰는 대체 배경 타일(`src/features/map/naver-map-local-tiles.ts`)에 "API KEY REQUIRED" 문구가 겹쳐 나오므로, 제공자 키를 등록하거나 다른 배경으로 바꾸기
- 가격 제보(구문 4개)와 로그인이 staging에서도 1.3~1.5초라, 남은 구문 왕복과 Turnstile 검증 호출이 각각 얼마인지 구성 요소별로 재서 줄일 수 있는 것(`price_items` 조회와 insert 합치기 등)을 줄이기. 재측정은 `npm run deploy:staging` 후 `npm run measure:staging`(`deploy/vps/README.md` §6)
- 사용자 작업이 필요한 운영 증적: 오프사이트 백업 개인키(`backups/offsite/age-identity.txt`)를 비밀번호 관리자 등 맥 밖에 보관(분실 시 KV 사본 복호화 불가), R2 활성화 후 오프사이트 대상을 KV에서 R2로 전환, 실제 Kakao/Naver 로그인 callback 확인, Cloudflare 알림 수신 확인
