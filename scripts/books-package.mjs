import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

export const BOOK_PACKAGE_VERSION = "lingocafe-books/v1";
const reject = (message) => { throw new Error("Book publication blocked: " + message); };
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const canonicalJson = (value) => JSON.stringify(
  Array.isArray(value) ? value.map((item) => JSON.parse(canonicalJson(item))) :
    record(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, JSON.parse(canonicalJson(value[key]))])) : value
);
export const digest = (value) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const exactKeys = (value, keys, label) => {
  if (!record(value) || Object.keys(value).sort().join(",") !== keys.split(",").sort().join(",")) reject(label + " has unexpected or missing fields");
};
const text = (value, label) => {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) reject(label + " must be nonempty text");
};
const optionalText = (value, label) => { if (value !== null) text(value, label); };
const BOOK_KEYS = "id,project,lang,level,title,description,author,tags,info,publishedAt,pages";
const PAGE_KEYS = "id,position,kind,prefix,title,summary,content";
export const validatePackage = (payload) => {
  exactKeys(payload, "version,books", "package");
  if (payload.version !== BOOK_PACKAGE_VERSION || !Array.isArray(payload.books) || payload.books.length === 0) reject("expected a nonempty v1 package");
  const ids = new Set(); const editions = new Set();
  for (const book of payload.books) {
    exactKeys(book, BOOK_KEYS, "book");
    for (const key of ["id", "project", "lang", "level", "title", "description", "author"]) text(book[key], key);
    if (!/^[\p{L}\p{N}][\p{L}\p{N}-]*$/u.test(book.id) || !/^[a-z0-9][a-z0-9-]*$/.test(book.project)) reject("invalid book identity");
    if (!/^[a-z]{2,3}$/.test(book.lang) || !/^[abc][12]\+?$/.test(book.level)) reject("invalid language/level");
    const edition = [book.project, book.lang, book.level].join("/");
    if (ids.has(book.id) || editions.has(edition)) reject("duplicate book or edition identity");
    ids.add(book.id); editions.add(edition);
    if (!Array.isArray(book.tags) || book.tags.some((tag) => typeof tag !== "string") || !record(book.info)) reject("invalid tags/info");
    if (canonicalJson(JSON.parse(JSON.stringify(book.info))) !== canonicalJson(book.info)) reject("info must be JSON");
    if (book.publishedAt !== null && (typeof book.publishedAt !== "string" || !Number.isFinite(Date.parse(book.publishedAt)))) reject("invalid publication timestamp");
    if (!Array.isArray(book.pages) || book.pages.length === 0) reject("book has no pages");
    const pages = new Set(); const positions = new Set();
    for (const page of book.pages) {
      exactKeys(page, PAGE_KEYS, "page");
      for (const key of ["id", "kind", "title"]) text(page[key], "page." + key);
      for (const key of ["prefix", "summary", "content"]) optionalText(page[key], "page." + key);
      if (!Number.isSafeInteger(page.position) || page.position < 1 || page.position > 1_000_000) reject("invalid page position");
      if (pages.has(page.id) || positions.has(page.position)) reject("duplicate page identity/position");
      pages.add(page.id); positions.add(page.position);
    }
  }
  return payload;
};
export const databaseIdentity = (connection) => {
  const url = new URL(connection);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) reject("PostgreSQL is required");
  return [url.hostname.toLowerCase().replace(/-pooler(?=\.)/, ""), url.port || "5432", decodeURIComponent(url.pathname.slice(1))].join("/");
};
export const assertLocalDatabase = (connection) => {
  const url = new URL(connection);
  if (!["localhost", "127.0.0.1", "[::1]", "::1", "db"].includes(url.hostname.toLowerCase())) reject("development database must be local; remote credentials cannot be used for development");
};
export const assertPublisherRole = async (client) => {
  const role = (await client.query("SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = current_user")).rows[0];
  if (!role || Object.values(role).some(Boolean)) reject("a restricted publisher role is required");
  const unsafe = await client.query(
    "SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace " +
    "WHERE c.relkind IN ('r','p') AND n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' " +
    "AND (pg_has_role(c.relowner, 'USAGE') OR has_table_privilege(c.oid, 'DELETE,TRUNCATE,REFERENCES,TRIGGER') " +
    "OR ((n.nspname <> 'lingocafe' OR c.relname NOT IN ('books','books_pages')) AND has_table_privilege(c.oid, 'INSERT,UPDATE')))"
  );
  if (unsafe.rowCount) reject("publisher role owns tables or can mutate protected data");
  const schemas = await client.query("SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND has_schema_privilege(oid,'CREATE')");
  if (schemas.rowCount) reject("publisher role must not create schema objects");
  for (const table of ["books", "books_pages"]) {
    const allowed = await client.query("SELECT has_table_privilege($1,'SELECT') AND has_table_privilege($1,'INSERT') AND has_table_privilege($1,'UPDATE') AS allowed", ["lingocafe." + table]);
    if (!allowed.rows[0]?.allowed) reject("publisher role needs SELECT/INSERT/UPDATE on book tables");
  }
};
const normalizedDate = (date) => date === null ? null : new Date(date).toISOString();
const mapBook = (row) => ({
  id: row.id, project: row.project, lang: row.lang, level: row.level,
  title: row.title, description: row.description, author: row.author,
  tags: row.tags, info: row.info, publishedAt: normalizedDate(row.published_at),
});
const mapPage = (row) => Object.fromEntries(PAGE_KEYS.split(",").map((key) => [key, row[key]]));
export const planBookChanges = (book, storedBook, storedPages) => {
  if (storedBook && ["project", "lang", "level"].some((key) => storedBook[key] !== book[key])) reject("existing book identity does not match " + book.id);
  const { pages: rawPages, ...metadata } = book;
  metadata.publishedAt = book.publishedAt === null ? storedBook?.publishedAt ?? null : normalizedDate(book.publishedAt);
  const oldById = new Map(storedPages.map((page) => [page.id, page]));
  const resolveLegacyId = (reqId) => {
    if (oldById.has(reqId)) return reqId;
    const partCandidate = reqId.replace(/^sec_/, "part_");
    if (oldById.has(partCandidate)) return partCandidate;
    const chMatch = reqId.match(/^sec_\d+-(ch_\d+)$/);
    if (chMatch && oldById.has(chMatch[1])) return chMatch[1];
    const strippedPrefix = reqId.replace(/^part-\d+-/, "");
    if (oldById.has(strippedPrefix)) return strippedPrefix;
    const normalizedPart = reqId.replace(/^part-(\d+)$/, (_, n) => "part_" + n.padStart(2, "0"));
    if (oldById.has(normalizedPart)) return normalizedPart;
    return reqId;
  };
  const pages = rawPages.map((page) => ({ ...page, id: resolveLegacyId(page.id) }));
  const requestedIds = new Set(pages.map((page) => page.id));
  if (storedPages.length && !storedPages.some((page) => requestedIds.has(page.id))) reject("all page identities changed for " + book.id + "; prepare an explicit source identity mapping instead of duplicating the book");
  const retained = storedPages.filter((page) => !requestedIds.has(page.id));
  const occupied = new Set(pages.map((page) => page.position));
  let next = Math.max(0, ...pages.map((page) => page.position), ...storedPages.map((page) => page.position)) + 1;
  const finalPages = pages.map((page) => ({ ...page }));
  for (const page of retained) {
    const position = occupied.has(page.position) ? next++ : page.position;
    if (position > 2_147_000_000) reject("page order exceeds database range");
    occupied.add(position);
    finalPages.push({ ...page, position });
  }
  const changed = finalPages.filter((page) => !isDeepStrictEqual(page, oldById.get(page.id)));
  return {
    metadata, metadataChanged: !isDeepStrictEqual(metadata, storedBook),
    pages: finalPages, changedPages: changed,
    movedPages: changed.filter((page) => oldById.has(page.id) && oldById.get(page.id).position !== page.position),
    retainedPages: retained.map((page) => page.id),
  };
};
export const readBookState = async (client, ids) => {
  const books = await client.query("SELECT * FROM lingocafe.books WHERE id=ANY($1::text[]) ORDER BY id", [ids]);
  const pages = await client.query("SELECT * FROM lingocafe.books_pages WHERE book_id=ANY($1::text[]) ORDER BY book_id,id", [ids]);
  return {
    books: books.rows.map(mapBook),
    pages: pages.rows.map((row) => ({ bookId: row.book_id, ...mapPage(row) })),
  };
};
export const applyBookPackage = async (client, payload, { restrictedRole = true, expectedStateDigest } = {}) => {
  validatePackage(payload);
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout='10s'");
    await client.query("SET LOCAL statement_timeout='120s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('lingocafe-book-publication-v1'))");
    if (restrictedRole) await assertPublisherRole(client);
    await client.query("LOCK TABLE lingocafe.books, lingocafe.books_pages IN SHARE ROW EXCLUSIVE MODE");
    const triggers = await client.query("SELECT tgname FROM pg_trigger WHERE tgrelid IN ('lingocafe.books'::regclass,'lingocafe.books_pages'::regclass) AND NOT tgisinternal AND tgenabled <> 'D'");
    const rules = await client.query("SELECT rulename FROM pg_rewrite WHERE ev_class IN ('lingocafe.books'::regclass,'lingocafe.books_pages'::regclass) AND rulename <> '_RETURN'");
    if (triggers.rowCount || rules.rowCount) reject("unexpected book-table triggers/rules require review");
    const ids = payload.books.map((book) => book.id);
    const catalog = await client.query("SELECT id,project,lang,level FROM lingocafe.books");
    for (const book of payload.books) {
      if (catalog.rows.some((row) => row.id !== book.id && row.project === book.project && row.lang === book.lang && row.level === book.level)) reject("edition already exists under another book ID: " + book.project + "/" + book.lang + "/" + book.level);
    }
    const before = await readBookState(client, ids);
    if (expectedStateDigest && digest(before) !== expectedStateDigest) reject("destination content changed since preparation");
    const changes = payload.books.map((book) => ({
      id: book.id,
      ...planBookChanges(book, before.books.find((row) => row.id === book.id), before.pages.filter((row) => row.bookId === book.id).map(({ bookId: _bookId, ...page }) => page)),
    }));
    const summary = { insertedBooks: 0, updatedBooks: 0, insertedPages: 0, updatedPages: 0, retainedPages: [] };
    for (const change of changes) {
      const b = change.metadata;
      if (change.metadataChanged) {
        await client.query(
          "INSERT INTO lingocafe.books(id,project,lang,level,title,description,author,tags,info,published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) " +
          "ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,author=EXCLUDED.author," +
          "tags=EXCLUDED.tags,info=EXCLUDED.info,published_at=EXCLUDED.published_at,updated_at=now()",
          [b.id,b.project,b.lang,b.level,b.title,b.description,b.author,b.tags,JSON.stringify(b.info),b.publishedAt]
        );
        summary[before.books.some((book) => book.id === b.id) ? "updatedBooks" : "insertedBooks"]++;
      }
      const oldPages = before.pages.filter((page) => page.bookId === b.id);
      let temporaryPosition = Math.min(0, ...oldPages.map((page) => page.position)) - 1;
      if (temporaryPosition - change.movedPages.length < -2_147_000_000) reject("temporary page order exceeds database range");
      for (const page of change.movedPages) {
        await client.query("UPDATE lingocafe.books_pages SET position=$3 WHERE book_id=$1 AND id=$2", [b.id,page.id,temporaryPosition--]);
      }
      for (const page of change.changedPages) {
        await client.query(
          "INSERT INTO lingocafe.books_pages(book_id,id,position,kind,prefix,title,summary,content) VALUES($1,$2,$3,$4,$5,$6,$7,$8) " +
          "ON CONFLICT(book_id,id) DO UPDATE SET position=EXCLUDED.position,kind=EXCLUDED.kind,prefix=EXCLUDED.prefix," +
          "title=EXCLUDED.title,summary=EXCLUDED.summary,content=EXCLUDED.content",
          [b.id,page.id,page.position,page.kind,page.prefix,page.title,page.summary,page.content]
        );
        summary[oldPages.some((old) => old.id === page.id) ? "updatedPages" : "insertedPages"]++;
      }
      summary.retainedPages.push(...change.retainedPages.map((id) => ({bookId:b.id,id})));
    }
    const after = await readBookState(client, ids);
    for (const change of changes) {
      if (!isDeepStrictEqual(after.books.find((book) => book.id === change.id), change.metadata)) reject("book verification failed");
      const actual = after.pages.filter((page) => page.bookId === change.id).map(({bookId: _bookId, ...page}) => page).sort((a,b) => a.id.localeCompare(b.id));
      const expected = [...change.pages].sort((a,b) => a.id.localeCompare(b.id));
      if (!isDeepStrictEqual(actual, expected)) reject("page verification failed");
    }
    await client.query("COMMIT");
    return {...summary, beforeDigest:digest(before), afterDigest:digest(after)};
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};
