import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { run, tempDir, writeStub } from "./shell-stubs";

const script = resolve("deploy/vps/backup.sh");

function setup(dockerStub: string) {
  const dir = tempDir();
  const backups = tempDir();
  writeStub(dir, "docker", dockerStub);
  writeFileSync(join(dir, "env"), "POSTGRES_USER=u\nPOSTGRES_DB=d\n");
  const backup = () => run("bash", [script], dir, { ENV_FILE: join(dir, "env"), BACKUP_DIR: backups });
  return { backups, backup };
}

const dumpNames = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".dump"));

describe("deploy/vps/backup.sh", () => {
  it("leaves no .dump behind when the run is killed during pg_dump", () => {
    const { backups, backup } = setup('printf half; kill -KILL "$PPID"');
    backup();
    assert.deepEqual(dumpNames(backups), []);
  });

  it("removes the partial file and keeps old backups when pg_dump fails", () => {
    const { backups, backup } = setup("printf half; exit 1");
    const old = join(backups, "altteulmap-20200101T000000Z.dump");
    writeFileSync(old, "good");
    utimesSync(old, new Date("2020-01-01"), new Date("2020-01-01"));

    assert.notEqual(backup().status, 0);
    assert.deepEqual(readdirSync(backups), ["altteulmap-20200101T000000Z.dump"]);
  });

  it("publishes the dump with a matching checksum after verification", () => {
    const { backups, backup } = setup('case "$*" in *pg_dump*) printf dumpdata ;; *) cat >/dev/null ;; esac');
    const result = backup();
    assert.equal(result.status, 0, result.stderr);

    const [name] = dumpNames(backups);
    assert.deepEqual(readdirSync(backups).sort(), [name, `${name}.sha256`]);
    const hash = createHash("sha256").update("dumpdata").digest("hex");
    assert.equal(readFileSync(join(backups, `${name}.sha256`), "utf8"), `${hash}  ${join(backups, name)}\n`);
  });
});
