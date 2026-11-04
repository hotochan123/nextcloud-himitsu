# Integration run

Runs the API scenarios (`dev/it/scenarios.mjs`) against a freshly installed throwaway Nextcloud with
Himitsu from this checkout, on one of the four databases Nextcloud supports, or on all four at once:

```sh
dev/it/run.sh            # SQLite
DB=pgsql dev/it/run.sh   # PostgreSQL (also: mariadb, mysql)
DB=all dev/it/run.sh     # the four in parallel, summed result
KEEP=1 dev/it/run.sh     # keep containers and outputs for a look afterwards
```

It never touches a running instance: every run starts its own containers and removes exactly these
at the end (also on Ctrl-C):

| Container | Image |
|---|---|
| `himitsu-it-<pid>` | Nextcloud (`IMAGE`, default `nextcloud:34-apache`; the factory check `integration-35` uses `nextcloud:35.0.1-apache`), no published port |
| `himitsu-it-<pid>-db` | `postgres:17-alpine`, `mariadb:11.8` or `mysql:8.4` (not with SQLite) |
| `himitsu-it-<pid>-redis` | `redis:7-alpine`: cache, file locking and the rate-limit counters |
| `himitsu-it-<pid>-mail` | `axllent/mailpit`: catches the result mails (SMTP 1025, API 8025) |

They talk through `--link` on Docker's default bridge; the scenarios reach Nextcloud on its container
address with `Host: localhost`. Passwords are random per run and never written to a file. With
`DB=all` each database runs as a child of the script with the prefix `himitsu-it-<pid>-<db>-`.

Setup per database: start the database, Redis and Mailpit, install Nextcloud (cron background jobs, no
app store, language English, SMTP to Mailpit), copy the app as the release archive would ship it
(without `src/`, `dev/`, `tests/`, `vendor/`, source maps) and enable it, and add the users `owner`,
`voter1`, `voter2` (group `team`), `outsider` (group `other`), `blocked` (group `team2`) and
`ratelimit` (group `rl`), each with a mail address `<uid>@example.test`. Without built bundles in
`js/` the script runs `npm run build` first.

## Scenarios

Create a poll for a group; vote; a second vote refused; results hidden before closing and before the
own vote (and, with "hide results", even after it); close by the creator and by the background job
at the deadline (`occ background-job:execute --force-execute`), with the "results available"
notification; CSV export; delete by the creator with one result mail per eligible voter (one
recipient each, subject, CSV attachment) and the result notification; an outsider refused on every
route; a user outside the admin's access setting refused; the rate limits on create (30 per hour) and
vote (60 per hour); and `dev/it/votes-check.php`, run in the container, which checks that
`himitsu_votes` has only the columns `id, poll_id, token_hash, payload, created_at`, holds no user id
or mail address of the run in any field, and has as many rows as votes were accepted.

## Output

On stdout, one line per failed check, then the totals:

```
FAIL <db>: <check label>
Integration <db> <ok>/<failed>
Integration <ok>/<failed>          (DB=all only: the sum)
```

A run that ended without the scenarios' totals counts as `Integration <db> 0/1` with a `FAIL` line
naming the last output line. Exit code 0 without failures, 1 with at least one, 2 when the run could
not be set up (unknown `DB`, build failed, Nextcloud or the database did not come up, the app could
not be enabled). Progress goes to stderr; the outputs of a failed run stay in the work directory it
names (`scenarios.txt` lists every check with `ok` or `FAIL`).

A database takes about 1.5 minutes; `DB=all` takes about as long as the slowest one. It is the check
`integration` of the factory (`factory.json`).

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `DB` | `sqlite` | `sqlite`, `pgsql`, `mariadb`, `mysql` or `all` |
| `IMAGE` | `nextcloud:34-apache` | Nextcloud image (the background-job step needs NC 26 or later) |
| `APP_SRC` | this checkout | source of the app |
| `KEEP` | `0` | `1` keeps containers and the work directory |
| `HIMITSU_IT_PREFIX` | `himitsu-it-` | container prefix (the process id is appended) |
