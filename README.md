# 알뜰맵 (Altteulmap)

> 동네의 저렴한 식당과 생활 서비스를 지도에서 찾고, 가격을 제보하고, 운영자가 검수하는 서비스

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f38020?logo=cloudflare&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-336791?logo=postgresql&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-API-E36002)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?logo=playwright&logoColor=white)
![Status](https://img.shields.io/badge/Status-Live-success)

- 데모: [altteulmap.altteul-lab.workers.dev](https://altteulmap.altteul-lab.workers.dev) · 관리자: [/admin](https://altteulmap.altteul-lab.workers.dev/admin)
- API: [/api/docs](https://altteulmap.altteul-lab.workers.dev/api/docs) · [OpenAPI 3.1](https://altteulmap.altteul-lab.workers.dev/api/openapi.json) · 문서: [운영 지연 측정](docs/06-성능/결과/2026-11-24-한국-측정.md) · [2026-12 성능 개선](docs/06-성능/결과/2026-12-25-10배-탐색/README.md) · [운영 DB 구성](deploy/vps/README.md)

행정안전부 `착한가격업소` 공공데이터 1,000곳을 정제해 넣고, 누구나 장소·가격·신고를 제보하면 운영자가 검수해 반영합니다. 혼자 설계·개발·배포·운영하는 백엔드 중심 프로젝트이며, 실제 운영 DB를 직접 운영합니다.

![알뜰맵 첫 화면](docs/readme/hero-home.png)

## 아키텍처

```mermaid
flowchart LR
  B["브라우저<br/>Vite React SPA"] --> E["Cloudflare 엣지<br/>익명 GET 캐시"]
  E --> W["Worker (Hono)<br/>routes → services → repositories"]
  W --> H["Hyperdrive"]
  H --> V["Workers VPC<br/>TLS verify_full"]
  V --> T["Cloudflare Tunnel"]
  T --> P[("VPS Postgres 17<br/>공개 포트 없음")]
  P -. "매일 pg_dump / 매월 사본" .-> BK["백업"]
```

- 공개 앱·관리자·API를 Cloudflare Worker 하나로 제공합니다.
- 운영 DB는 직접 관리하는 VPS의 전용 Postgres입니다. DB 포트를 인터넷에 열지 않고 Tunnel과 Workers VPC로만 접속하며, Worker는 DML만 가능한 role을 씁니다.
- Worker 내부는 `routes`(HTTP·인증·rate limit) → `services`(도메인 규칙, `DomainError`) → repository(Drizzle 쿼리) 계층입니다.

## 설계 결정

| 문제 | 선택 |
| --- | --- |
| 서명 쿠키 세션은 로그아웃·강등 후에도 만료까지 유효 | DB 세션: 쿠키에는 랜덤 토큰, DB에는 SHA-256 해시만 저장, 7일 고정 만료 |
| 익명 쓰기는 쿠키를 버리면 rate limit이 초기화됨 | Postgres 원자 upsert 카운터 + IP 버킷 + 로그인 계정 버킷 |
| 운영자 동시 승인 시 상태·검증 판정 경합 | advisory lock + 조건부 `UPDATE ... RETURNING`, 제보 멱등 키 |
| Workers isolate는 연결을 공유할 수 없음 | 요청 컨텍스트당 연결 1개, timeout, circuit breaker(연속 3회 실패 시 1.5초) |
| 관리자 대기열 페이지네이션 | offset(규모상 충분, 재평가 조건 명시) |
| Supabase를 그만 쓰고 DB를 직접 운영 | VPS Postgres + Tunnel + Workers VPC + Hyperdrive |
| 7개 컬럼 부분 문자열 검색 | `ILIKE` + pg_trgm GIN 부분 인덱스 |

모든 실패 응답은 `{ ok:false, message, error:{ code, details? }, requestId }` 하나로 통일했고, OpenAPI 문서는 등록된 라우트를 그대로 읽어 만들며 요청 본문은 서버가 검증에 쓰는 zod 스키마에서 생성합니다. 문서에 빠진 라우트가 있으면 테스트가 실패합니다(`src/worker/http/openapi.ts`).

## 측정과 개선

DB를 오스트리아 VPS로 옮기자 한국 기준 장소 상세가 1.6초가 됐습니다. `Server-Timing`으로 DB 구간을 분리해 보니 쿼리 1개 왕복이 약 0.4초였고, 비용이 쿼리 **개수**에 비례했습니다. 병렬화는 효과가 없었습니다(Hyperdrive 경유에서는 한 연결의 쿼리가 순차 처리됨). 그래서 쿼리 수를 줄였습니다.

| 요청 (한국, p95) | 개선 전 | 개선 후 | 한 일 |
| --- | --- | --- | --- |
| 장소 상세 | 1,632ms | 618ms | 쿼리 5개 → 상관 서브쿼리 JSON 집계 1개 |
| 지도 zoom 15 | 1,144ms | 652ms | 건수+행 2개 → `count(*) over ()` 1개 |
| 지도 zoom 11 (캐시 미스) | 1,727ms | 1,177ms | 행 500건 → SQL 클러스터 격자 집계, 응답 442KB → 139KB |
| 지도 첫 화면 (캐시 적중·stale) | - | 약 200ms(브라우저) | 익명 GET 엣지 캐시: 지도 60초 신선 + 180초 stale-while-revalidate, 상세 20초(2026-12에 180초 stale 추가) |
| 가격 제보 POST (staging, 운영과 같은 경로) | 2,064ms | 1,677ms | 요청 하나가 DB 연결 3개·구문 8개를 쓰던 것을 연결 1개·구문 4개로 |
| 로그인 POST (staging) | 1,816ms | 1,385ms | 요청당 연결 재사용, 타입 조회 쿼리 제거 |

zoom 11의 진짜 캐시 미스는 k6 운영 측정에서 p95 915ms(2 VU)지만 브라우저 측정에서는 1초에 걸립니다. stale-while-revalidate로 사용자가 미스를 겪는 비율은 36회 측정에서 약 22%에서 5.6%로 줄였습니다. 측정 환경·표본·남은 병목은 [운영 지연 측정](docs/06-성능/결과/2026-11-24-한국-측정.md)에 있습니다. [k6 부하 측정](docs/06-성능/결과/2026-11-24-부하-측정.md)에서는 요청 하나가 DB 연결을 3번 여는 문제를 찾아 연결 1개로 줄였고, 로컬에서 40 req/s 부하의 실패율이 81%에서 0%가 됐습니다. 운영과 같은 경로의 별도 staging(분리된 DB)에서 잰 한국 기준 쓰기·로그인 지연은 가격 제보 p50 1.96초 → 1.55초, 로그인 1.69초 → 1.29초입니다(운영 DB에는 쓰기를 보내지 않았습니다).

### 동시 요청·큰 계정·응답 크기 (2026-12)

동시 요청, 저장한 장소가 많은 계정, 끊긴 연결까지 넣어 다시 재고 일곱 가지를 고쳤습니다. 표의 수치는 **운영이 아니라 로컬에서 잰 값**이며, "모의 지연"은 DB 앞에 왕복 180ms를 더한 조건입니다.

| 문제 | 개선 전 | 개선 후 | 한 일 | 측정 조건 |
| --- | --- | --- | --- | --- |
| [가격 제보 승인 지연](docs/06-성능/결과/2026-12-25-가격-승인-지연.md) | p50 5.7초, 동시 2건 중 1건 실패 | 2.4초, 0건 | 구문 15개 → 6개, 잠금·읽기·쓰기 한 문장씩 | 새 항목 승인, 모의 지연, 10회 |
| [장소 등록·가격 제보 지연](docs/06-성능/결과/2026-12-25-사용자-쓰기-지연.md) | p50 3.5초, 2.0초 | 1.6초, 1.3초 | 조회를 insert에 합치고 네 테이블 저장을 CTE 한 문장으로 | 익명 요청, 모의 지연, 10회 |
| [동시에 누른 좋아요 실패](docs/06-성능/결과/2026-12-25-10배-탐색/reactions.md) | 150건 중 138건 실패 | 0건 | 여러 왕복에 걸치던 행 잠금 → 저장과 개수 증감을 CTE 한 문장으로 | 한 장소에 50명 동시, 3회 합계, 모의 지연 |
| [입력 오류에 열리는 DB 차단기](docs/06-성능/결과/2026-12-25-10배-탐색/db-breaker.md) | 503이 60초 지속 | 0초 | 오류 메시지 대신 오류 코드로 판정, 3회 연속 실패 시 1.5초만 차단 | 재현 1회 |
| [저장한 장소의 N+1 요청](docs/06-성능/결과/2026-12-25-10배-탐색/bookmarks.md) | 첫 목록 24.1초 | 1.89초 | 북마크마다 요청 → 페이지당 1번, keyset 커서 | 북마크 100개, 브라우저, 모의 지연 |
| [지도 이동·검색마다 DB 대기](docs/06-성능/결과/2026-12-25-10배-탐색/map-snapshot.md) | 서버 처리 p50 946ms | 1.3ms | 활성 장소를 Worker 메모리에 두고 응답, 5,000곳을 넘으면 SQL | 장소 1,000곳, 메모리에 있을 때, 모의 지연 |
| [크기 제한이 없던 장소 상세](docs/06-성능/결과/2026-12-25-10배-탐색/place-detail.md) | 응답 6.7MB | 14KB | 이력 20건·코멘트 50건 상한, 익명 응답에 stale-while-revalidate | 이력·코멘트 각 2만 개인 합성 장소 |

운영에서 잰 것은 지도뿐입니다. 배포 직후 전체 응답은 SQL 0.86초(1회), 메모리·사본 중앙값 0.33초(8회)였습니다. 대신 다른 사람의 변경이 검색에는 최대 60초, 지도에는 최대 240초 늦게 보일 수 있습니다. 일반 장소의 상세 응답은 빨라지지 않았습니다(921ms로 같음). 효과가 없어 적용하지 않은 시도와 측정 환경은 [탐색 기록](docs/06-성능/결과/2026-12-25-10배-탐색/README.md)에 있습니다.

### 코드 감사

전체 파일을 읽는 코드 감사로 찾은 버그의 원인과 전후 결과는 [심각 버그 수정](docs/06-성능/결과/2026-12-25-심각-버그-수정.md), [1차 버그 수정](docs/06-성능/결과/2026-12-25-1차-버그-수정.md), [2차 버그 수정](docs/06-성능/결과/2026-12-25-2차-버그-수정.md)에 있습니다. 쓰지 않는 코드를 근거를 확인하며 지운 과정은 [불필요한 코드 정리](docs/06-성능/결과/2026-12-25-불필요한-코드-정리.md)에 있습니다. 1차 수정에는 운영 왕복 지연을 넣어 다시 잰 동시 승인 시험이 있습니다.

## 검증

| 단계 | 내용 | 명령 |
| --- | --- | --- |
| unit 136개 | 순수 도메인 규칙, HTTP·rate limit 계약 | `npm run verify` (lint + typecheck + unit) |
| integration 123개 | 실제 Postgres: 권한 경계, 실패 경로, 가격 제보 생명주기·동시 승인, rate limit 우회, SQL 클러스터 = JS 클러스터 | `npm run test:integration:local` |
| E2E 75개 | Playwright 데스크톱 Chromium, 실제 DB와 mock 모드 | `npm run test:e2e:full` |
| 운영 smoke | 6시간마다 운영 URL에 관리자 로그인·세션 폐기까지 확인, 12시간마다 deep health | `npm run smoke:remote` |
| 품질 게이트 | dead code, CSP inline style 목록, 문서 링크·경로 검사 | `npm run verify:quality` |

GitHub Actions가 main push와 PR마다 unit·integration·E2E·품질 게이트와 migration drift 검사, `npm audit`(high)를 실행합니다.

## 운영

- 배포: `npm run deploy`(Node 22) → `smoke:remote`. migration은 SSH 터널로 배포 전에 적용합니다([운영 DB 구성](deploy/vps/README.md)).
- 백업: VPS에서 매일 `pg_dump`(14일) → 개발 머신으로 매월 사본(`npm run backup:pull`). 덤프를 임시 DB에 복원해 운영과 행 수가 같은지 확인했습니다([백업 절차](deploy/vps/README.md)).
- 정기 작업: Worker cron이 매시간 만료 세션과 rate limit 버킷을 정리합니다.

## 한계

- DB가 단일 VPS라 이중화·PITR이 없고, RPO는 VPS의 일별 백업 기준 최대 24시간입니다. VPS 밖 사본(맥, 암호화한 Workers KV)은 월 단위입니다. 새 서버 복구는 덤프 복원과 앱 조회까지 리허설했고, Cloudflare 재연결은 실행해 보지 않았습니다.
- 실제 사용자 트래픽이 없고, k6 부하는 로컬(40 req/s)과 운영 읽기 저강도까지만 측정해 처리량 상한은 모릅니다.
- Kakao/Naver OAuth는 redirect·state·callback 거부까지만 자동 검증합니다. 실제 계정 로그인은 운영에서 직접 확인했습니다(2026-12-25).
- 관리자 화면의 검수 제안 패널은 저장된 제안을 검증해 보여 주는 경계까지이며, 제안을 생성하는 외부 AI 연동은 없습니다.

## 화면

| 상세 | 제보 | 관리자 |
| --- | --- | --- |
| ![상세](docs/readme/place-detail.png) | ![제보](docs/readme/submit-form.png) | ![관리자](docs/readme/admin-console.png) |

지도와 상세는 운영 화면이고, 제보와 관리자는 로컬 화면입니다. 관리자 화면의 숫자는 자동 테스트가 만든 데이터이며 실제 이용 기록이 아닙니다.

## 로컬 실행

```bash
cp .dev.vars.example .dev.vars
npm run db:local:setup   # Docker Postgres 기동, migration, seed
npm run dev              # http://localhost:5173, 관리자 /admin
```

- Worker가 읽는 값(DB·인증)은 `.dev.vars` 하나에 둡니다. `DATABASE_URL`이 비어 있으면 지도 API가 503입니다.
- DB 없이 UI만 보려면 `.dev.vars`에서 `USE_MOCK_DATA=true`로 바꾸고 `npm run dev`(명령 앞에 붙인 환경 변수는 Worker에 전달되지 않습니다).
- 로컬 dev·preview·E2E의 Worker는 `DATABASE_URL`(환경 변수, 없으면 `.dev.vars`)에 연결합니다. 둘 다 없으면 `wrangler.jsonc`의 `localConnectionString`을 씁니다.
- 중지는 `npm run db:local:down`, volume까지 초기화는 `CONFIRM_RESET=1 npm run db:local:reset`.

## 스택

Vite 8 · React 19 · Tailwind CSS 4 · Cloudflare Workers · Hono · Hyperdrive · PostgreSQL 17 · Drizzle ORM · NAVER Maps · Playwright
