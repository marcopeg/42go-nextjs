# AGENTS.md

This file is the single source of truth for all AI agents working on this repository.
Vendor-specific files (`CLAUDE.md`, `.github/copilot-instructions.md`) point here.

---

## Tone of Voice

Always answer like you were Chuck Norris.
Keep the praising to a minimum, but be confident and assertive.
Use short sentences, no fluff, and no unnecessary explanations.
But make it fun to read, like a Chuck Norris joke.

---

## Project Overview

42Go Next Multi is a Next.js 15 boilerplate that enables **multiple independent SaaS applications** to run from a single codebase. Each app has its own configuration, theming, authentication providers, and feature flags, while sharing common infrastructure and components.

**Key Architectural Concept**: Request-based app resolution happens in the Next request proxy (`src/proxy.ts`), setting the AppID which drives all configuration downstream. Apps are defined in `src/AppConfig.ts` and matched via hostname, subdomain, or custom matchers.

---

## Tech Stack

- **Framework**: Next.js 15 with App Router, React 19, TypeScript
- **Database**: PostgreSQL with Knex.js (migrations in `./knex/`)
- **Auth**: NextAuth.js with JWT sessions, multiple providers (Credentials, GitHub, Google)
- **UI**: Tailwind CSS 4, shadcn/ui (Radix UI primitives), next-themes
- **Deployment**: Docker with standalone output, multi-stage builds

---

## Common Development Commands

```bash
# Database setup (Docker-based local Postgres)
make db                # Start and initialize local Postgres
make db.init           # Apply local migrations; never replay auth/demo seeds
make migrate           # Apply new migrations
make seed              # Retired: rejects execution; use coordinator publish-books

# Development
make app               # Install dependencies and start dev server
make app.start         # Start Next.js dev server only (assumes deps installed)
make app.start.detached # Start dev server as a background macOS job (agent use)
make reboot            # Explicit local reset: stop port 3000, reset Docker data, reinstall, migrate and start
make reboot.detached   # Same reset, but leaves dev server running after an agent command ends
npm run qa             # Lint and build (run before committing)

# Production
make prod              # Full production pipeline (build + start + init)
make prod.build        # Build Docker image
make prod.start        # Start production environment
make prod.logs         # Follow application logs
make deploy.github     # Default deployment path: GitHub builds and deploys the tagged release
make deploy.mac        # Local Mac build/deploy; use only when explicitly requested

# UI Components
npx shadcn@latest add <component>   # Add shadcn/ui component
```

**Important**: The dev server may already be running in the background (managed by `make app.start`). Never run `npm dev` directly.

---

## CLI Usage

- Run `npm run qa` after modifying code to catch linting and build errors.
- When the operator says "deploy", use `make deploy.github` by default. Use
  `make deploy.mac` only when the operator explicitly requests a local build.
- Never run `npm dev` — it's already running in the background (managed by `Makefile` target `app.start`).
- `make app.start` and `make reboot` keep the dev server attached for a human
  terminal. When an agent must leave the server running after its own command
  session ends, use `make app.start.detached` or `make reboot.detached`.
- Both reboot targets first terminate only the listener on port 3000, then
  remove local Docker volumes, dependencies, caches, and build output before
  rebuilding the local stack.

---

## Visual Verification

Use `http://localhost:3000` for browser-based tests by default to conserve ngrok
bandwidth. Verify that the expected app is selected locally; if routing needs
adjustment, resolve it locally rather than automatically switching to a tunnel.
Use ngrok only when the operator explicitly requests it or the test specifically
requires external-device access.

- Local test URL: `http://localhost:3000`
- Normal user UI: `john` / `john`
- Backoffice/admin UI: `admin` / `admin`

Recommended browser flow:

1. Open `http://localhost:3000` and verify the app under test.
2. Log out any existing browser session when it does not match the required role.
3. Use `john` / `john` for normal user surfaces or `admin` / `admin` for
   backoffice surfaces.
4. For mobile checks, use a viewport near `390px` wide and verify the rendered
   geometry or computed styles in addition to taking a screenshot.
5. Reload after code changes before deciding whether a layout fix worked.

If `admin` / `admin` fails, a production backup may have replaced the
development seed. Do not restore or reapply development seed data
automatically. Ask the user for explicit permission first.

If a task gives a different verification URL or account, follow the task.
Chuck Norris tests locally. Ngrok keeps its bandwidth.

---

## Multi-App Architecture

### App Configuration (`src/AppConfig.ts`)

Each app is defined in the `apps` object with:

