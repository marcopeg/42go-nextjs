import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import dotenv from "dotenv";
import { Client } from "pg";
import { applyBookPackage, assertLocalDatabase, databaseIdentity, digest, readBookState, validatePackage } from "./books-package.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hashFile = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const fail = (message) => { throw new Error(message); };
export const loadPublishConnection = (environment) => {
  if (!["dev","prod"].includes(environment)) fail("Choose --environment dev or prod");
  const config = dotenv.parse(readFileSync(resolve(root, environment === "prod" ? ".env.prod" : ".env")));
  const url = environment === "prod" ? config.BOOKS_PUBLISH_DATABASE_URL : config.DATABASE_URL;
  if (!url) fail(environment === "prod" ? ".env.prod needs a dedicated BOOKS_PUBLISH_DATABASE_URL" : ".env needs DATABASE_URL");
  if (environment === "dev") {
    assertLocalDatabase(url);
    if (existsSync(resolve(root, ".env.prod"))) {
      const production = dotenv.parse(readFileSync(resolve(root, ".env.prod")));
      for (const productionUrl of [production.DATABASE_URL, production.BOOKS_PUBLISH_DATABASE_URL].filter(Boolean)) {
        if (databaseIdentity(url) === databaseIdentity(productionUrl)) fail("Development connection matches production");
      }
    }
  } else {
    if (!config.DATABASE_URL || databaseIdentity(url) !== databaseIdentity(config.DATABASE_URL)) fail("Publisher connection must identify the configured production database");
    if (config.BACKUP_DATABASE_URL && databaseIdentity(config.BACKUP_DATABASE_URL) !== databaseIdentity(url)) fail("Backup source must identify the same production database");
    if (["localhost","127.0.0.1","db","[::1]"].includes(new URL(url).hostname)) fail("Production connection unexpectedly targets a local database");
  }
  return {url, identity:databaseIdentity(url), fingerprint:digest(databaseIdentity(url)), config};
};

export const fullBackup = (connection, {run = execFileSync, directory = resolve(root, ".local/42go-backups")} = {}) => {
  const before = new Set(existsSync(directory) ? readdirSync(directory) : []);
  const started = Date.now();
  // 42Go owns all dump logic. Explicit source prevents .env defaults backing up
  // a different database. No production publisher connection has opened yet.
  try { run("42go", ["backup", "--full"], {
    cwd:root, encoding:"utf8", stdio:"pipe",
    env:{...process.env, BACKUP_DATABASE_URL:connection},
  }); } catch { fail("42Go full backup failed; production apply is blocked"); }
  const created = readdirSync(directory).filter((name) => !before.has(name) && /^\d{8}T\d{6}Z\.dump\.full\.sql$/.test(name));
  const files = created.map((name) => resolve(directory,name)).filter((file) => statSync(file).mtimeMs >= started - 1500 && statSync(file).size > 0);
  if (files.length !== 1) fail("42Go backup did not produce one fresh full SQL artifact");
  const file = files[0];
  const contents = readFileSync(file,"utf8");
  if (!/BEGIN\s*;/.test(contents) || !/COMMIT\s*;\s*$/.test(contents)) fail("42Go full backup is incomplete");
  return {file:relative(root,file), bytes:statSync(file).size, sha256:hashFile(file), verification:"42Go completed; SQL transaction envelope verified (not a restore test)"};
};

export const runBookPublication = async ({packagePath, environment, packageHash, confirmation, assetsVerified, expectedStateDigest, backupRunner} = {}) => {
  const file = realpathSync(packagePath);
  const bytes = readFileSync(file);
  const payload = validatePackage(JSON.parse(bytes.toString("utf8")));
  const packageDigest = createHash("sha256").update(bytes).digest("hex");
  if (!packageHash || packageHash !== packageDigest) fail("A matching prepared --sha256 is required");
  if (confirmation !== "confirm") fail("Explain the prepared actions and obtain confirm before apply");
  // Caller must verify every referenced asset; this gate also disallows the old
  // stand-alone seed workflow. The coordinator supplies the verified manifest digest.
  if (!/^[a-f0-9]{64}$/.test(assetsVerified || "")) fail("Verified asset manifest digest is required");
  // Verify references at the consumer boundary too; a caller-supplied digest is
  // evidence identity, not proof that images are actually available.
  const urls = new Set();
  for (const book of payload.books) {
    if (typeof book.info.cover_url !== "string") fail("Every book requires immutable plain cover artwork");
    urls.add(book.info.cover_url);
    for (const page of book.pages) {
      if (!page.content) continue;
      for (const match of page.content.matchAll(/!\[[^\]]*\]\(([^\s)]+)\)/g)) urls.add(match[1]);
    }
  }
  const pending = [...urls];
  await Promise.all(Array.from({length:Math.min(8,pending.length)}, async () => {
    while(pending.length) {
      const url = pending.pop();
      const match = /^https:\/\/assets\.lingocafe\.app\/books\/([a-f0-9]{64})\.(?:png|jpe?g|webp|avif|svg|gif)$/.exec(url);
      if(!match) fail("Only immutable production book-image references are accepted");
      let response;
      let hash;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          response = await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{"accept-encoding":"identity"}});
          if (response.ok) {
            hash = createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex");
            if (hash === match[1]) break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
      if(!response?.ok || hash !== match[1]) fail("Book image byte verification failed: " + url + " (status: " + (response?.status ?? "no-response") + ")");
    }
  }));
  const connection = loadPublishConnection(environment);
  let backup = null;
  if (environment === "prod") backup = fullBackup(connection.config.BACKUP_DATABASE_URL || connection.config.DATABASE_URL, {run:backupRunner});
  const client = new Client({connectionString:connection.url});
  await client.connect();
  try {
    const actual = (await client.query("SELECT current_database() AS name")).rows[0].name;
    if (actual !== decodeURIComponent(new URL(connection.url).pathname.slice(1))) fail("Connected database identity mismatch");
    const result = await applyBookPackage(client,payload,{restrictedRole:environment === "prod",expectedStateDigest});
    const verified = digest(await readBookState(client,payload.books.map((book) => book.id)));
    if (verified !== result.afterDigest) fail("Post-commit content verification changed; inspect concurrent publisher");
    return {environment, databaseFingerprint:connection.fingerprint, packageDigest, assetsManifest:assetsVerified, backup, ...result, verified:true};
  } finally { await client.end(); }
};
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {values} = parseArgs({options:{
    package:{type:"string"}, environment:{type:"string"}, sha256:{type:"string"},
    confirm:{type:"string"}, "assets-verified":{type:"string"}, "expected-state":{type:"string"},
    report:{type:"string"}, help:{type:"boolean"},
  }});
  if (values.help) console.log("Fixed books-only ingestion. --package FILE --environment dev|prod --sha256 HASH --assets-verified HASH --confirm confirm [--expected-state HASH] [--report FILE]. Production first calls 42go backup --full; requires a dedicated restricted publisher role. Called by the coordinator after full asset verification. No executable seeds accepted.");
  else {
    runBookPublication({packagePath:values.package, environment:values.environment, packageHash:values.sha256, confirmation:values.confirm, assetsVerified:values["assets-verified"], expectedStateDigest:values["expected-state"]})
      .then((result) => {
        if (values.report) writeFileSync(values.report,JSON.stringify(result,null,2)+"\n",{mode:0o600});
        console.log(JSON.stringify(result,null,2));
      }).catch(() => {console.error("Book publication failed; inspect validation, publisher-role configuration and protected local logs. No credentials are printed."); process.exitCode=1;});
  }
}
