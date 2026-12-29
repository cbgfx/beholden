# Beholden architecture

This document explains how Beholden fits together: what runs where, which part owns which data, and
the rules a change has to respect. It is for developers who are new to the code. For installation,
configuration and deployment, see the [README](../README.md).

## Overview

Beholden is one Node.js server, one SQLite database and two React apps:

- **`web-dm`**, the DM app: campaigns, encounters, combat, the Binder and administration.
- **`web-player`**, the player app: character creation, the character sheet and the party view.

Both apps talk to the same HTTP API and listen on the same WebSocket.

```mermaid
flowchart LR
  DM["web-dm<br/>served at /"] -->|"HTTP /api"| API
  PL["web-player<br/>served at /player/"] -->|"HTTP /api"| API
  subgraph Server["server (one Node process)"]
    API["Express routes"] --> SVC["Services"]
    SVC --> DB[("SQLite<br/>beholden.db")]
    API --> BC["Broadcaster"]
    API --> IMG["Image folders"]
  end
  BC -->|"WebSocket /ws"| DM
  BC -->|"WebSocket /ws"| PL
```

Four ideas explain most of the code:

1. **The server decides.** Clients may show a result early, but the server works it out again from
   the stored data and its answer wins.
2. **Each fact has one home.** Other places read it from there instead of keeping a copy.
3. **Every change to live data is announced.** Clients update when they receive an event. They do
   not poll.
4. **Shared rules live in `shared`.** If the server and a client both need a rule, there is one
   implementation.

## Workspaces

| Folder | Contents |
|---|---|
| `shared/` | API types and HTTP client, game rules, compendium schemas, common UI, translations, bundled SRD |
| `server/` | Express API, SQLite access, WebSocket server, migrations, maintenance scripts |
| `web-dm/` | DM app |
| `web-player/` | Player app |
| `scripts/checks/` | Build, size, smoke and browser checks for the whole repository |

The apps and the server depend on `shared`; `shared` depends on none of them. Server code may only
import the `shared` modules listed under `exports` in `shared/package.json`, and modules in
`shared/src/domain` that the server uses must not import React.

## Server

### Startup

`server/src/main.ts` loads `.env` and calls `createServer()` in `server/src/server/createServer.ts`,
which:

1. opens the database and brings it up to date (`openDb` in `server/src/lib/db.ts`);
2. runs startup maintenance, then seeds the SRD compendium and the first admin account if needed;
3. builds the Express app: compression, body parsing, CORS, security headers, session and CSRF
   check, rate limits, image folders;
4. registers the route modules, then the error handlers;
5. attaches the WebSocket server at `/ws`.

Route modules receive one `ServerContext` (`server/src/server/context.ts`) holding the database,
the broadcaster, paths, upload handlers and small helpers. There is no global state to import, so
tests can build a context around an in-memory database.

### Layers

| Layer | Folder | Responsibility |
|---|---|---|
| Middleware | `src/middleware/` | Who is asking, and whether they may touch this campaign or Binder |
| Routes | `src/routes/` | Validate the request with zod, call services, broadcast, reply |
| Services | `src/services/` | Game and data rules that touch the database |
| Library | `src/lib/` | Schema, migrations, row converters, sessions, images |

`better-sqlite3` is synchronous. A handler that does not `await` cannot be interrupted by another
request, so a read followed by a write is safe. Several related writes still have to succeed or fail
together, because an error halfway through would otherwise leave half a change:

- Wrap a synchronous handler in `atomic(db, handler)` (`src/server/atomicRoute.ts`) and register the
  routes with `commitAware(ctx)`. An error or a 4xx answer then undoes every write, and the reply and
  live updates wait until the change is saved. Deleting files belongs in `afterCommit`.
- A handler that has to `await` first (an image upload, a password hash) puts the writes that follow
  in `db.transaction`. After the `await`, use `recheckRequestAccess` to confirm the user still has
  access.

### Sign-in and permissions

Sign-in creates a row in `auth_sessions` and sets an HttpOnly cookie. Requests that change something
must also send the CSRF value in the `X-Beholden-CSRF` header; `shared/src/api/browserClient.ts` does
this. There are no bearer tokens.

Everything under `/api` needs a session except the health check and login. Beyond that, each route
picks a guard:

| Guard | Allows |
|---|---|
| `requireAuth` | Any signed-in user; the handler checks ownership |
| `requireAdmin` | Admins |
| `requireAnyDm` | Admins and anyone who is a DM of some campaign |
| `dmOrAdmin` | DMs of the campaign that owns the requested item |
| `memberOrAdmin` | Members of that campaign |
| `binderReaderOrAdmin`, `binderEditorOrAdmin`, `binderOwnerOrAdmin` | Increasing levels of Binder access |

DM and player are roles in a campaign, not kinds of account. One person can be both.

## Data

