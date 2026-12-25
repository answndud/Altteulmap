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

## Active

### Phase 1. 감사에서 찾은 불필요한 코드 정리 (위험 중간)

동작을 바꾸지 않는다. 각 항목은 지우기 전에 현재 코드에서 참조가 없는지 다시 확인하고, 근거가 달라진 항목은 건너뛴다. 실제 NAVER 지도에서만 확인되는 항목(초기화 직후의 영역 동기화, 창 크기 변화 처리, 선택 장소로 이동, SDK 오류 감지, geocoder 로드, 지연 부팅), 공개 API의 응답이나 경로를 없애는 항목, 요청 크기 사전 검사는 제외한다. 제외한 항목과 위험이 높은 항목은 이 phase가 끝난 뒤 목록을 보고 범위를 정한다.

1. **서버의 중복 로직과 도달할 수 없는 처리**
   - Files: `src/worker/**`, `tests/**`
   - Changes: route마다 되풀이되는 연결·오류 처리와 서로 베낀 조회 함수를 하나로 모으고, 일어날 수 없는 분기를 지운다.
   - Verify: `npm run verify`, `npm run verify:quality`, `npm run test:integration`, `npm run test:e2e:full`
   - Done: 검사가 모두 통과하고 공개 API 응답이 그대로다.
2. **지도와 화면의 중복 상태와 쓰이지 않는 옵션**
   - Files: `src/features/**`, `src/client/**`
   - Changes: 되풀이되는 지도 effect와 화면 조각을 하나로 모으고, 넘기는 곳이 없는 옵션을 지운다.
   - Verify: `npm run verify`, `npm run verify:quality`, `npm run test:e2e:full`
   - Done: 검사가 모두 통과하고 주요 화면의 전후 스크린샷이 같다.
3. **스크립트와 배포 도구의 중복**
   - Files: `scripts/**`, `deploy/**`, `.github/**`
   - Changes: 되풀이되는 준비 절차와 쓰이지 않는 옵션을 지운다.
   - Verify: `npm run verify`, `npm run verify:quality`, `npm run db:check:drift`, `npm run test:integration`
   - Done: 검사가 모두 통과하고 문서가 가리키는 명령이 모두 존재한다.

## Backlog
- 가격 제보 승인 1건이 운영 왕복 지연에서 약 5초 걸리므로 승인 트랜잭션의 구문을 줄이기. `admin-price-review-repository.ts`의 조회와 갱신을 합치고, 왕복을 더한 로컬 프록시로 전후를 잰다
- 배포 뒤 확인: VPS에 `deploy/vps/backup.sh`와 `deploy/vps/grant-app-role.sh`를 다시 복사하고 체크섬 없는 덤프와 각 app role의 DB별 권한 범위를 확인하기. 주소창으로 `/api/docs`, `/robots.txt`, `/sitemap.xml`, OAuth 시작 주소를 열고, 실제 NAVER 지도에서 상세 시트가 유지되는지와 대시보드 방문 수가 늘어나는지 확인하기
- NAVER 지도 로드 실패 때 쓰는 대체 배경 타일(`src/features/map/naver-map-local-tiles.ts`)에 "API KEY REQUIRED" 문구가 겹쳐 나오므로, 제공자 키를 등록하거나 다른 배경으로 바꾸기
- 가격 제보(구문 4개)와 로그인이 staging에서도 1.3~1.5초라, 남은 구문 왕복과 Turnstile 검증 호출이 각각 얼마인지 구성 요소별로 재서 줄일 수 있는 것(`price_items` 조회와 insert 합치기 등)을 줄이기. 재측정은 `npm run deploy:staging` 후 `npm run measure:staging`(`deploy/vps/README.md` §6)
- 사용자 작업이 필요한 운영 증적: 오프사이트 백업 개인키(`backups/offsite/age-identity.txt`)를 비밀번호 관리자 등 맥 밖에 보관(분실 시 KV 사본 복호화 불가), R2 활성화 후 오프사이트 대상을 KV에서 R2로 전환, 실제 Kakao/Naver 로그인 callback 확인, Cloudflare 알림 수신 확인
