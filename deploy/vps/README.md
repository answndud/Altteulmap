# 운영 DB: netcup VPS PostgreSQL

altteulmap 운영 DB는 TownPet·kinderp와 같은 netcup VPS의 **전용 PostgreSQL 컨테이너**다(TownPet DB와 공유하지 않는다). Worker는 DB 포트를 인터넷에 열지 않고 `Workers → Hyperdrive → Cloudflare Tunnel → postgres:5432`로 접속한다.

| 파일 | 역할 |
| --- | --- |
| `postgres.yml` | postgres(512MB 제한, loopback `127.0.0.1:15432`만 게시) + cloudflared |
| `altteulmap.env.example` | VPS 비밀 파일 템플릿(커밋 금지) |
| `grant-app-role.sh` | migration 후 Worker용 최소 권한 role 생성(DML만, DDL 불가) |
| `backup.sh` | 일 1회 `pg_dump -Fc` + 검증 + 14일 보관 |

이 구성은 실제 VPS에 배포했다(2026-11-23: postgres 기동, migration, 데이터 복원, role 부여, 백업 cron). 로컬에서도 (migration → role 부여 → seed → 앱 통합 테스트 27개 → 백업)을 한 번 끝까지 검증했다.

> **운영 비밀 파일**: 이 구성에서 만든 DB 비밀번호·터널 토큰·운영 admin 비밀번호는 저장소 루트의 `.env.vps`(권한 600, `.gitignore`로 제외)에 있다. 항목: `POSTGRES_*`, `APP_DB_PASSWORD`, `ADMIN_PASSWORD`, `TUNNEL_TOKEN`, `TUNNEL_ID`, `CF_ACCOUNT_ID`, `CA_CERT_ID`. 이 파일은 로컬에만 있으므로 백업은 비밀번호 관리자에 따로 해 둔다.

## 0. VPS 여유 확인

```bash
free -h && df -h && docker stats --no-stream
```

전용 컨테이너 기준 메모리 512MB, 디스크 5GB 이상 여유가 있어야 한다. 부족하면 `postgres.yml`의 `mem_limit`·`shared_buffers`를 조정하기 전에 TownPet의 사용량부터 확인한다.

## 1. 배포

```bash
ssh <vps>
mkdir -p ~/altteulmap /opt/backups/altteulmap && cd ~/altteulmap   # 배포 계정은 /opt에 쓸 수 없으므로 홈에 둔다
# 이 저장소의 deploy/vps/{postgres.yml,backup.sh,grant-app-role.sh,altteulmap.env.example}를 복사한다.
cp altteulmap.env.example altteulmap.env && chmod 600 altteulmap.env   # 값을 채운다
docker compose --env-file altteulmap.env -f postgres.yml up -d postgres
```

비밀번호는 각각 32자 이상 무작위 값으로 만든다. 값은 저장소·채팅·CI 로그에 남기지 않는다.

## 2. migration·seed (SSH 터널)

DB는 공개 포트가 없으므로 개발 머신에서 SSH 터널로 loopback에 연결한다.

```bash
ssh -N -L 15432:127.0.0.1:15432 <vps> &

export PRODUCTION_VIA_SSH_TUNNEL=1   # 127.0.0.1이 운영 VPS임을 명시(없으면 스크립트가 거부한다)
export PRODUCTION_DATABASE_URL='postgresql://altteulmap_admin:<비밀번호>@127.0.0.1:15432/altteulmap'

npm run db:migrate
DATABASE_URL="$PRODUCTION_DATABASE_URL" npm run db:check:production   # 이 스크립트는 DATABASE_URL을 읽는다
```

**컬럼을 지우는 migration(`0023` 등)의 순서**: ① 그 컬럼을 쓰지 않는 코드를 배포하고 ② `backup.sh`로 백업한 뒤 ③ `npm run db:migrate`를 실행한다. drizzle은 INSERT에 스키마의 모든 컬럼을 적으므로 순서를 바꾸면 배포돼 있던 코드의 쓰기가 실패한다. 같은 이유로 적용한 뒤에는 Worker만 이전 버전으로 되돌리지 않는다. 이전 덤프는 전체 복원 후 `db:migrate`를 다시 실행한다(`--data-only`로는 없어진 컬럼 때문에 실패한다).

