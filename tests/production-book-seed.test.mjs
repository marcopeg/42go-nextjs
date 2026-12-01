import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("retired JavaScript publisher rejects before loading any seed", () => {
  const result=spawnSync(process.execPath,["scripts/production-book-seed.mjs","--file","does-not-exist.js"],{encoding:"utf8"});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Executable production book seeds are retired/);
});
test("generic Knex refuses seed replay regardless of environment filename", () => {
  const result=spawnSync(process.execPath,["-e","process.argv.push('seed:run'); require('./knexfile.js')"],{
    encoding:"utf8",env:{...process.env,DATABASE_URL:"postgresql://test:test@127.0.0.1/test",DOTENV_CONFIG_PATH:".env-missing-test"},
  });
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Generic Knex seeds are retired/);
});
test("generic Knex refuses a remote database even under an innocent env filename", () => {
  const result=spawnSync(process.execPath,["-e","require('./knexfile.js')"],{
    encoding:"utf8",env:{...process.env,DATABASE_URL:"postgresql://test:test@remote.invalid/test",DOTENV_CONFIG_PATH:".env-missing-test"},
  });
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/require a local development database/);
});
