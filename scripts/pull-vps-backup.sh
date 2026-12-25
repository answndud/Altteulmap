#!/usr/bin/env bash
# VPS의 최신 DB 백업을 이 저장소의 backups/vps/ 로 가져와 검증한다(VPS 밖 사본).
# 필요: .env.vps 의 VPS_SSH_HOST/USER/PORT/KEY_PATH. 백업 파일은 개인정보를 포함하므로 .gitignore 대상이다.
#   npm run backup:pull
set -Eeuo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${BACKUP_PULL_DIR:-$ROOT/backups/vps}"
KEEP="${BACKUP_PULL_KEEP:-14}"
REMOTE_DIR="${VPS_BACKUP_DIR:-/opt/backups/altteulmap}"

set -a; . "$ROOT/.env.vps"; set +a
KEY="${VPS_SSH_KEY_PATH/#\~/$HOME}"
SSH_OPTS=(-i "$KEY" -p "${VPS_SSH_PORT:-22}" -o BatchMode=yes)
SCP_OPTS=(-i "$KEY" -P "${VPS_SSH_PORT:-22}" -o BatchMode=yes -q)
REMOTE="$VPS_SSH_USER@$VPS_SSH_HOST"

umask 077
mkdir -p "$DEST"
chmod 700 "$ROOT/backups" "$DEST"

# 체크섬 파일이 있는 덤프만 완성본으로 본다.
latest="$(ssh "${SSH_OPTS[@]}" "$REMOTE" "ls -1t $REMOTE_DIR/altteulmap-*.dump 2>/dev/null | while read -r f; do if [ -s \"\$f.sha256\" ]; then echo \"\$f\"; break; fi; done")"
[ -n "$latest" ] || { echo "no backup with checksum found in $REMOTE_DIR" >&2; exit 1; }
name="$(basename "$latest")"

verify_checksum() {
  [ -s "$1" ] && [ -s "$1.sha256" ] &&
    [ "$(cut -d' ' -f1 "$1.sha256")" = "$(shasum -a 256 "$1" | cut -d' ' -f1)" ]
}

work=""
trap '[ -z "$work" ] || rm -rf "$work"' EXIT

# 임시 디렉터리에 받아 검증한 뒤에만 최종 이름으로 옮긴다. 체크섬이 맞지 않는 사본은 다시 받는다.
if verify_checksum "$DEST/$name"; then
  echo "already have $name"
  checked="$DEST/$name"
else
  work="$(mktemp -d "$DEST/.pull.XXXXXX")"
  scp "${SCP_OPTS[@]}" "$REMOTE:$latest" "$REMOTE:$latest.sha256" "$work/"
  checked="$work/$name"
  verify_checksum "$checked" || { echo "checksum mismatch for $name" >&2; exit 1; }
fi

if docker info >/dev/null 2>&1; then
  docker run --rm -i postgres:17-alpine pg_restore --list < "$checked" > /dev/null
else
  # Docker가 꺼져 있으면(예: 예약 실행) 체크섬 검증만 하고 구조 검증은 건너뛴다.
  echo "warning: docker is not running; skipped pg_restore --list (checksum verified)" >&2
fi

if [ "$checked" != "$DEST/$name" ]; then
  mv -f "$checked.sha256" "$DEST/$name.sha256"
  mv -f "$checked" "$DEST/$name"
fi

# 오래된 사본 정리(최근 KEEP개 유지)
ls -1t "$DEST"/altteulmap-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
  rm -f "$old" "$old.sha256"
done

echo "backup pulled and verified: $DEST/$name ($(du -h "$DEST/$name" | cut -f1))"

# 오프사이트(암호화 KV) 업로드. .env.vps에 OFFSITE_KV_NAMESPACE_ID가 있을 때만 하며,
# 실패해도 맥 사본 작업은 성공으로 둔다(경고만 남기고 다음 실행에서 다시 올린다).
if [ -n "${OFFSITE_KV_NAMESPACE_ID:-}" ]; then
  if ! bash "$ROOT/scripts/offsite-backup.sh"; then
    echo "warning: offsite upload failed; local copy is fine, retry with npm run backup:offsite" >&2
  fi
fi