**`Failed query: insert into "drizzle"."__drizzle_migrations"`로 실패하면**: 이력 테이블의 sequence가 최대 id보다 뒤처진 것이다(staging에서 한 번 겪었다). 전부 롤백되므로 데이터는 그대로다. 대상 DB가 맞는지 확인하고 관리자 role로 아래를 실행한 뒤 `db:migrate`를 다시 돌린다.

```sql
select setval('drizzle.__drizzle_migrations_id_seq', (select max(id) from drizzle.__drizzle_migrations), true);
```

**초기 데이터**: `db:seed:production`은 행 단위 insert라 지연이 큰 터널에서는 매우 느리다(수십 분). 이전 때는 로컬에서 seed한 DB를 `pg_dump --data-only -Fc -t users -t auth_accounts -t categories -t places -t place_categories -t price_items -t price_reports`로 떠서 `pg_restore --data-only --disable-triggers`로 넣었다(COPY라 수 초).

**seed 계정 정리(필수)**: seed가 만드는 `admin@altteulmap.local`·`demo@altteulmap.local`은 알려진 비밀번호를 가진다. 운영에 넣은 직후 바꾼다.

```bash
DATABASE_URL="$PRODUCTION_DATABASE_URL" TARGET_EMAIL=admin@altteulmap.local NEW_PASSWORD='<12자 이상 무작위>' npx tsx scripts/set-credentials-password.ts
DATABASE_URL="$PRODUCTION_DATABASE_URL" TARGET_EMAIL=demo@altteulmap.local DISABLE_LOGIN=1 npx tsx scripts/set-credentials-password.ts
```

그다음 VPS에서 Worker용 role을 만든다.

```bash
cd ~/altteulmap && ENV_FILE=$HOME/altteulmap/altteulmap.env COMPOSE_FILE=$HOME/altteulmap/postgres.yml ./grant-app-role.sh
```

## 3. Cloudflare Tunnel + Workers VPC + Hyperdrive (적용 완료)

Cloudflare 문서의 권장 방식(Access·service token 없이 VPC Service 사용)을 따랐다. Postgres가 TLS를 쓰므로 compose의 `pgcerts`가 사설 CA와 서버 인증서를 만든다.

1. **터널**: API로 원격 관리 터널을 만들고(`POST /accounts/$ACCOUNT_ID/cfd_tunnel`, `{"name":"altteulmap-db","config_src":"cloudflare"}`) 토큰(`GET .../cfd_tunnel/$TUNNEL_ID/token`)을 `altteulmap.env`의 `TUNNEL_TOKEN`에 넣는다. `cloudflared` 서비스가 연결한다.
2. **CA 업로드**: `pgcerts` 볼륨의 `ca.crt`(공개 인증서)를 mTLS 인증서(`ca: true`, `POST /accounts/$ACCOUNT_ID/mtls_certificates`)로 올린다. PEM 끝의 개행을 제거해야 파싱된다.
3. **VPC Service**: `POST /accounts/$ACCOUNT_ID/connectivity/directory/services`
   `{"type":"tcp","name":"altteulmap-db","tcp_port":5432,"app_protocol":"postgresql","host":{"hostname":"postgres","resolver_network":{"tunnel_id":"<id>"}},"tls_settings":{"certificate_authority":"<ca-id>","cert_verification_mode":"verify_full"}}`
4. **Hyperdrive**: `wrangler hyperdrive create altteulmap-db --service-id <vpc-service-id> --database altteulmap --user altteulmap_app --password <APP_DB_PASSWORD> --scheme postgresql`
5. `wrangler.jsonc`의 `hyperdrive` binding에 id를 넣는다(`localConnectionString`은 로컬 개발용). 앱은 `HYPERDRIVE`가 있으면 `DATABASE_URL`보다 우선 쓴다(`src/worker/db.ts`).
6. `npm run deploy` 후 `GET /api/health?deep=1`의 `database`가 `ok`(`source: hyperdrive`)인지 확인한다.

