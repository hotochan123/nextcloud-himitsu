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
| `himitsu-it-<pid>` | Nextcloud (`IMAGE`, default `nextcloud:34-apache`; the factory check `integration` also runs `nextcloud:35.0.1-apache`), no published port |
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

Create a poll for a group; vote; a second vote refused; results and CSV refused to everybody while the
poll is open, also after the own vote and when an older client sends `hideResults: false`; close by the creator and by the background job
at the deadline (`occ background-job:execute --force-execute`), with the "results available"
notification, once, also for a creator who is not a voter; an open poll deleted with and without votes: how many are lost
(told to the creator only) and the notification for all eligible voters; a closed poll keeps its time of closing and its number of eligible voters while members join and
leave; a poll for a team (the Circles app shipped with the image): direct members and members through a group count, are
notified and vote, an invited account does not, and the app goes on with Circles disabled (polls for groups and people from
creating to deleting, a team refused, and a team poll closed by the job meanwhile keeps no wrong number of voters); the
"new poll" notification (everybody eligible but the creator, in their language, with the link) and the reminder within
24 hours of the deadline (everybody eligible, whether they voted or not, once, not for later or no deadlines, gone after
closing); members of a group joining, leaving after their vote and coming back while a poll with a minimum turnout is open; a missed minimum turnout: "not valid" without a winner once closed (results and
CSV); multiple choice as shares of the participants, with the most chosen option marked and none at a tie (results
and CSV in German and English), and both named in the notification of the deleted poll, also without an email address; CSV export; delete by the creator with one result mail per eligible voter (one
recipient each, subject, CSV attachment) and the result notification; an outsider gets on every
route the answer of a missing poll; a user outside the admin's access setting refused; accounts without access to Himitsu and disabled ones do not
count (wizard count, minimum of 3, people search, turnout, the number kept at closing by hand and by the job) and get
no notification and no result mail; the rate limits on create (30 per hour) and
vote (60 per hour); and `dev/it/votes-check.php`, run in the container, which checks that
`himitsu_votes` has only the columns `id, poll_id, token_hash, payload, needs_shuffle`, holds no user id
or mail address of the run in any field, has as many rows as votes were accepted, has all of them shuffled
(`needs_shuffle` 0 everywhere) and only random ids (2^32 and above). Before that, `dev/it/legacy-votes.php` seeds
40 votes under small sequential ids, one after the other, and checks that the background job marks them as
shuffled, gives them random ids, keeps their payloads, and that neither their ids nor the order a plain `SELECT`
returns them in (the physical order) still follow the order of arrival.
Two votes of one person at the same moment and a database error while a vote is stored (`dev/it/double-vote.php`: the
first vote waits in an open transaction, on SQLite a trigger inserts it; then the column `payload` is renamed away for a
moment): the normal "already voted" answer, one vote counted, and with `loglevel` 0 and `db.log_exceptions` no line of
nextcloud.log about these requests that holds a ballot or a token.
An account is deleted and its user id given to a new one (`dev/it/orphans.php`): its open poll closes with the number of voters
from before, voter lists and access list lose it, closed polls keep their numbers, no row of `himitsu_votes` changes, the new
account owns nothing, gets in nowhere and has voted nowhere; administrators see number and day of polls without a creator and
delete them, the result goes to the voters first.
Then the database of the version before: `dev/it/closed-facts.php` takes the two columns for closing away again, and
`legacy-votes.php old` gives the votes table `created_at` with times of casting instead of `needs_shuffle`. Polls
still close, take votes and get shuffled there. `occ upgrade` from an older version then brings the columns, drops
`created_at` and keeps every vote, all marked as not shuffled yet; the next job run shuffles them.
Last, `occ app:remove` keeps every row, the SQL statements of `docs/ADMIN.md` remove the tables, and a new installation creates
them again.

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

A database takes about 1.5 minutes; `DB=all` takes about as long as the slowest one. The factory
check `integration` (`factory.json`) runs each database and Nextcloud version on its own.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `DB` | `sqlite` | `sqlite`, `pgsql`, `mariadb`, `mysql` or `all` |
| `IMAGE` | `nextcloud:34-apache` | Nextcloud image (the background-job step needs NC 26 or later) |
| `APP_SRC` | this checkout | source of the app |
| `KEEP` | `0` | `1` keeps containers and the work directory |
| `HIMITSU_IT_PREFIX` | `himitsu-it-` | container prefix (the process id is appended) |
