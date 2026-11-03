import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import { BOOK_PACKAGE_VERSION, applyBookPackage, assertLocalDatabase, canonicalJson, databaseIdentity, digest, planBookChanges, validatePackage } from "../scripts/books-package.mjs";

const page = (id, position, content="Text") => ({id,position,kind:"chapter",prefix:null,title:id,summary:null,content});
const book = () => ({id:"example-en-a2",project:"example",lang:"en",level:"a2",title:"Example",description:"Description",author:"LingoCafe",tags:[],info:{},publishedAt:null,pages:[page("p1",1),page("p2",2)]});
const pack = () => ({version:BOOK_PACKAGE_VERSION,books:[book()]});

test("strict data-only package rejects unknown fields, duplicates and empty inventories", () => {
  validatePackage(pack());
  for (const payload of [
    {...pack(),sql:"SELECT 1"}, {...pack(),books:[]},
    {...pack(),books:[{...book(),questionnaireSql:"SQL"}]},
    {...pack(),books:[book(),book()]},
    {...pack(),books:[{...book(),pages:[page("p1",1),page("p1",2)]}]},
    {...pack(),books:[{...book(),pages:[page("p1",1),page("p2",1)]}]},
  ]) assert.throws(() => validatePackage(payload), /blocked/);
});
test("canonical digest ignores object key order but not data", () => {
  assert.equal(digest({b:2,a:1}),digest({a:1,b:2}));
  assert.notEqual(digest({a:1}),digest({a:2}));
  assert.equal(canonicalJson({b:[{z:1,a:2}]}),'{"b":[{"a":2,"z":1}]}');
});
test("remote credentials cannot masquerade as development through an env filename", () => {
  assertLocalDatabase("postgres://a:b@127.0.0.1/test");
  assert.throws(() => assertLocalDatabase("postgres://a:b@production.invalid/test"), /local/);
  assert.equal(databaseIdentity("postgres://a:b@example-pooler.invalid/x"),databaseIdentity("postgres://c:d@example.invalid/x"));
});
test("planning preserves stale pages and publication dates; identical reapply has no writes", () => {
  const b=book(); const {pages,...stored}=b;
  stored.publishedAt="2026-10-26T12:00:00.000Z";
  const noOp=planBookChanges(b,stored,pages);
  assert.equal(noOp.metadataChanged,false);
  assert.equal(noOp.changedPages.length,0);
  assert.throws(()=>planBookChanges({...b,pages:[page("new",1)]},stored,pages),/identities changed/);
  const changed=planBookChanges({...b,pages:[page("p2",1),page("new",2)]},stored,pages);
  assert.deepEqual(changed.retainedPages,["p1"]);
  assert.equal(changed.pages.length,3);
  assert.equal(new Set(changed.pages.map((p)=>p.position)).size,3);
  assert.throws(()=>planBookChanges({...b,project:"other"},stored,pages),/identity/);
});

test("legacy page identities (sec_ to part_ and sec_XX-ch_YY to ch_YY) map seamlessly without duplication", () => {
  const b = book();
  const storedPages = [page("part_01", 1), page("part_01-ch_01", 2)];
  const incoming = { ...b, pages: [page("sec_01", 1), page("sec_01-ch_01", 2, "New Content")] };
  const planned = planBookChanges(incoming, b, storedPages);
  assert.equal(planned.retainedPages.length, 0);
  assert.equal(planned.pages.length, 2);
  assert.equal(planned.pages[0].id, "part_01");
  assert.equal(planned.pages[1].id, "part_01-ch_01");
  assert.equal(planned.pages[1].content, "New Content");

  const storedChPages = [page("ch_01", 1)];
  const incomingCh = { ...b, pages: [page("sec_01-ch_01", 1, "Ch Content")] };
  const plannedCh = planBookChanges(incomingCh, b, storedChPages);
  assert.equal(plannedCh.retainedPages.length, 0);
  assert.equal(plannedCh.pages[0].id, "ch_01");

  const storedPrefixed = [page("part_01", 1), page("part_01-ch01-slug", 2)];
  const incomingPrefixed = { ...b, pages: [page("part-1", 1), page("part-1-part_01-ch01-slug", 2, "Prefixed Content")] };
  const plannedPrefixed = planBookChanges(incomingPrefixed, b, storedPrefixed);
  assert.equal(plannedPrefixed.retainedPages.length, 0);
  assert.equal(plannedPrefixed.pages[0].id, "part_01");
  assert.equal(plannedPrefixed.pages[1].id, "part_01-ch01-slug");
  assert.equal(plannedPrefixed.pages[1].content, "Prefixed Content");
});