> wrangler 4.79(Node 20)는 `--certificate-authority`를 지원하지 않아 CA 업로드와 VPC Service 생성은 위처럼 API로 했다. wrangler 최신판은 Node 22.12 이상이 필요하다.

## 4. 백업

```bash
# crontab -e (VPS): 일 1회 pg_dump + 검증 + 14일 보관
17 4 * * * ENV_FILE=$HOME/altteulmap/altteulmap.env $HOME/altteulmap/backup.sh >> /opt/backups/altteulmap/backup.log 2>&1
```

**VPS 밖 사본**: 개발 머신에서 `npm run backup:pull`(= `scripts/pull-vps-backup.sh`)이 VPS의 최신 덤프를 `backups/vps/`로 가져와 체크섬과 `pg_restore --list`로 검증하고 최근 14개만 남긴다. `.env.vps`의 `VPS_SSH_*`를 쓰며, `backups/`는 개인정보(이메일·비밀번호 해시)를 담으므로 `.gitignore` 대상이다. **매월 자동 실행(macOS)**: `bash scripts/install-backup-launchd.sh install`이 LaunchAgent(`~/Library/LaunchAgents/com.altteulmap.backup-pull.plist`)를 설치해 매월 1일 10:00에 `backup:pull`을 돌린다(맥이 꺼져 있었으면 다음에 깨어날 때 실행, 로그는 `backups/vps/pull.log`, 최근 12개 보관). 제거는 `uninstall`. Docker가 꺼져 있으면 체크섬만 검증하고 구조 검증은 건너뛴다. 한 달에 한 번이라 사본은 월 단위 시점이며, 최근 14일치 일별 백업은 VPS에 있다.

**오프사이트 사본(암호화, Workers KV)**: `backup:pull`이 끝나면 `scripts/offsite-backup.sh`(`npm run backup:offsite`)가 최신 덤프를 `age`로 암호화해 KV namespace `altteulmap-offsite-backups`에 올리고 최근 6개만 남긴다(덤프 약 650KB, KV 값 한도 25MiB 안). 공개키로만 암호화하므로 KV나 CI가 유출돼도 평문을 얻을 수 없다. `npm run backup:offsite -- --verify`는 올린 객체를 다시 내려받아 복호화 → sha256 일치 → `pg_restore --list`까지 확인한다(2026-11-24 통과). R2를 켜면 업로드·다운로드 두 호출만 바꾸면 된다. **개인키(`backups/offsite/age-identity.txt`, git 제외)를 잃으면 KV 사본은 복호화할 수 없다.** 맥이 사라져도 복구하려면 이 파일을 맥 밖(비밀번호 관리자 등)에도 보관해야 한다.

**덤프 복원 대조 증적(2026-11-23)**: 가져온 덤프를 임시 로컬 DB에 `pg_restore`한 결과가 운영과 일치했다 — places 1,000 · price_items 2,489 · price_reports 4,978 · users 2 · categories 23 · auth_accounts 2, migration 22건, trigram 인덱스 7개. 임시 DB는 삭제했다.

**새 서버 복구 리허설(2026-11-24, `npm run db:rehearse:restore`)**: 빈 Postgres 17 컨테이너를 새 서버로 삼아 최신 덤프를 복원하고, 앱 role로 붙인 Worker에서 지도·상세 조회까지 확인했다(places 1,000 · price_items 2,489 · price_reports 4,978 · users 2 · migration 22건). 앱 role로는 DDL이 거부됨을 확인했다. 컨테이너 기동부터 읽기 확인까지 **약 6초**(이미지가 로컬에 있는 기준, 다운로드·DNS·Hyperdrive 재지정 시간은 제외). 실제 복구 RTO는 이 6초에 아래 수작업 단계가 더해진다.

### 새 서버 복구 순서

