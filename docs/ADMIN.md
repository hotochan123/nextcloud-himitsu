<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Himitsu – for administrators

Back to the [README](../README.md). Every feature in detail:
[`FEATURES.md`](FEATURES.md); the threat model: [`SECURITY-MODEL.md`](SECURITY-MODEL.md).

## Installation

Himitsu is not in the Nextcloud App Store yet. Install the archive of a
release from <https://github.com/hotochan123/nextcloud-himitsu/releases>:
extract it into `apps/` or `custom_apps/` so that the app is in a folder named
`himitsu`, then enable it with `php occ app:enable himitsu` or on the Apps
page. Installing from source is described in
[`DEVELOPMENT.md`](DEVELOPMENT.md#development-environment).

Enabling the app runs the migrations, which create the tables
`himitsu_polls`, `himitsu_options`, `himitsu_votes` and `himitsu_voters`.

## Settings

Under "Administration settings", section "Himitsu":

- **Limit access:** when switched on, only the chosen groups and accounts (and
  all administrators, so nobody locks themselves out) see Himitsu in the
  navigation and can use it. Off by default: every account may use the app.
  Accounts without access, and disabled ones, do not count as eligible voters.
  A change applies at once to open polls: whoever loses access no longer counts
  and gets no more notifications, but a vote already cast stays. Closed polls
  keep their number of eligible voters. Whoever has Himitsu open at that moment reads
  "No access to Himitsu" with their next action; a wizard in progress stays open so that
  its text can be copied. After getting access back, they reload the page.

**Polls without a creator** appears below it as soon as there are any, see
[Deleted accounts](#deleted-accounts).

The app keeps these settings in the app config (`access_restricted`,
`allowed_groups`, `allowed_users`; for deleted accounts that had voted also
`generation_…`, see [Deleted accounts](#deleted-accounts)). Himitsu has no `occ` commands of its own.

## Background job

`CloseExpiredPollsJob` runs every 5 minutes. It sends a one-time reminder to
the eligible voters of polls that close within the next 24 hours, records polls
whose deadline has passed as closed, and then notifies the eligible voters and the creator that the
result is available. The deadline itself does not wait for the job: from then on
Himitsu refuses votes and shows the results. Nextcloud's background jobs must
still run regularly (cron recommended); otherwise reminders and "results
available" go out late.

The same job rewrites the votes of every poll that got new votes since its
last run in random order, each under a new random id, so neither ids nor the
order of the rows in the database (PostgreSQL, `pg_dump`) show the order of
casting. The update that replaces the column `created_at` of the votes table with
`needs_shuffle` marks all existing votes for this, so the first run afterwards
rewrites them all once; their number and content stay the same. Until cron has
run, votes not rewritten yet may still show their order.

## Deleted accounts

When an account is deleted in Nextcloud,

- its open polls close at once, and their eligible voters are notified and read
  the result as after any other end; both say that the poll ended early because
  the account of its creator was deleted, without a name;
- its closed polls stay, its votes keep counting, and closed polls keep their
  number of eligible voters;
- it leaves the voter lists and the accounts of "Limit access".

A new account with the same user id is a new person for Himitsu: it owns none
of the old polls, is on none of the old voter lists and has voted nowhere. For
this Himitsu keeps one number per deleted account that had voted in the app
config, under a keyed hash instead of the user id (`generation_…`); do not
delete these entries while polls of that time exist.

**Polls without a creator** can be deleted by administrators, on the settings
page. You see only the number of a poll and the day it was created, not the title, the
options, the voters or the result, unless you are an eligible voter yourself. The number
is also in the address of the poll (`…/apps/himitsu/poll/12`), so somebody who
is part of it can name it. If votes were cast, all eligible voters
first get the result by mail and notification, as when a creator deletes a poll.

Accounts deleted while Himitsu was off, or before version 0.7.0, could not be
handled: their polls are in the list as well, but an open one stays open until
its deadline or until you delete it (it closes first, so the result is
sent). If such a user id has been given away again already, the new account
owns the old polls. The list goes by the accounts Nextcloud knows at that
moment: while an external user directory (LDAP) cannot be reached, polls of its accounts
may appear there too.

## Ballot secrecy and your database

Votes carry no user id, no time of casting and no order (random ids, rewritten
in random order by the background job). What the
database alone cannot tell, other records of the server still can, see
[SECURITY-MODEL.md](SECURITY-MODEL.md#what-this-protects-and-what-it-does-not):

- Do not keep a database query log, binary log (MySQL/MariaDB) or WAL archive
  (PostgreSQL) from the time a poll is open longer than you need it: it shows
  which row arrived when.
- Keep Nextcloud's own query log off while polls are open (`log_query` and
  `query_log_file` with `query_log_file_parameters` in `config.php`; both are
  off by default): it writes the values of every query, so also the ballot or
  the token that leads to it, next to the account or the time.
- Versions before 0.7.0 could write the account together with the ballot into
  `nextcloud.log` when storing a vote failed. If polls ran on such a version,
  look for lines that contain both `castVote` and a ballot (`optionId`,
  `selected`, `scores`, `consent`, `ranking`) and delete them, also in
  rotated logs and backups.
- Treat database backups and snapshots taken while a poll is open like ballot
  papers: two of them side by side show which vote arrived between them.

Nobody sees interim results through the app: results and the CSV export exist
only once a poll has closed, for every poll and without a setting. After an
update from a version before 0.7.0 this also holds for polls that are already
running.

## Removing the app

Disabling or removing Himitsu keeps all its data: polls, votes, voter lists and
settings stay in the database, so removing it by mistake destroys nothing. Install and enable
it again and everything is back.

To delete the data for good, remove the app first (`php occ app:remove himitsu`),
make a database backup, and run these statements in the database. `oc_` stands
for the `dbtableprefix` of your `config.php`:

```sql
DROP TABLE oc_himitsu_votes;
DROP TABLE oc_himitsu_voters;
DROP TABLE oc_himitsu_options;
DROP TABLE oc_himitsu_polls;
DELETE FROM oc_migrations WHERE app = 'himitsu';
DELETE FROM oc_appconfig WHERE appid = 'himitsu';
```

This cannot be undone. Leave none of them out: with the entries in `oc_migrations` a later
installation would not create the tables again.

## Teams

The app Teams (technical name `circles`) is optional. Without it, polls use groups and single accounts
only.

## Known limits

- **Ballot secrecy against the server administration:** whoever has both the
  database and the instance secret can recompute the vote tokens and tie votes
  to people. Details in [`SECURITY-MODEL.md`](SECURITY-MODEL.md).
- **Database backups and logs** from the time a poll is open can show which
  vote arrived when (see "Ballot secrecy and your database" above).
- **Small groups and unanimous results** reveal how people voted through the
  totals; Himitsu therefore requires at least 3 eligible voters when a poll is
  created, but lets a poll go on if a group shrinks or accounts lose access
  afterwards.
- **Input limits per poll:** at most 100 entries in the list of eligible
  voters, 50 options of up to 500 characters each, a title of up to 255 and a
  description of up to 2000 characters.
- **Rate limits per account and hour:** 30 new polls, 60 votes, 300 people
  searches and 300 voter counts in the wizard.
- **Who may create polls** can only be limited for the whole app (see
  "Limit access"), not per group.
- **No PDF export** of the results yet (CSV exists).
- **Nextcloud 34 and 35 only**; versions before 34 are no longer supported.
