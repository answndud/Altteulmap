#!/usr/bin/env bash
# migration 적용 후 실행한다. Worker가 쓰는 최소 권한 role(altteulmap_app)을 만들고 DML만 허용한다.
# 사용: ENV_FILE=$HOME/altteulmap/altteulmap.env deploy/vps/grant-app-role.sh
# APP_ROLE로 role 이름을 바꿀 수 있다(기본 altteulmap_app, staging DB는 altteulmap_staging_app).
# 호출자가 넘긴 값은 ENV_FILE보다 우선한다. 기본 role이 아니면 POSTGRES_DB와 APP_DB_PASSWORD를 반드시 넘긴다.
set -Eeuo pipefail

ENV_FILE="${ENV_FILE:?set ENV_FILE}"
COMPOSE_FILE="${COMPOSE_FILE:-deploy/vps/postgres.yml}"

# 호출자가 넘긴 값이 ENV_FILE보다 우선해야 하므로 source 전에 보관한다.
overridable=(APP_ROLE POSTGRES_USER POSTGRES_DB APP_DB_PASSWORD DOCKER_CONTAINER COMPOSE_FILE)
caller_set=" "
for var in "${overridable[@]}"; do
  if [ -n "${!var:-}" ]; then
    caller_set="$caller_set$var "
    printf -v "caller_$var" '%s' "${!var}"
  fi
done

# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a

for var in "${overridable[@]}"; do
  case "$caller_set" in
    *" $var "*) saved="caller_$var"; export "$var=${!saved}" ;;
  esac
done

# 복구 리허설처럼 compose 밖 컨테이너에 적용할 때는 DOCKER_CONTAINER를 지정한다.
if [ -n "${DOCKER_CONTAINER:-}" ]; then
  PSQL_EXEC=(docker exec -i "$DOCKER_CONTAINER")
else
  PSQL_EXEC=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres)
fi

APP_ROLE="${APP_ROLE:-altteulmap_app}"

# 기본 role이 아니면 ENV_FILE의 운영 DB·비밀번호가 섞이지 않게 호출자가 직접 지정해야 한다.
if [ "$APP_ROLE" != altteulmap_app ]; then
  for var in POSTGRES_DB APP_DB_PASSWORD; do
    case "$caller_set" in
      *" $var "*) ;;
      *) echo "$var must be set by the caller when APP_ROLE=$APP_ROLE" >&2; exit 1 ;;
    esac
  done
fi

case "$APP_DB_PASSWORD" in
  *$'\n'*) echo "APP_DB_PASSWORD must not contain a newline" >&2; exit 1 ;;
esac
# 비밀번호는 argv(ps에 노출) 대신 stdin의 psql \set으로 넘긴다. 작은따옴표 인자 안의 \ 와 ' 는 이스케이프한다.
# bash 버전마다 ${var//x/y}의 백슬래시 처리가 달라 한 글자씩 옮긴다.
escaped=""
for ((i = 0; i < ${#APP_DB_PASSWORD}; i++)); do
  char="${APP_DB_PASSWORD:i:1}"
  case "$char" in
    "'" | "\\") escaped+="\\" ;;
  esac
  escaped+="$char"
done

echo "target database: $POSTGRES_DB, role: $APP_ROLE"

{
  printf "\\set app_password '%s'\n" "$escaped"
  cat <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'app_role', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_role') \gexec
ALTER ROLE :"app_role" PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'db', :'app_role') \gexec
GRANT USAGE ON SCHEMA public TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_role";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_role";
-- 이후 migration이 만드는 테이블에도 같은 권한을 준다.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO :"app_role";
SQL
} | "${PSQL_EXEC[@]}" \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v db="$POSTGRES_DB" -v app_role="$APP_ROLE"
echo "$APP_ROLE role granted"
