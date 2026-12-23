# MES (Manufacturing Execution System) – notes for Claude

## What this is
The company's Manufacturing Execution System: React + Vite front end (`src/`), Node/Express `server.ts`,
PostgreSQL via Drizzle (`src/db/schema.ts`, `src/db/repository.ts`). Fully local: no Firebase, Google or cloud
services. It sends finished-goods lots to ApexWMS (separate repo: https://github.com/mawtini/apexwms) after QC Pass.

The person working on this is new to this kind of setup: explain changes step by step, one part at a time,
and say which file to change and why.

## Machines
- **Dev PC:** the old laptop. Code in `C:\Dev\mes`. Test PostgreSQL 19 on the laptop (database `mes`, user
  `mes_app`, port 5432). `.env` points at the laptop's own database and sync goes to `http://localhost:3000`
  (the dev ApexWMS). Never point it at the server.
- **Server:** Lenovo SR250, Windows Server 2025, `192.168.0.46`. MES on port **3100**, ApexWMS on 3000.
  The MES runs from source in `C:\MES` (a git clone of `main`) as a Task Scheduler task "Kettler MES Service"
  (SYSTEM, at startup), log in `C:\MES\logs\mes-service.log`.
- Both machines use **Node 24 LTS**. Node 26 broke `npm ci` (lock file). After any package change, check that
  `package-lock.json` still contains `win32-x64` packages.

## Commands (PowerShell, in C:\Dev\mes)
- `npm ci` – install exact packages from the lock file
- `npm run dev` – run from source at http://localhost:3100 (restart after changing `server.ts` or `src/db`/`src/services`)
- `npm run lint` – TypeScript check (`tsc --noEmit`)
- `npm run build` – front end to `dist/` (must pass before committing)
- `npm run db:push` – apply `src/db/schema.ts` to the database (only when tables/columns change)
- `npm run reset-password -- <user> <temp password>`
There are no automated tests in this repo, so test each change by hand at localhost:3100.

## Rules
- **Keep the ApexWMS sync working:** `src/services/apexWmsSync.ts` sends after a QC decision and retries every
  60 s (md5 fingerprint, errors in `finished_goods.wms_sync_error`). The trigger is QC Pass, not "Released".
  MES output unit must match the ApexWMS SKU unit; there is no conversion. SKU codes are the same in both.
- Keep the browser "WMS REST Connector" (`src/services/wmsConnector.ts`) OFF in Admin Settings; the server-side
  sync is the one in use.
- Sign-in is local (`src/services/localAuth.ts`): username + password, scrypt hashes, 12 h sessions, one shared
  plant workspace (`plant-main`), Admin manages users. Do not bring back self-registration, users changing their
  own role, or anything from the director's old MES-main-b design (direct PostgreSQL from workstations,
  `sqlService.ts`, `.kettler-auth-secret`).
- Admin-only actions must be checked on the server, not only hidden in the UI.
- Raw lot documents are stored in PostgreSQL (`raw_lot_documents`, bytea): PDF/PNG/JPEG, 10 MB, 5 per type.
- Units are free text, tidied by `normalizeUnit()`; only kg↔g and L↔ml convert.
- Never commit `.env`, backups (`*.bak`, `*.dump`), `pgpass.conf` or passwords. They are in `.gitignore`.
- Don't run `npm audit fix --force`.
- One commit per change, with a clear message. **Say clearly when a change needs `npm run db:push`**, because
  the server then needs a database backup and `db:push` during deploy.

## Workflow
change → test at localhost:3100 (and a QC Pass reaching the dev ApexWMS if the sync is involved) →
`npm run build` → commit → push → deploy to the server:
1. back up the database (run `C:\Backups\nightly-backup.bat`) and copy the current MES folder;
2. stop the task ("Kettler MES Service" / `deploy\windows\stop-mes-service.ps1`);
3. `git pull`, `npm ci`, `npm run build` (+ `npm run db:push` if tables changed);
4. `Start-ScheduledTask "Kettler MES Service"`, then check http://192.168.0.46:3100 from another PC;
5. tag the version (`mes-v9`, ...). Current deployed version: tag `mes-v9` (commit `16e3403`,
   23 Dec 2026). The version before it is kept on the server in `C:\MES-v8.1`.

## History and decisions
See the claude.ai Project "Warehouse Management System", doc `claude/MES-ApexWMS-integration.md`.