The database is `beholden.db` in the data directory (`%APPDATA%\Beholden` on Windows unless
`BEHOLDEN_DATA_DIR` says otherwise). Uploaded images are files in folders beside it, and tables store
their URLs.

### Main groups of tables

| Group | Tables |
|---|---|
| Accounts | `users`, `auth_sessions`, `campaign_membership`, `user_workspace_preferences` |
| Campaign | `campaigns`, `adventures`, `encounters`, `notes`, `treasure`, `party_inventory` |
| People | `user_characters`, `players`, `inpcs` |
| Combat | `combatants`, `initiative_prompts`, `combat_undo` |
| Compendium | `compendium_*` |
| Binder | `binders`, `binder_records`, `mortals`, `deities`, `binder_*` |
| Bastions | `bastions`, `bastion_players`, `bastion_characters` |

Deleting a campaign, adventure or encounter removes its contents through foreign keys. Those deletes
do not run service code, so anything stored elsewhere has to be cleaned up explicitly.

### Where each fact lives

| Fact | Home | Everyone else |
|---|---|---|
| A linked character's profile, HP, conditions, overrides and death saves | `user_characters` | `players` reads them through the `player_rows` view |
| The same facts for a player the DM typed in by hand | `players` | |
| A player's HP and conditions during a fight | The same row as above | `hydratePlayerCombatant` fills the combatant when it is read |
| Initiative, reaction and other facts about one fight | `combatants` | |
| HP, AC and name of an important NPC linked to the Binder | `binder_npcs` and `binder_records` | Projected onto `inpcs` and `combatants` |
| Race, class, item, spell and monster rules | `compendium_*` | Characters and encounters mostly store an ID and a ruleset |

Read players from `player_rows`, not from `players`. The view picks the right home for each row.

### Schema and migrations

`dbSchema.ts` and `binderSchema.ts` describe the current schema. `openDb` runs every start and does
two kinds of upgrade:

- **"Ensure" steps** add missing columns, tables or indexes. They check first and are safe to repeat.
- **One-time data migrations** rewrite stored data and are recorded in `schema_migrations`
  (`migrationLedger.ts`). An ID is permanent: if a conversion changes, give it a new ID.

A database that records a migration this version does not know is refused before anything is written.
Old files are converted to the current format on import, and the rest of the code reads only that
format.

## Browser and server network boundaries

Both web builds use `shared/vite.mts` for their development proxy, production content security policy
and development settings. Both apps load the curated SVGs from `shared/src/ui/gameIconPaths.ts`
on demand. The picker uses the same list. Unrecognized saved icon IDs display a target symbol
without changing the stored selection.

The browser API client sends session credentials only to the installation API and rejects redirects.
Production pages allow the configured API and WebSocket origins. Rebuild after changing either origin.
The optional GitHub version check runs on the server only when `BEHOLDEN_CHECK_UPDATES=true`.
The administrator's explicit Windows updater remains separate.

## Live updates

1. A route saves the change and calls `ctx.broadcast(type, payload)`. Event types and payloads are
   declared in `server/src/server/events.ts`. Events from an atomic route, or collected with
   `deferBroadcasts`, are sent after the commit, so a rolled-back change is never announced.
2. For each connected socket, the broadcaster (`ws.ts`) checks two things:
   - **Relevance.** The client reports the campaign, adventure and encounter it is showing. Events
     about other campaigns are skipped, and some are also matched to the adventure or encounter.
   - **Permission.** `eventVisibility.ts` holds back what a user may not see. DM notes and important
     NPCs go only to DMs, and players get "refresh" instead of a combatant's details.
3. The client applies the change. Most events are small deltas: `upsert`, `delete` or `refresh`.

Both apps use one socket, provided by `shared/src/ui/webSocket.tsx`. `useWs` listens and `useWsScope`
reports what is on screen. The socket closes after a tab has been hidden for ten minutes and reconnects
when it is shown. The client then emits `ws:reconnected`, and every screen that relies on events must
reload its data when it sees it.

Reload through `useDebouncedTaskQueue` or `useDebouncedSingleflight`. They combine repeated requests,
retry a failed one after 1, 3 and 10 seconds, and then show "Some changes couldn't be loaded" with a
Try again button. That only works if the reload function lets its error through. A 401, 403 or 404
counts as an answer, not a failure, so the view decides what to show.

The Binder is the exception: its pages have no events of their own and reload when the window regains
focus. Editing a Mortal does notify the campaigns and fights that use it (`announceMortal.ts`).

### When two people edit at once

Writes that replace a whole value carry proof of what the client last saw. The server answers `409` if
the stored value has moved on, and `428` if required proof is missing.

| Value | Proof |
|---|---|
| Character build and long rest | `expectedCharacterRevision` |
| Inventory | `expectedInventoryRev` |
| Spells and spell slots | `expectedSpellStateRev` |
| Conditions | `previousConditions` |
| Party stash row | `expectedRevision` |
| Important NPC | `expectedUpdatedAt` |

