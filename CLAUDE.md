# Frau Erica — Repository

This repo has three main parts:

- **`schema/`** — the SQLite database schema (`schema.sql`). The actual
  `.db` file is never committed, only the schema. See the file's own
  comments for column-level documentation.
- **`app/`** — the React/Vite site. Has its own `CLAUDE.md` with full
  details (design system, component patterns, auth plan, phase status)
  — read that before doing any site work.
- **`api/`** — the AWS Lambda + API Gateway backend for gated content
  (Persons/Families/search) and the account lifecycle (request access,
  admin approval, login support). Has its own `CLAUDE.md` with the AWS
  architecture, IAM/testing conventions, and a full list of AWS services
  in use and why — read that before touching anything in `api/`.

## How the three parts fit together

- `schema/schema.sql` is the single source of truth for the family-tree
  data model. The real, editable `.db` file lives outside this repo (on
  the archivist's machine, in iCloud Drive) and is never committed.
- Public content (Documents, Galleries, Lexicon) is exported from that
  database to static JSON committed into `app/src/data/generated/` —
  `app/` reads it directly, no live queries, no `api/` involvement.
- **Keepers** (the cookbook, `Recipes` + its three child tables) is the
  one piece of content that is neither: it is *content*, but it is
  **gated**, so it goes through `api/` like the family tree rather than
  being exported to the committed JSON. The generated JSON ships to
  every browser out of a public repo, so a render-only gate would have
  published 54 family recipes behind a login wall that protected
  nothing.
- **Persons are exported too**, and are the one table that reaches the
  site by both routes: `persons.json` is committed and public (public
  Document and Gallery pages resolve names through it), *and* `api/`
  reads Persons live from the snapshot for gated Family pages. A change
  to a person needs both publish steps.
- Gated content (Families, search, germline, anniversaries) and
  everything account-related
  (login, request access, admin approval) goes through `api/`, which
  reads a periodically-synced read-only snapshot of the same database
  from S3 — see `api/CLAUDE.md` for exactly how that sync works.

## Updating the live site

Four different kinds of change, four different loops. The one that
catches people out is that **the Keepers cookbook does not go through
`export-data`** — see above.

1. **Public content** (documents, galleries, lexicon, photos) — edit the
   canonical database → `npm run export-data` in `app/` → review the
   generated-JSON diff → `npm run ci` → commit **straight to `main`**
   and push → deploy `app/` with `hosting/deploy-app.sh`.
   Edits staged on the site (Tag texts, Tag photos, and the text editor)
   take this loop too, via `npm run apply-edits` in `app/`
   (`scripts/reviewEdits.ts`) in place of the hand edit — it applies
   them, exports, and pushes the snapshot. `npm run review-edits` alone
   reports what's waiting and writes nothing. A **family blurb** edit is
   the exception: Family pages are gated, so its snapshot push is the
   whole publish, and the export shows no diff.
2. **Cookbook content** — edit the canonical database (or re-run
   `npm run import-keepers` for a bulk reimport) → run
   `~/scripts/frau-erica-backup.sh`, which pushes the snapshot `api/`
   reads. **No export, no commit, no frontend deploy**: the data reaches
   the site through the API, so the snapshot push *is* the publish step.
3. **Frontend code** — edit → `npm run ci` → commit on a branch → PR →
   merge → `hosting/deploy-app.sh` from `main`.
4. **API code** — edit → `npm run ci` in `api/` → `sam build && sam deploy`.

**Content goes straight to `main`; code goes through a PR** (decided
2026-11-29). A commit whose only changes are under
`app/src/data/generated/` — staged edits, photo tags, archive fixes
already reviewed in the apply step — is pushed to `main` directly, with
no PR, once `npm run ci` passes. Anything else in the commit (pages,
scripts, `api/`, docs, the schema) means a branch and a PR for the user
to merge. `main`'s protection still requires a PR for everyone but the
repo admin, whose bypass makes the direct push possible.

A schema change to the canonical database needs a **migration**, not
`schema.sql` — that file rebuilds from scratch and would drop
everything. Write the migration by extracting the new statements
verbatim from `schema.sql` so the two cannot drift, take a
`sqlite3 db ".backup 'copy.db'"` first, and rehearse it on that copy
before touching the real file.

## Schema conventions, if touching schema.sql

- SQLite only. `PRAGMA foreign_keys = ON` is required at the top of the
  file for FK enforcement to work.
- Relationships (siblings, grandparents, children) are derived via
  queries wherever possible, not stored redundantly.
- Any column with a known fixed set of values uses a CHECK constraint.
- Add safety triggers for common data-entry mistakes where practical
  (see `check_parent_birth_order` for the existing pattern).
- Schema changes go through a PR — a GitHub Actions workflow
  (`.github/workflows/validate-schema.yml`) validates the schema
  actually builds before merge is allowed.
