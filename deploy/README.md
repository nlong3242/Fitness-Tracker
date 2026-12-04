# Putting Tsu2Track on Railway

Step by step, for you and the Lead. Railway is a managed host: it builds the `Dockerfile` in
the repo root, runs it, gives it an `https://` address, and restarts it if it crashes. One
address serves both the app's pages and the API.

You'll make **two environments** in one Railway project:

| Environment | What it's for | Database |
|---|---|---|
| **staging** | Try every change here first. Test accounts only. | its own Postgres |
| **production** | The real app: you and the testers. | its own Postgres, backups on |

They never share a database, an invite code or an address.

> Railway's screens change from time to time. If a button below has a different name, look for
> the same idea nearby. Each step says what it's for, so you can find it.

---

## What's in the repo for this

- `Dockerfile` (repo root): builds the backend jar with the front end (`frontend/`) inside it,
  then runs it on a Java 25 runtime as a non-root user, with `SPRING_PROFILES_ACTIVE=prod` and
  `TZ=Pacific/Auckland` already set.
- `.dockerignore`: keeps everything except the backend's sources and `frontend/` out of the
  build (no H2 data, backups, notes or tests).
- `backend/fitness-tracker/src/main/resources/application-prod.properties`: Postgres from the
  `SPRING_DATASOURCE_*` variables, the proxy settings (see "Client IP" below) and quiet errors.
- **No `railway.json`.** Railway has retired that file ("Config as Code"). New services can't
  use it, and existing ones stop reading it on 2027-01-01. Its replacement
  (`.railway/railway.ts`) is new and not worth the extra tooling for one service. The few
  settings it would have held (health check, restart policy) are dashboard settings in step 4.

---

## 1. Create the project (once)

1. Sign in at railway.com with GitHub, and let Railway see the repo.
2. **New Project → Deploy from GitHub repo →** pick the repo.
   Railway finds the `Dockerfile` in the repo root and builds with it. Nothing to choose.
3. The first build may start right away and then fail at start-up because the variables aren't
   set yet. That's expected. It's fixed in step 3.
4. Rename the app service to `app` (click it → **Settings** → name) so the steps below match.

The new project starts with one environment called **production**. Leave it empty for now.
Set up staging first (Phase 4) and production only at go-live (Phase 6).

## 2. Make the staging environment

1. The environment menu at the top → **New Environment** → name it `staging`. If it offers to
   copy production, an empty one is fine too: you'll add the services below.
2. In **staging**, add the database: **+ New → Database → PostgreSQL**. Keep its name `Postgres`
   (the variables below refer to it by that name).
3. Make sure the `app` service exists in staging too (if not: **+ New → GitHub repo**, same repo,
   rename it `app`).

## 3. Set the app's variables (per environment)

Click the `app` service (in the environment you're setting up) → **Variables** → add each one.
Paste the `${{ ... }}` values exactly: they're Railway "reference variables" that point at that
environment's own Postgres and stay correct if Railway changes its password or address.

| Variable | Value | Why |
|---|---|---|
| `SPRING_PROFILES_ACTIVE` | `prod` | Use Postgres. (The image already sets it. Setting it here too makes it visible.) |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}` | Where the database is (Railway's private network). |
| `SPRING_DATASOURCE_USERNAME` | `${{Postgres.PGUSER}}` | Database login. |
| `SPRING_DATASOURCE_PASSWORD` | `${{Postgres.PGPASSWORD}}` | Database password. |
| `APP_INVITE_CODE` | a new random code, see below | Needed to sign up. **Different in staging and production.** |
| `APP_CORS_ORIGINS` | `capacitor://localhost` | Lets the iOS app call the API. Nothing else: the server doesn't serve the app's pages (only the privacy policy), so no website needs to call it. |
| `TZ` | `Pacific/Auckland` | Server clock on NZ time. (Also set in the image.) |

Don't set `PORT`: Railway sets it and the app listens on it.

The prod profile has no fallbacks: if a `SPRING_DATASOURCE_*` variable is missing, the app stops
at start-up with an error instead of quietly making an H2 file. That's on purpose.

