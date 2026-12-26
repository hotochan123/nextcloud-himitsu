<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Himitsu – security and ballot secrecy (threat model)

Back to the [README](../README.md). How to report a security problem:
[`SECURITY.md`](../SECURITY.md).

## How votes are stored: pseudonymously

Votes are stored pseudonymously (a token instead of a name): the table `himitsu_votes` holds
**no user id**, only a token `HMAC(pollId + ':' + uid)`, keyed with
Nextcloud's server-side instance secret. The token prevents voting twice and
cannot be reversed.

A vote also does not reveal **when or in which order** it was cast: it is
stored without a timestamp and under a random id between 2^32 and 2^53 instead
of the next sequential one. Databases such as PostgreSQL keep rows in the order
they were written (a plain `SELECT` and `pg_dump` return them that way), so the
background job (every 5 minutes) rewrites the votes of every poll that got new
votes in random order, each under a new random id. The column `needs_shuffle`
says whether that is still to come (`1`) or done (`0`); the table has no column
for a time. Otherwise anyone with the database and any log with
time and user (web server, proxy, Nextcloud log) could match a vote to its
voter. An update from a version whose table still had the column
`created_at` drops it and marks all existing votes as waiting, so the next run
rewrites them once, and their time and order are gone too (see [ADMIN.md](ADMIN.md#background-job)).

When an account is deleted, its votes stay as they are. If it had voted, Himitsu
counts up a generation for its user id (app config, under a keyed hash of the
user id), and tokens of a later account with this user id contain it:
`HMAC(pollId + ':' + uid + newline + generation)`. So the new account neither
counts as having voted nor leads to the old votes, and no row of
`himitsu_votes` changes, which would show in two database backups which vote
belonged to the deleted account.

## What this protects and what it does not

- ✅ **Other participants and the creator** cannot tie single votes to a
  person – they only see aggregated results.
- ✅ **Access to the database alone, without the instance secret,** does not
  allow tying votes to people (the token is a hash; no time, no order).
- ⚠️ **What remains outside the table**: database backups or snapshots taken
  while a poll is open, and database logs (query log, MySQL/MariaDB binary
  log, PostgreSQL WAL archive), show which row arrived when; together with a
  web server log of the vote requests they can tie a vote to a person. Until
  the next run of the background job (at most 5 minutes with cron), the votes
  that came in since the last run are recognisable as new, and on PostgreSQL in
  the order they arrived; a backup or a look at the database in that window
  sees that much. The web server and Nextcloud logs
  themselves show *that* and when someone voted, never how: an error while
  voting is logged with its kind and place, but without the values of the
  calls, so neither the ballot nor the token appears next to the account
  (versions before 0.7.0 could log both). Two votes of one person at the same
  moment are no error at all. The exception is a log of all database queries
  with their values, which an administrator has to switch on in Nextcloud
  (`log_query`, `query_log_file_parameters`).
- ⚠️ **Server administrators with access to the database AND the instance
  secret** (`config.php` → `secret`) can recompute the token for every
  eligible uid and so tie votes to people. This is inherent to the design: a
  deterministic token is needed to prevent double voting. Whoever does not
  trust the server administration has no cryptographically verifiable
  guarantee of ballot secrecy.
- ⚠️ With **very small groups of voters** or **unanimous results** the
  aggregated result reveals how people voted anyway (inherent, cannot be
  fixed). That is why Himitsu requires at least 3 eligible voters when a poll
  is created. Only accounts that can vote count: disabled accounts and accounts
  an administrator does not let use Himitsu do not. If a group shrinks or
  accounts lose access afterwards, the poll goes on.
- ℹ️ `himitsu_voters` stores **who may vote** (groups, teams, single
  accounts with their display names), never who has voted. Everybody involved
  in the poll sees this list.
- ℹ️ `himitsu_polls` keeps when a poll closed and **how many** eligible voters
  it had then: a time and a total, never who they were or who voted. If somebody
  voted and left the group before the poll closed, the results show more eligible
  voters than the group has members, so those who know who left can tell that
  this person voted, but not how.

## Access protection of the API

- For an account that is **not part of a poll** (neither its creator nor an eligible
  voter) the poll does not exist: opening, voting, results, export, closing and
  deleting all answer HTTP 404 "Not found", exactly as for a number that no poll has
  and before anything else is checked. So nobody can count other people's polls or see which
  are open by trying numbers.
- **Administrators** see no more of other people's polls than everybody else, with
  one exception: of polls whose creator's account no longer exists, the settings
  page lists the number and the day of creation, and they can delete these. For any other
  number that request answers 404, whether the poll exists or not. The result then goes to the
  eligible voters only.
- Results (`/results`) and their CSV export are only available to
  **participants** (eligible voters or the creator), and only after the poll is
  **closed**; no setting changes that. While it is open the API gives nobody,
  not even the creator, any result: whoever could compare the
  results before and after one vote would read that vote from the difference
  (versions before 0.7.0 allowed this after one's own vote). The only count of
  votes before the end is the number that deleting a running poll destroys: the
  creator alone can ask for it (`/votes`, at most 20 times per hour), for the delete dialog. Asking
  before and after somebody was at the poll can tell the creator *that* this
  person voted, never how. A poll counts as closed from its deadline on, by the
  server's clock, whether or not the background job has run; the server then
  refuses every vote.
- Every ballot is checked on the server against its poll before it is stored:
  only a complete, well-formed ballot of the voting method counts (only this
  poll's options, each exactly once, values in range, nothing else). Anything
  else is refused with HTTP 400 and not stored, so a hand-made ballot can
  neither count one person several times nor break a poll. The ballot is
  stored in one fixed form (no extra data). Counting checks every stored ballot
  again and skips one that does not fit (for example one stored by an older
  version); it then counts neither for the result nor for the turnout, and the
  result, the CSV export and the result mail say how many ballots were not counted. Error
  messages name only the kind of fault, never the ballot.
- When a running poll is deleted, all eligible voters get the same notification,
  whether or not they or anybody voted, so it does not tell who took part.
- `create` and `vote` are rate-limited per user; the lengths of title and
  options and the number of options are limited on the server (see
  [`ADMIN.md`](ADMIN.md#known-limits)).
- If an administrator limits Himitsu to some groups or accounts, the app and
  its API are only available to them (and to administrators).