Where possible, send the change instead of the result. Damage and healing are sent as an amount, both
in combat (`hpDelta`) and from the character sheet (`PATCH .../hp`), and shared notes are saved one at
a time. DM edit drawers fill their boxes once and save only the ones that were changed.

## Main areas

### Combat

`server/src/services/combat.ts` applies a change to a combatant. It resolves damage, temporary HP and
polymorph, applies the consequences (`combatTransitions.ts`), and updates the linked character or NPC.
`combat.removal.ts` takes a combatant out, passes the turn on and ends effects it was maintaining.
`combat.reset.ts` is Reset Fight: monsters and important NPCs return to their own full HP with nothing
spent, and players only lose their initiative.
Turn order is in `shared/src/domain/combatTurnOrder.ts`, so client and server agree on who is next.

Tracked combat changes save the affected rows before and after in `combat_undo`, which powers Undo.

### Characters

A character's choices are stored as `characterBuild` inside `character_data_json`. The flat fields the
sheet reads (classes, feats, proficiencies and so on) are views calculated from the build and are
removed before saving. `resolveCharacterBuildWrite` is the path for build changes.

The player app calculates maximum HP, AC and speed, because they depend on features, items and active
effects. It sends the results to the server (`derivedStatSync.ts`) so the DM app can show them. The
server stores these numbers and does not recalculate them. Nothing is sent until every class, species,
background and feat detail has loaded.

The creator (`views/character-creator`) builds a character from scratch, and level-up
(`views/level-up`) adds one level to an existing one. Both save through the same character route.

### Compendium

Compendium entries follow the zod schemas in `shared/src/domain/compendium/`. Every entry belongs to a
ruleset, `5e` or `5.5e`, and is identified by ID and ruleset together, so pass the ruleset on every
lookup. Load monsters with `monsterPath(id, ruleset)`: it asks for the preferred edition and falls back
to the other one. Use its result as the cache key too.

Rules come from structured fields, never from an entry's name or text. Imports overwrite entries that
have the same ID and ruleset.

### Binder

The Binder holds the world: people, deities, places, organizations, items and events. Each entry has a
row in `binder_records` and one in a table for its type. A campaign can link to one Binder. A Binder
character may be linked to a player's character, in which case name, age and portrait stay in step
(`services/binders/linkedCharacterSync.ts`).

### Import and export

| What | Code |
|---|---|
| Campaign | `routes/exportImport/` |
| Adventure | `routes/adventures.ts` |
| Binder | `services/binders/nativeBinder.ts` |
| Compendium | `services/compendium/nativeCompendium*.ts` |
| Whole database with images | `services/databaseTransfer.ts` |

A file is validated before it is written, and the writes run in one transaction. A whole-database
import also saves a backup first. Adventure and compendium files written by people or AI tools follow
the [AI content guide](guides/ai-content.md).

## Client apps

Both apps use React, React Router and Vite.

**`web-dm`** keeps the open campaign in one reducer store (`src/store`). `useCampaignDataRefresh.ts`
loads it, and `useAppWebSocket.ts` turns events into store actions. Editing happens in drawers
(`src/drawers`), opened through the store. Combat has its own view and hooks in `src/views/CombatView`.

**`web-player`** has no global store. The character sheet owns its state in `src/views/character/state`:

- `useCharacterSnapshot.ts` loads the character and ignores answers that arrive late.
- `useCharacterSyncEffects.ts` reloads it when an event says it changed.
- `CharacterViewDerivedState.ts` (one folder up) calculates everything the sheet shows.

Rules for effects granted by features are in `src/domain/character`.

**Shared UI** ownership is described in [Shared UI ownership](shared-ui-architecture.md). Text shown to
users goes through the translation files; saved names are never translated.

## Making a change

**Add an API route**

1. Put it in the matching module in `server/src/routes` and choose a guard.
2. Validate the body with `parseBody` and a zod schema.
3. Put rules in a service, and make a route with several writes `atomic`.
4. Broadcast the change, including anything the write changes indirectly.
5. If the request replaces a whole value, require proof of the version it edited.

**Add a live event**

1. Declare it in `events.ts`.
2. Decide who may see it in `eventVisibility.ts` and when it is relevant in `ws.ts`.
3. Handle it in each app through the reload queue, and make sure `ws:reconnected` reloads the same data.

**Add a stored field**

1. Decide its one home.
2. Update the schema, the row converter and an "ensure" step for existing databases.
3. Check whether campaign export, duplicate and combat undo should carry it.

## Tests

Tests sit beside the code they cover. Tests that span features are in each package's
`src/tests/integration`. The server uses the Node test runner; `shared` and both apps use Vitest. A
test that needs only `shared` code belongs in `shared`.

`npm run verify` runs everything: type checks, lint, tests, the production build, size budgets, a
production smoke test and browser checks.
