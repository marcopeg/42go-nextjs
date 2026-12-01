# Production database safety

Book content is a data-only package, applied by fixed reader-owned code in scripts/books-package.mjs. The canonical coordinator routes to app's publish-books prepare/apply program. Executable JavaScript seeds, raw SQL export, baseline seed replay and blanket publication-date updates are retired.

## Operation boundary

Only lingocafe.books and lingocafe.books_pages may be inserted/updated. No delete, truncate, schema change, profile, account, reading, completion, questionnaire, conversation, QuickList, notes or event mutation is part of publication. Missing books/pages remain present. Retained omitted pages keep identity; a position collision moves them after the selected page set. Manual deletion is a separate reviewed administration operation.

Identical reapply causes no content/timestamp updates. Null source publication dates retain existing dates. The runtime bookshelf does not use published_at as a visibility gate.

The fixed publisher validates the complete JSON package, rejects unknown fields and duplicate identities, transaction-wraps the whole package, rejects conflicting edition identity, checks unexpected book-table triggers/rules, and verifies resulting selected/retained content before commit. Application-level checks are not a replacement for database permissions.

## Environment and credentials

Development connections must resolve to a configured local host and must not equal the configured production database. Generic Knex commands are local-only; all Knex seed commands are rejected. Boot/db.init applies migrations without replaying seeds. Historical knex/seeds files remain evidence and are not a supported execution path.

Production requires .env.prod BOOKS_PUBLISH_DATABASE_URL, a dedicated restricted login matching the database identified by .env.prod DATABASE_URL. Never reuse the owner/runtime login as publisher. It needs schema USAGE and SELECT/INSERT/UPDATE on only the two book tables, no ownership/superuser/create-role/create-database/bypass-RLS, no schema CREATE, no DELETE/TRUNCATE/REFERENCES/TRIGGER, and no writes to other application tables. Provisioning a role or changing grants in production is a separately prepared, confirmed administration step; this refactor does not silently provision it.

## Backup

The publisher invokes the existing 42Go utility: 42go backup --full. It explicitly passes BACKUP_DATABASE_URL for the same production database, checks successful completion and a fresh nonempty full SQL file with complete transaction envelope, and records its local path/size/hash. It opens its database connection only afterward. Backup failures block apply.

42Go full backups are data-only, not schema dumps; preserve the migration/schema revision needed for an isolated restore. Transaction-envelope checks are not a restore test. Keep restore tests and retention evidence in the task/runbook. Remote copies are deferred to an enhancement of the same utility.

## Invocation

Use the wrapper publish-books skill. Preparation records concrete source inputs, immutable image dependencies and intended environments; it does not connect to production. Explain the plan and obtain a subsequent confirm. Required images always publish to production assets first, including for dev consumers. Reader ingestion then verifies its content and reports results.

Direct compatibility command scripts/publish-book-package.mjs accepts only a JSON package plus its reviewed SHA256, explicit dev/prod environment, confirmation and asset manifest digest. It is the coordinator's ingestion component, not a source-discovery workflow.

Never use a whole production database restore as automatic content rollback: it would overwrite new user activity. Report failures and use idempotent resume after checking the journal and source/destination drift.
