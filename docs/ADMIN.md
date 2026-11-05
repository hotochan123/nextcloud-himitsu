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

The app keeps these settings in the app config (`access_restricted`,
`allowed_groups`, `allowed_users`). Himitsu has no `occ` commands of its own.

## Background job

`CloseExpiredPollsJob` runs every 5 minutes. It sends a one-time reminder to
the eligible voters of polls that close within the next 24 hours, and closes
polls whose deadline has passed. Nextcloud's background jobs must therefore
run regularly (cron recommended); otherwise polls close and reminders go out
late.

## Circles

The Circles app is optional. Without it, polls use groups and single accounts
only.

## Known limits

- **Ballot secrecy against the server administration:** whoever has both the
  database and the instance secret can recompute the vote tokens and tie votes
  to people. Details in [`SECURITY-MODEL.md`](SECURITY-MODEL.md).
- **Small groups and unanimous results** reveal how people voted through the
  totals; Himitsu therefore requires at least 3 eligible voters when a poll is
  created, but lets a poll go on if a group shrinks afterwards.
- **Input limits per poll:** at most 100 entries in the list of eligible
  voters, 50 options of up to 500 characters each, a title of up to 255 and a
  description of up to 2000 characters.
- **Rate limits per account and hour:** 30 new polls, 60 votes, 300 people
  searches and 300 voter counts in the wizard.
- **Who may create polls** can only be limited for the whole app (see
  "Limit access"), not per group.
- **No PDF export** of the results yet (CSV exists).
- **Nextcloud 34 and 35 only**; versions before 34 are no longer supported.