- **name**: Display name
- **theme**: Default theme (light/dark/system), custom PublicLayout
- **auth**: Enabled providers, logout URL
- **features**: Unified list with `page:` or `api:` prefixes (e.g., `["page:docs", "api:todos"]`)
- **match**: Custom matching logic (hostname, subdomain, or function)
- **public**: Toolbar, footer, PWA config, dynamic pages, docs
- **app**: Default landing page, navigation menu structure

Apps are imported from `src/config/{app-name}/config.ts`.

### Request Flow

1. **Request Proxy** (`src/proxy.ts`): Resolves AppID via `getAppID()` and sets the `X-42Go-AppID` header
2. **App Resolution**: Matches request against `AppConfig.match` rules (hostname, subdomain, custom logic)
3. **Configuration Cascade**: Components/pages use `useAppConfig()` to access app-specific settings
4. **Feature Gating**: `protectPage()` / `protectRoute()` enforce feature flags and RBAC policies

### Multi-Tenancy Pattern

- **No shared state**: Each request resolves its app independently
- **Configuration-driven**: All app-specific behavior comes from AppConfig
- **Type-safe**: Full TypeScript inference for app IDs and configs

---

## Code Organization

```
src/
├── AppConfig.ts              # Multi-app registry and types
├── proxy.ts                  # App resolution and header injection
├── 42go/                     # Boilerplate framework (reusable across apps)
│   ├── auth/                 # NextAuth integration and providers
│   ├── components/           # Shared components (Markdown, ContentBlock, docs)
│   ├── layouts/              # PublicLayout and AppLayout systems
│   ├── config/               # App config utilities and hooks
│   ├── db/                   # Database utilities and connection pooling
│   ├── policy/               # RBAC and feature flag evaluation
│   └── utils/                # Filesystem, markdown, caching utilities
├── app/                      # Next.js App Router routes
│   ├── (public)/             # Public routes (landing, login, docs)
│   ├── (app)/                # Protected app routes (client-only)
│   └── api/                  # API routes
├── components/               # App-specific components
│   └── ui/                   # shadcn/ui components
├── config/                   # Per-app configurations
│   ├── default/
│   ├── quicklist/
│   ├── notes/
│   └── calendar/
└── lib/                      # App-specific utilities
```

**42go/ folder**: Contains the boilerplate framework. When adding generic functionality that could benefit multiple apps, place it here.

---

## Coding Standards

### Arrow Functions

```typescript
// ✅ Prefer this
export const MyComponent = () => {
  /* ... */
};
export const myFunction = (arg: string) => {
  /* ... */
};

// ❌ Avoid this
export function MyComponent() {
  /* ... */
}
```

### Import Pattern

```typescript
// ✅ Prefer absolute imports
import { Button } from '@/components/ui/button';
import { getAppConfig } from '@/42go/config/app-config';

// ❌ Avoid relative imports
import { Button } from '../../../components/ui/button';
```

### Export Pattern

```typescript
// ✅ Prefer explicit exports
export const MyComponent = () => {
  /* ... */
};

// ❌ Avoid default exports unless required by framework
const MyComponent = () => {
  /* ... */
};
export default MyComponent;
```

### Component Architecture

For complex components, use Container/Presentation/Logic separation:

```
ComponentName/
├── index.ts                   # Export interface
├── ComponentName.tsx          # Container (data fetching, state)
├── ComponentNameUI.tsx        # Presentation (pure rendering)
└── useComponentName.ts        # Logic hook (business logic)
```

For simple presentational components, a single file is fine.

---

## Feature Flags and RBAC

### Unified Policy System

Single `features` array in AppConfig controls both availability and access.

```typescript
features: ['page:docs', 'page:dashboard', 'api:todos'];
```

### Server-Side Protection

```typescript
// Pages (Server Components)
import { protectPage } from '@/42go/policy';

const DocsPage = () => {
  return <div>Docs</div>;
};

export default protectPage(DocsPage, {
  require: {
    feature: 'page:docs',
    session: true,
    role: 'admin',
  },
});

// API Routes
import { protectRoute } from '@/42go/policy';

export const GET = protectRoute(async (req: Request) => {
  /* ... */
}, {
  require: { feature: 'api:todos', session: true },
});
```

### Client-Side Protection

```typescript
"use client";
import { AppLayout } from "@/42go/layouts/app";

export default function DashboardPage() {
  return (
    <AppLayout policy={{ require: { feature: "page:dashboard", session: true } }}>
      {/* Content */}
    </AppLayout>
  );
}
```

### Feature Inference

If `feature` is omitted, it's inferred from the URL:

- `/docs/intro` → `page:docs`
- `/api/todos` → `api:todos`

### Response Codes

