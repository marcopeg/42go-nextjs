# LingoCafe books publication contract

The reader owns schema and fixed ingestion. An external source adapter owns normalization into a versioned JSON book package. Never execute generated JavaScript or SQL as book publication.

## Schema authority

The accumulated ordered migrations in knex/migrations are authoritative. The relevant creation is 20260427150000_lingocafe_schema.js and completion separation is 20260729160000_lingocafe_book_completion.js. Questionnaire migrations reference pages but do not transfer questionnaire ownership to the books publisher.

lingocafe.books columns: id (text PK), project, lang, level, title, description, author (non-null text), tags (text[]), info (jsonb), nullable published_at timestamp, created_at/updated_at timestamps.

lingocafe.books_pages: book_id, id (composite PK), position (integer, unique within book), kind, nullable prefix/summary/content, title. Parent book FK cascades on deletion.

Protected books_progress references users, books, and the composite book/page identity. Page/book deletion cascades reading state. Protected books_completed references users/books and stores explicit completion independently from scroll progress. These existing constraints explain why normal publication must never delete content.

## Package v1

Canonical executable validator: scripts/books-package.mjs, validatePackage.
Envelope: version = lingocafe-books/v1; books = nonempty array.
Book fields, exactly: id, project, lang, level, title, description, author, tags, info, publishedAt, pages.
Page fields, exactly: id, position, kind, prefix, title, summary, content.
No SQL, questionnaire payload, callbacks, unknown fields, duplicate identities or empty page sets are accepted.

Identity is durable: book id + project/lang/level must agree with existing records; a different id for an already stored edition is rejected. Page ids are durable within each book. URL-safe Unicode letters/digits and hyphens are accepted for book ids.

## Apply semantics

Validate the whole package before writes. In one transaction, acquire the publication lock, validate role/schema assumptions, read current content and plan all changes. Fixed parameterized statements may INSERT/UPDATE only books/books_pages.

Only actual metadata/content changes are written. Null publishedAt means preserve an existing date; it never clears one. Unchanged books do not churn updated_at. Pages whose positions change temporarily move below the existing minimum before their final positions, respecting immediate unique constraints.

Never delete books/pages absent from the package. Retain omitted pages, including saved-reader references. If an omitted page's old position conflicts with a requested page, place it after the current range and report it. All page IDs remain attached to the same book. Manual deletion is separate and never part of publication.

Reject unexpected user triggers/rules on book tables. Verify resulting metadata and the complete selected-plus-retained page set before commit; report content digests afterward. A restricted publisher role must have no deletion privileges, ownership or writes to protected application tables.

## Media and runtime

Plain reader artwork only: the reader renders title, author and badges itself. Retail/KDP composited covers are not reader artwork. info.cover_url and Markdown image references produced by the coordinator point to verified content-addressed files on https://assets.lingocafe.app/books/. Images always deploy to production assets before either dev or prod consumers. Old fallback project/reader URLs remain supported by the runtime for historical records.

Current bookshelf reads all language-matching book rows without a published_at visibility filter. Do not interpret null dates as hidden books. Profiles, consent, progress, completion, events and questionnaire learner state are owned exclusively by their runtime features.

## Entrypoints and verification

scripts/publish-book-package.mjs is the fixed ingestion CLI. The app-owned coordinator prepares the package and deploys assets first; production ingestion requires the existing 42go backup --full before database access and a dedicated restricted BOOKS_PUBLISH_DATABASE_URL. See docs/articles/PRODUCTION_DATABASE_SAFETY.md.

Generic Knex seed execution and old production seed routes are retired. Migrations/schema changes are separate administration work. Tests/books-package.test.mjs exercises unchanged reapply, retained pages, ordering, permission rejection, rollback and byte-for-byte preservation of representative user data in a disposable local database.