test("real PostgreSQL: restricted upserts preserve accounts, progress, completion and QuickList; failures roll back", {skip:!process.env.BOOKS_TEST_DATABASE_URL}, async () => {
  const url=process.env.BOOKS_TEST_DATABASE_URL;
  assertLocalDatabase(url);
  assert.match(new URL(url).pathname,/^\/ys93_publish_test_[a-z0-9_]+$/);
  const db=new Client({connectionString:url});
  await db.connect();
  try {
    await db.query("CREATE SCHEMA lingocafe; CREATE SCHEMA auth; CREATE SCHEMA quicklist");
    await db.query("CREATE TABLE auth.users(id text PRIMARY KEY, profile jsonb DEFAULT '{}'::jsonb)");
    await db.query("CREATE TABLE quicklist.tasks(id text PRIMARY KEY,user_id text REFERENCES auth.users(id) ON DELETE CASCADE)");
    await db.query("CREATE TABLE lingocafe.books(id text PRIMARY KEY,project text NOT NULL,lang text NOT NULL,level text NOT NULL,title text NOT NULL,description text NOT NULL,author text NOT NULL,tags text[] NOT NULL,info jsonb NOT NULL,published_at timestamp,created_at timestamp DEFAULT now(),updated_at timestamp DEFAULT now())");
    await db.query("CREATE TABLE lingocafe.books_pages(book_id text REFERENCES lingocafe.books(id) ON DELETE CASCADE,id text,position integer NOT NULL,kind text,prefix text,title text,summary text,content text,PRIMARY KEY(book_id,id),UNIQUE(book_id,position))");
    await db.query("CREATE TABLE lingocafe.books_progress(user_id text REFERENCES auth.users(id) ON DELETE CASCADE,book_id text,page_id text,progress_bps int,PRIMARY KEY(user_id,book_id),FOREIGN KEY(book_id,page_id) REFERENCES lingocafe.books_pages(book_id,id) ON DELETE CASCADE)");
    await db.query("CREATE TABLE lingocafe.books_completed(user_id text REFERENCES auth.users(id),book_id text REFERENCES lingocafe.books(id) ON DELETE CASCADE,completed_at timestamp DEFAULT now(),PRIMARY KEY(user_id,book_id))");
    // Unique test role avoids modifying existing app/publisher roles.
    const role="ys93_"+Date.now();
    await db.query('CREATE ROLE "'+role+'" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT');
    await db.query('GRANT USAGE ON SCHEMA lingocafe TO "'+role+'"');
    await db.query('GRANT SELECT,INSERT,UPDATE ON lingocafe.books,lingocafe.books_pages TO "'+role+'"');
    await db.query('SET ROLE "'+role+'"');
    const first=await applyBookPackage(db,pack());
    assert.equal(first.insertedBooks,1); assert.equal(first.insertedPages,2);
    await db.query("RESET ROLE");
    await db.query("INSERT INTO auth.users(id,profile) VALUES('user','{\"lang\":\"sv\"}'); INSERT INTO quicklist.tasks VALUES('task','user'); INSERT INTO lingocafe.books_progress VALUES('user','example-en-a2','p1',4321); INSERT INTO lingocafe.books_completed(user_id,book_id) VALUES('user','example-en-a2')");
    const snapshot=async()=> (await db.query("SELECT jsonb_build_object('users',(SELECT jsonb_agg(t) FROM auth.users t),'tasks',(SELECT jsonb_agg(t) FROM quicklist.tasks t),'progress',(SELECT jsonb_agg(t) FROM lingocafe.books_progress t),'completed',(SELECT jsonb_agg(t) FROM lingocafe.books_completed t)) AS state")).rows[0].state;
    const protectedBefore=await snapshot();
    const timestamp=(await db.query("SELECT updated_at::text AS value FROM lingocafe.books")).rows[0].value;
    await db.query('SET ROLE "'+role+'"');
    const repeated=await applyBookPackage(db,pack());
    assert.equal(repeated.updatedBooks,0); assert.equal(repeated.updatedPages,0);
    const modified=pack(); modified.books[0].pages=[page("p2",1,"Updated"),page("p3",2)];
    const changed=await applyBookPackage(db,modified);
    assert.equal(changed.updatedBooks,0);
    assert.deepEqual(changed.retainedPages,[{bookId:"example-en-a2",id:"p1"}]);
    await assert.rejects(()=>db.query("DELETE FROM lingocafe.books"),/permission denied/);
    await assert.rejects(()=>db.query("UPDATE auth.users SET profile='{}'"),/permission denied/);
    await assert.rejects(()=>applyBookPackage(db,modified,{expectedStateDigest:"stale"}),/changed since/);
    // Fixed verifier must roll back before any earlier changes become durable.
    const invalid=pack(); invalid.books[0].project="wrong";
    await assert.rejects(()=>applyBookPackage(db,invalid),/identity/);
    await db.query("RESET ROLE");
    assert.deepEqual(await snapshot(),protectedBefore);
    assert.equal((await db.query("SELECT updated_at::text AS value FROM lingocafe.books")).rows[0].value,timestamp);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM lingocafe.books_pages")).rows[0].n,3);
    assert.equal((await db.query("SELECT content FROM lingocafe.books_pages WHERE id='p2'")).rows[0].content,"Updated");
  } finally {await db.end();}
});