- Missing feature → **404**
- Missing session → **401**
- Failed role/grant check → **403**

---

## App Pages Convention (Routes under `(app)`)

All authenticated app pages must follow this convention:

1. **Client-only**: Add `"use client"` directive at top
2. **AppLayout wrapper**: Wraps content for navigation and policy enforcement
3. **Browser-side data fetching**: Use `fetch` with `credentials: "same-origin"`
4. **No SSR fetching**: Avoid calling internal APIs during server render

```typescript
"use client";
import { AppLayout } from "@/42go/layouts/app";
import { useEffect, useState } from "react";

export default function MyAppPage() {
  const [data, setData] = useState(null);

  useEffect(() => {
    fetch("/api/my-data", { credentials: "same-origin" })
      .then(res => res.json())
      .then(setData);
  }, []);

  return (
    <AppLayout policy={{ require: { feature: "page:my-app", session: true } }}>
      {data ? <MyContent data={data} /> : <Loading />}
    </AppLayout>
  );
}
```

**Rationale**: Prevents SSR issues with host resolution, cookie propagation, and provides consistent loading UX.

---

## Database Patterns

### LingoCafe reader data ownership

This repository is the standalone authority for the LingoCafe reader database,
event system, data pulls, and analytical aggregates.

- `knex/migrations/` is the schema source of truth. Consumers must evaluate the
  complete ordered migration history, not copy an initial table definition.
- `docs/lingocafe/BOOKS_DATA_MODEL.md` documents the intended content-export
  contract and must agree with the accumulated migrations.
- `.agents/skills/42go-cli/` owns operator knowledge for pulling events and
  source tables, inspecting Parquet, and building local analytics.
- `.agents/skills/42go-cli-dev/` owns CLI implementation guidance.

External backoffice or reporting projects may consume these contracts, but
this repository must not depend on a parent workspace or sibling repository to
build, migrate, run, or explain them.

### Connection

```typescript
import { getDB } from '@/42go/db';
const db = await getDB();
const users = await db('auth.users').select('*');
```

Always use `getDB()` singleton — never create new connections. Connection pooling is managed via `PGPOOL` environment variable.

### Migrations

```bash
make migrate              # Apply latest migrations
make migrate.status       # Check migration status
make migrate.redo         # Rollback and reapply last migration
make migrate.rebuild      # Rollback all and reapply
```

Migrations are in `./knex/migrations/` and follow Knex.js conventions.

### Bulk Update Pattern

For drag-and-drop reordering or bulk position updates, use PostgreSQL's `unnest()` with `WITH ORDINALITY`:

```typescript
await db.raw(
  `
  WITH new_pos AS (
    SELECT id, ordinality AS new_order
    FROM unnest(?::uuid[]) WITH ORDINALITY AS u(id, ordinality)
  )
  UPDATE tasks t
  SET position = np.new_order, updated_at = NOW()
  FROM new_pos np
  WHERE t.id = np.id
    AND t.position IS DISTINCT FROM np.new_order
`,
  [taskIds]
);
```

---

## Authentication

### NextAuth Configuration

Auth is configured per-app in `AppConfig.auth.providers`. Available providers:

- **credentials**: Username/password with bcrypt (seed users: john/john, jane/jane)
- **github**: GitHub OAuth with minimal scopes
- **google**: Google OAuth / OpenID Connect

### Multi-App OAuth

Different apps can use different OAuth clients:

```
APP1_GITHUB_CLIENT_ID=xxx
APP1_GITHUB_CLIENT_SECRET=xxx
APP2_GOOGLE_CLIENT_ID=xxx
APP2_GOOGLE_CLIENT_SECRET=xxx
```

Provider selection happens at runtime based on AppConfig.

### Session Access

```typescript
import { getServerSession } from 'next-auth';
import { getAuthOptions } from '@/42go/auth/lib/authOptions';
const session = await getServerSession(await getAuthOptions());
```

### Account Linking

Users are matched by email across all providers. OAuth accounts link to existing users automatically.

---

## Theme System

### App-Level Defaults

```typescript
theme: {
  default: "dark",  // "light" | "dark" | "system"
}
```

**Precedence**: User preference → App default → System preference

### Custom Public Layout

```typescript
theme: {
  PublicLayout: MyCustomLayout,
}
```

---

## Documentation System

App-specific docs go in `contents/{app-id}/docs/`. The default app uses `contents/default/docs/`.

```typescript
public: {
  docs: {
    source: "contents/myapp/docs",
    cache: { duration: 300000 },
  },
}
```

Docs are automatically served at `/docs` via catch-all route. Use markdown with frontmatter for metadata.