**아래 절차는 새 서버에서 처음부터 끝까지 실행해 보지 않았다.** 리허설로 확인한 것은 덤프 복원·role·앱 조회(①~③)이고, Cloudflare 명령(⑤)은 공식 문서([Custom CA](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/#custom-ca-and-client-certificates), [Hyperdrive + Workers VPC](https://developers.cloudflare.com/hyperdrive/configuration/connect-to-private-database-vpc/))와 wrangler 도움말로만 확인했다.

새 서버에서는 `pgcerts`가 **CA를 새로 만들기** 때문에, 새 CA를 올리고 VPC Service가 그 CA를 신뢰하도록 바꿔야 Worker가 접속한다. Hyperdrive는 호스트가 아니라 VPC Service ID를 가리키므로 `--origin-host`로 바꾸지 않는다.

1. §1대로 파일을 복사하고 `altteulmap.env`를 채운다(`APP_DB_PASSWORD`·`TUNNEL_TOKEN`은 `.env.vps`의 기존 값을 그대로 쓴다). `docker compose --env-file altteulmap.env -f postgres.yml up -d postgres`
2. **role을 먼저 만든다.** 덤프에 `GRANT ... TO altteulmap_app`이 있어 role 없이 `pg_restore`하면 중간에 실패한다. 관리자로 `psql`을 열고 `CREATE ROLE altteulmap_app LOGIN;`을 실행한다(비밀번호는 3에서 설정된다).
   `docker compose --env-file altteulmap.env -f postgres.yml exec postgres psql -U altteulmap_admin -d altteulmap`
3. 덤프를 복원하고 권한과 비밀번호를 맞춘다.
   ```bash
   docker compose --env-file altteulmap.env -f postgres.yml exec -T postgres \
     pg_restore -U altteulmap_admin -d altteulmap --no-owner --exit-on-error < altteulmap-<시각>.dump
   ENV_FILE=$PWD/altteulmap.env COMPOSE_FILE=$PWD/postgres.yml ./grant-app-role.sh
   ```
4. 기존 서버의 `cloudflared`가 살아 있으면 먼저 중지한다(같은 터널에 두 서버가 붙으면 요청이 나뉜다). 그다음 새 서버에서 `up -d cloudflared`를 실행하고, 새 CA 공개 인증서를 꺼낸다.
   ```bash
   docker compose --env-file altteulmap.env -f postgres.yml up -d cloudflared
   docker compose --env-file altteulmap.env -f postgres.yml exec -T postgres cat /certs/ca.crt > ca.crt
   ```
5. 개발 머신(Node 22.12 이상)에서 `ca.crt`를 올리고 VPC Service를 갱신한다. `--certificate-authority`는 wrangler 4.164.0 이상에만 있어 저장소에 설치된 버전 대신 버전을 지정해 실행한다.
   ```bash
   npx --yes wrangler@4.164.0 cert upload certificate-authority --ca-cert ./ca.crt --name altteulmap-db-ca-<날짜>
   npx --yes wrangler@4.164.0 vpc service update <VPC_SERVICE_ID> --name altteulmap-db --type tcp \
     --tcp-port 5432 --app-protocol postgresql --hostname postgres --tunnel-id <TUNNEL_ID> \
     --certificate-authority <새 CA ID> --cert-verification-mode verify_full
   ```
   `.env.vps`의 `CA_CERT_ID`를 새 값으로 바꾼다. 앱 role 비밀번호를 바꿨다면 Hyperdrive 구성의 비밀번호도 갱신해야 한다(`wrangler hyperdrive update <id> --service-id <VPC_SERVICE_ID> --database altteulmap --user altteulmap_app --password <새 값> --scheme postgresql`).
6. `GET /api/health?deep=1`의 `database`가 `ok`인지 확인하고, §4의 백업 cron을 다시 등록한다.

## 5. 지연 (2026-11-23 측정)

VPS는 오스트리아에 있다. 같은 대륙(VPS에서 Worker 호출)에서는 지도 조회 0.43~0.63s, Worker 안의 `select 1`은 14ms였다. 엣지에서 먼 곳(미국 서부 경유로 보인 측정 머신)에서는 지도 조회와 상세가 약 1.9s였다(요청당 DB 왕복이 대륙을 건넌다). Worker를 `aws:eu-central-1`에 고정하면 DB 지연은 줄지만 호출자↔Worker 구간이 늘어 전체가 더 느려져(지도 약 5.6s) 고정하지 않고 `placement.mode: smart`만 켰다.

공개 GET 응답의 엣지 캐시는 적용했다. 그래도 목표(한국 지도 p95 1초)를 못 맞추면 남은 선택지는 가까운 리전의 Postgres로 옮기는 것이다(코드 변경 없음). 결과는 ADR 0004에 기록한다.

## 6. staging (쓰기 지연 측정용)

운영 DB에 쓰기 테스트를 하지 않기 위해, 같은 Postgres 컨테이너 안에 **분리된 DB**를 두고 운영과 같은 경로(Tunnel → VPC 서비스 → Hyperdrive)의 별도 Worker로 쓰기·로그인 지연을 잰다(결과: [부하 측정](../../docs/06-성능/결과/2026-11-24-부하-측정.md)).

- **DB·role**: `altteulmap_staging` DB(소유자는 관리자 role)와 DML 전용 role `altteulmap_staging_app`. 최신 덤프에서 스키마와 공개 데이터(장소·가격·카테고리)만 `pg_restore --no-owner --no-acl`로 복원하고 사용자·세션·계정은 복사하지 않았다. role은 아래처럼 만든다. 호출자가 넘긴 값이 env 파일보다 우선하며, 운영이 아닌 role은 `POSTGRES_DB`와 `APP_DB_PASSWORD`를 직접 넘기지 않으면 거부된다. 비밀번호는 운영과 다른 값을 쓰고, 셸 기록에 남지 않게 `read -rs`로 입력한다. 운영 role(`altteulmap_app`)은 staging DB에 접근할 수 없다.

  ```bash
  cd ~/altteulmap
  read -rs APP_DB_PASSWORD && export APP_DB_PASSWORD   # staging role 비밀번호
  ENV_FILE=$HOME/altteulmap/altteulmap.env DOCKER_CONTAINER=altteulmap-prod-postgres-1 \
    APP_ROLE=altteulmap_staging_app POSTGRES_DB=altteulmap_staging ./grant-app-role.sh
  unset APP_DB_PASSWORD
  ```

- **Hyperdrive**: 기존 VPC 서비스를 재사용하는 별도 설정 `altteulmap-staging-db`(`wrangler hyperdrive create ... --service-id <기존 id> --database altteulmap_staging --user altteulmap_staging_app`).
- **Worker**: `npm run deploy:staging`이 빌드 산출물의 wrangler 설정에서 이름(`altteulmap-staging`)·Hyperdrive id·vars만 바꿔 배포한다. 운영 Hyperdrive id면 중단한다. `STAGING_SOURCE_DIR`로 다른 커밋(예: 변경 전 코드의 worktree)을 배포할 수 있다. Turnstile은 Cloudflare 공개 테스트 키, `AUTH_SECRET`은 `.env.vps`의 `STAGING_AUTH_SECRET`이다. 비밀값은 `.env.vps`(gitignore)에만 있다.
- **측정**: `npm run measure:staging`(`ROUNDS`, `ITERS`, `LABEL`)이 k6를 라운드로 나눠 돌리고, 라운드 사이에 `public_write_rate_limits`를 SSH로 비운 뒤 p50/p95를 낸다. 스크립트는 URL에 `staging`이 없으면 실행하지 않는다.
- **공개 접점 정리**: 측정이 끝나면 공개된 staging Worker는 지운다(`npx wrangler delete --name altteulmap-staging`). DB와 Hyperdrive 설정은 외부에 노출되지 않아 남겨 두었고, 다시 재려면 `npm run deploy:staging` 후 `npm run measure:staging`을 실행한다.