**Making an invite code** (24+ characters; this makes 32), in PowerShell on your PC:

```powershell
$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
[Convert]::ToBase64String($b).Replace('+','-').Replace('/','_')
```

Run it once for staging and once for production. Keep the production one in your password
manager and only give it to testers. If it leaks, make a new one and change the variable (the
app restarts with it; existing accounts aren't affected).

After saving the variables Railway offers to **Deploy** the change. Do that.

## 4. App service settings (per environment)

`app` → **Settings**:

- **Region:** the one closest to New Zealand (Southeast Asia / Singapore when this was written).
  Put the Postgres service in the **same region** (its own Settings), or every query crosses an
  ocean.
- **Healthcheck Path:** `/health`. Railway calls it after each new deploy and only switches
  traffic over once it answers 200. If it never does, the old version keeps running. (Railway
  only checks during a deploy, not all the time. The `HEALTHCHECK` in the Dockerfile is for
  plain Docker and is ignored here.)
- **Restart Policy:** `On Failure` (Railway's default, up to 10 restarts). If the app crashes,
  Railway starts it again.
- **Source / branch:**
  - staging: `master`. If there's a **Wait for CI** option, turn it on, so a push only
    deploys after the GitHub tests pass.
  - production: a separate branch, `release`. The Lead moves it forward only after staging has
    been checked (`git push origin master:release`). That way a push to `master` never goes
    straight to the testers.
- **Networking → Generate Domain.** This gives the `https://<name>.up.railway.app` address. If
  it asks for a port, use the one in the deploy log line `Tomcat started on port ...`.
  Railway handles the HTTPS certificate.

## 5. Check it (Phase 4 list)

With `<addr>` being the generated address:

1. `https://<addr>/health` shows `ok`.
2. `https://<addr>/privacy.html` shows the privacy policy, in its pixel-font headings. It's the
   only page served: `https://<addr>/` and `/index.html` answer 401 (the iPhone app carries
   its own pages and only calls the API). Sign up in a TestFlight build pointed at it, with that
   environment's invite code.
3. In the browser's developer tools (Network → privacy.html → Response Headers):
   `Content-Security-Policy` and `Strict-Transport-Security` are there.
4. `http://<addr>/privacy.html` (plain http) ends up on `https://`.
5. In the deploy log: `Flyway ... Successfully applied` (first start) or
   `Schema "public" is up to date` (later ones), and no H2 lines.
6. **Client IP** check, below.

### Client IP (rate limits)

The rate limits count per client address. Behind Railway every request reaches the app from
Railway's proxy, so the app has to take the real address from the `X-Forwarded-For` header. How
that's set up (`application-prod.properties`):

- `server.forward-headers-strategy=native` turns on Tomcat's `RemoteIpValve`.
- The valve only believes `X-Forwarded-For` / `X-Forwarded-Proto` when the request comes from an
  address in `server.tomcat.remoteip.internal-proxies`. That list is Spring Boot's default
  (private ranges, loopback, link-local, IPv6 ULA, and **100.64.0.0/10**). Railway's proxy
  connects from 100.64.x.x, so it's trusted with no extra setting. It's written out anyway, so a
  future Spring Boot change can't move it unnoticed.
- The valve reads the header from the right, skips trusted proxy addresses, and takes the first
  one that isn't trusted. So if someone sends their own `X-Forwarded-For: 1.2.3.4`, Railway's
  real entry for them comes after it and wins. (Railway also says its edge strips caller copies
  of the header, so either way the fake is ignored.)
- `X-Forwarded-Proto: https` makes the app see the request as secure, which is what makes Spring
  send the HSTS header.

**What staging showed (2026-11-29):** going by `X-Forwarded-For`, every request came out as a
different Railway address, so the login limit never triggered. The prod profile now takes the
client from `X-Real-IP` instead (`server.tomcat.remoteip.remote-ip-header=x-real-ip`). Railway's
edge sets that header to the caller's address and replaces any copy a caller sends. Checked
then: 20 logins at once from one PC gave 10 allowed and 10 refused (429), and the same again with
made-up `X-Real-IP` and `X-Forwarded-For` headers on every request.

To check a new environment: send 20 logins at once, each with a **different made-up email** (so
it's the per-address limit, not one account's lockout); about 10 should get 429. Then log in
from your phone **on mobile data (Wi-Fi off)**: that must still work. If the PC's burst all gets
through, or the phone is blocked too, tell the Lead.

## 6. Postgres backups (both environments, production for sure)

Postgres service → **Backups** → turn on a schedule (daily, if offered) and check how long each
backup is kept. You can also start one by hand there, for example right before the go-live data
move.

To restore, open the same **Backups** tab and pick a backup → **Restore**. Railway puts the data
back into the Postgres service (the app restarts on it). Try it on **staging** first (Phase 5):
make a few rows, back up, change them, restore, check they're back.

These backups live inside Railway. For a copy outside it, the Lead can run `pg_dump` with the
`DATABASE_PUBLIC_URL` from the Postgres service's Variables now and then, and keep the file
encrypted. Not needed for the tester phase.

> Backup options depend on your Railway plan. If there's no Backups tab, check the plan page
> before testers' data goes in.

## 7. Rolling back a bad deploy

`app` → **Deployments**: every deploy is listed. On an earlier one that worked, open its menu
(**⋮**) → **Rollback** (or **Redeploy**). Railway runs that exact build again. It takes a minute,
and the health check guards it like any other deploy.

Things a rollback **doesn't** undo:

- **Database changes.** If the bad deploy added a migration (a new `V…sql`), the older code
  usually still runs on the newer schema (new columns are just unused). If it doesn't, restore
  the Postgres backup taken before that deploy (step 6). That loses anything saved since.
- **Variables.** If you changed a variable too, change it back by hand.

Afterwards, fix the problem on `master`, check it on staging, and move `release` on again.

## 8. Moving your data in (go-live, Phase 6)

Your current history is in the PC's H2 file. The one-off move into the **production** Postgres
is in [`h2-to-postgres.md`](h2-to-postgres.md). Order matters:

1. Create the production environment and its Postgres (steps 2 to 4), but **don't let the app
   start against that Postgres yet**: the move needs an empty database. Easiest: add the
   Postgres first, set the app's variables last.
2. Stop the PC's backend (8080), take a fresh copy of `data\fitness.mv.db`, and run the move
   against the production Postgres's **public** address (`DATABASE_PUBLIC_URL`).
3. Compare the row counts it prints. Then deploy the app in production and log in.

After this, real data lives on Railway. The PC's backend and `dev-phone.ps1` are for
development only.

---

## Your PC's backups (dev-phone.ps1)

Separate from Railway. Each time `dev-phone.ps1` starts the backend it copies the H2 file:

- `backend\fitness-tracker\backups\`: plain copies, the newest 10.
- `OneDrive\Tsu2Track backups\`: **encrypted** copies (`.enc`), the newest 10.
- `pre-migration\` in both: one copy from before each new migration, never deleted.

The encryption uses Windows' built-in .NET (AES-256 plus an integrity check), so there's nothing
to install. The key is made on first use and kept in
`%LOCALAPPDATA%\Tsu2Track\backup-key.txt`, which OneDrive doesn't sync. The script prints the key
once: **save it in your password manager**. Without it the OneDrive copies can't be opened if
the PC is lost.

Opening one:

```powershell
.\dev-phone.ps1 -Decrypt "$env:OneDrive\Tsu2Track backups\fitness-before-start-....mv.db.enc"
```

It writes the plain file into `backend\fitness-tracker\backups\` (never into OneDrive). Add
`-Out <file>` to choose the place, or `-KeyFile <file>` to use a key saved somewhere else (for
example on a new PC: paste the key from your password manager into a text file).

**One-off clean-up:** copies made before encryption are still plain in the OneDrive folder. The
script warns about them. Delete the `*.mv.db` files there (keep the `.enc` ones), then empty
the OneDrive recycle bin (onedrive.live.com → Recycle bin), or they stay there for 30 days.
