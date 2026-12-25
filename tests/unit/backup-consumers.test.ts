import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { run, tempDir, writeStub } from "./shell-stubs";

const GOOD = "altteulmap-20260101T000000Z.dump";
const BROKEN = "altteulmap-20260102T000000Z.dump";
const CONTENT = "complete dump content";

function writeDump(dir: string, name: string, content: string, checksumOf: string | null, day: number) {
  const path = join(dir, name);
  writeFileSync(path, content);
  utimesSync(path, new Date(2026, 0, day), new Date(2026, 0, day));
  if (checksumOf !== null) {
    const hash = createHash("sha256").update(checksumOf).digest("hex");
    writeFileSync(`${path}.sha256`, `${hash}  /opt/backups/altteulmap/${name}\n`);
  }
}

function setup(script: string) {
  const root = tempDir();
  const stubs = tempDir();
  const local = join(root, "backups/vps");
  mkdirSync(local, { recursive: true });
  mkdirSync(join(root, "scripts"));
  copyFileSync(resolve("scripts", script), join(root, "scripts", script));
  writeStub(stubs, "docker", "exit 1");
  return { root, stubs, local };
}

function setupPull() {
  const context = setup("pull-vps-backup.sh");
  const remote = tempDir();
  writeFileSync(
    join(context.root, ".env.vps"),
    "VPS_SSH_HOST=h\nVPS_SSH_USER=u\nVPS_SSH_KEY_PATH=/nokey\n",
  );
  writeStub(context.stubs, "ssh", 'exec bash -c "${@: -1}"');
  // SCP_BREAK=1이면 첫 파일을 잘라 둔 채 끊긴 전송을 흉내 낸다.
  writeStub(
    context.stubs,
    "scp",
    `dest="\${@: -1}"
for arg in "$@"; do
  case "$arg" in u@h:*)
    src="\${arg#u@h:}"
    if [ "\${SCP_BREAK:-}" = 1 ]; then head -c 4 "$src" > "$dest/\${src##*/}"; exit 1; fi
    cp "$src" "$dest/" ;;
  esac
done`,
  );
  const pull = (env: Record<string, string> = {}) =>
    run("bash", [join(context.root, "scripts/pull-vps-backup.sh")], context.stubs, { VPS_BACKUP_DIR: remote, ...env });
  return { ...context, remote, pull };
}

describe("scripts/pull-vps-backup.sh", () => {
  it("leaves no .dump behind when scp is interrupted", () => {
    const { remote, local, pull } = setupPull();
    writeDump(remote, GOOD, CONTENT, CONTENT, 1);

    assert.notEqual(pull({ SCP_BREAK: "1" }).status, 0);
    assert.deepEqual(readdirSync(local), []);
  });

  it("fetches again a local dump that has no valid checksum", () => {
    const { remote, local, pull } = setupPull();
    writeDump(remote, GOOD, CONTENT, CONTENT, 1);
    writeDump(local, GOOD, "trunc", null, 1);

    const result = pull();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(readFileSync(join(local, GOOD), "utf8"), CONTENT);
  });

  it("selects the newest remote dump that has a checksum", () => {
    const { remote, local, pull } = setupPull();
    writeDump(remote, GOOD, CONTENT, CONTENT, 1);
    writeDump(remote, BROKEN, "trunc", null, 2);

    const result = pull();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(existsSync(join(local, GOOD)));
    assert.ok(!existsSync(join(local, BROKEN)));
  });
});

describe("scripts/offsite-backup.sh", () => {
  function setupOffsite() {
    const context = setup("offsite-backup.sh");
    writeFileSync(join(context.root, ".env.vps"), "OFFSITE_KV_NAMESPACE_ID=n\nOFFSITE_AGE_RECIPIENT=r\n");
    writeStub(context.stubs, "age", 'cp "${@: -1}" "$4"');
    writeStub(context.stubs, "npx", 'case "$*" in *" list "*) echo "[]" ;; esac');
    const upload = () => run("bash", [join(context.root, "scripts/offsite-backup.sh")], context.stubs);
    return { ...context, upload };
  }

  it("skips dumps with a missing or wrong checksum", () => {
    const { local, upload } = setupOffsite();
    writeDump(local, GOOD, CONTENT, CONTENT, 1);
    writeDump(local, BROKEN, "trunc", CONTENT, 2);
    writeDump(local, "altteulmap-20260103T000000Z.dump", "trunc", null, 3);

    const result = upload();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`uploaded ${GOOD}\\.age`));
  });

  it("refuses to upload when no dump has a valid checksum", () => {
    const { local, upload } = setupOffsite();
    writeDump(local, BROKEN, "trunc", null, 2);

    const result = upload();
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /uploaded/);
  });
});

describe("scripts/restore-rehearsal.mjs", () => {
  it("skips the newest dump when its checksum does not match", () => {
    const { root, stubs, local } = setup("restore-rehearsal.mjs");
    writeFileSync(join(root, ".env.vps"), "POSTGRES_USER=u\nPOSTGRES_DB=d\n");
    writeDump(local, GOOD, CONTENT, CONTENT, 1);
    writeDump(local, BROKEN, "trunc", CONTENT, 2);

    // docker stub이 실패하므로 덤프를 고른 직후 끝난다.
    const result = run("node", [join(root, "scripts/restore-rehearsal.mjs")], stubs, {}, root);
    assert.match(result.stdout, new RegExp(`복구 리허설: ${GOOD}`));
  });
});