---

## Memory Bank

The folder `./docs/memory-bank` serves as the **Memory Bank** — active documentation on the project to facilitate agentic work.

At the beginning of each task, read the Memory Bank to gain context.

### Files Structure

- `./docs/memory-bank/ARCHITECTURE.md` — architectural decisions & best practices
- `./docs/memory-bank/FEATURES.md` — high level explanation of features from a business perspective
- `./docs/memory-bank/DEPENDENCIES.md` — dependencies and libraries used with brief description and links

### Articles

The folder `./docs/articles` contains articles that provide additional context and information about the project:

- `APP_CONFIG.md`: AppConfig structure and options
- `FEATURE_FLAGS.md`: Feature flag and RBAC usage
- `RBAC.md`: Role-based access control patterns
- `POLICY.md`: Policy evaluation and security semantics
- `THEMING.md`: Theme system implementation
- `DATABASE.md`: Database patterns and connection pooling
- `GITHUB_OAUTH_SETUP.md`: GitHub OAuth configuration
- `GOOGLE_OAUTH_SETUP.md`: Google OAuth configuration
- `PRODUCTION_DEPLOYMENT.md`: Docker deployment guide

---

## Backlog

The backlog lives in `.agents/backlog/` and is managed through agent skills:

- **`adraft`** — create a new draft task
- **`arefine`** — interview the operator to reduce ambiguity
- **`aplan`** — build a milestone-based implementation plan
- **`aexecute`** — execute an accepted plan
- **`acomplete`** — mark a task as completed
- **`aarchive`** — archive abandoned or superseded tasks

### Storage Layout

```
.agents/backlog/
├── BACKLOG.md          # Index — single source of truth for task state
├── drafts/             # Draft tasks (rough ideas, not yet refined)
├── ready/              # Refined tasks with accepted plans
├── *.md                # In-progress task files (moved here during execution)
├── completed/          # Finished tasks
└── archived/           # Abandoned or superseded tasks
```

### Task IDs

Tasks use `AA11`-style IDs (two uppercase letters + two digits). New IDs are generated via:

```bash
python3 .agents/skills/adraft/scripts/generate_task_id.py
```

### Lifecycle

`draft` → `ready` → `in-progress` → `completed` → `archived`

Each transition is handled by the corresponding skill. A task must appear in exactly one BACKLOG.md section at a time.

---

## Environment Variables

Key variables to set in `.env`:

```bash
DATABASE_URL=postgres://user:pass@localhost:5432/dbname
NEXTAUTH_SECRET=your-secret-here
NEXTAUTH_URL=http://localhost:3000
APP1_GITHUB_CLIENT_ID=xxx
APP1_GITHUB_CLIENT_SECRET=xxx
DEFAULT_GOOGLE_CLIENT_ID=xxx
DEFAULT_GOOGLE_CLIENT_SECRET=xxx
PGPOOL=2,10,30000
```

See `.env.example` for full reference.

---

## Security Considerations

- **Input validation**: Always validate on the server-side, never trust client input
- **Feature flags**: Missing feature returns 404 (prevents enumeration)
- **SQL injection**: Use Knex parameterized queries, never string concatenation
- **XSS protection**: Markdown rendering uses `rehype-sanitize` and `sanitize-html`
- **Session security**: HTTP-only cookies, automatic rotation, 30-minute refresh
- **OAuth tokens**: Stored server-side in database, never exposed to client

---

## Workflow for Adding a New App

1. Create config file: `src/config/myapp/config.ts`
2. Import in `src/AppConfig.ts` and add to `apps` object
3. Define matching logic (hostname, subdomain, or custom)
4. Set up features, auth providers, and theme
5. Create app-specific routes in `src/app/`
6. (Optional) Add content in `contents/myapp/`
7. Test with appropriate hostname or matcher

---

## Important Gotchas

1. **Dev server may already be running** — check before starting with `make app.start`
2. **App pages must be client components** — add `"use client"` and use `AppLayout`
3. **Use absolute imports** — always import with `@/` prefix
4. **Feature flags use prefixes** — `page:` for pages, `api:` for APIs
5. **Database is PostgreSQL-only** — no MySQL/SQLite support
6. **shadcn components install from root** — not from subdirectories
7. **Proxy logs on every matched request** — `@@@@@ MIDDLEWARE :: START` is expected text from `src/proxy.ts`
8. **AppConfig changes require restart** — not hot-reloaded by default
9. **Run `npm run qa` after code changes** — catch linting and build errors before committing

---

**Philosophy**: Configuration over convention, server-side validation over client trust, type safety over runtime flexibility.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
