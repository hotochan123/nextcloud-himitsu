<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Himitsu – Secret team polls for Nextcloud

<!-- factory:ai-banner -->
> **Vibe-coded:** Himitsu is written by AI coding agents (Anthropic's Claude Code),
> not by hand. The maintainer sets the goals, makes the product decisions and tries
> the app out in the browser; there has been no independent human code review and
> no security audit. Details: [How this app is built](#how-this-app-is-built-ai-disclosure).
<!-- /factory:ai-banner -->

Himitsu runs secret polls inside your own Nextcloud. Whoever creates a poll
picks the people who may vote – Nextcloud groups, teams and single accounts
in any mix – and one of seven voting methods, from a simple majority to ranked
choice. Each person has one vote, and the vote is stored without their name:
neither the creator nor the other participants can see who voted for what.

The app was formerly called SecretVote.

![A ballot in Himitsu](docs/screenshots/03-ballot-light.png)

**Status:** version 0.7.0. Himitsu is not in the Nextcloud App Store yet (the
signing certificate is pending); until then it is installed from a release
archive or from source. What changed is in the [changelog](CHANGELOG.md).

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Known limits](#known-limits)
- [Development](#development)
- [How this app is built (AI disclosure)](#how-this-app-is-built-ai-disclosure)
- [Licence](#licence)

Every feature in detail: [`docs/FEATURES.md`](docs/FEATURES.md). What ballot
secrecy protects and what it does not: [`docs/SECURITY-MODEL.md`](docs/SECURITY-MODEL.md).
Settings and limits for administrators: [`docs/ADMIN.md`](docs/ADMIN.md).

## Features

- **Seven voting methods:** simple majority, absolute majority, two-thirds
  majority, resistance poll (systemic consensing), consent, multiple choice and
  ranked choice (instant runoff).
- **Who votes:** any mix of your Nextcloud groups, teams and single accounts,
  yourself included; at least 3 eligible voters, so the vote stays secret.
- **Secret ballot:** votes are stored without a user id; a keyed token only
  prevents voting twice. Server administrators with both database access and
  the instance secret could still tie votes to people – details in
  [`docs/SECURITY-MODEL.md`](docs/SECURITY-MODEL.md).
- **Results** only for participants, and only after the poll has ended: no
  interim results for anybody, not even the creator.
- **Three-step wizard** to create a poll (basics, options, live preview), with
  deadline, minimum turnout and closing by hand.
- **Notifications** for a new poll, a reminder before the deadline and
  "results available", also for the creator; voters are told when a running poll is deleted.
- **CSV export** of the results; deleting a closed poll first sends the result
  to every eligible voter by mail and notification.
- **Access control:** administrators can limit the app to some groups or
  accounts.
- **Languages:** English and German (informal "Du" and formal "Sie").

## Requirements

Nextcloud 34 or 35, PHP 8.2 or newer, and SQLite, PostgreSQL, MariaDB or
MySQL. Nextcloud's background jobs must run (cron recommended): they send
the reminders and the "results available" notifications. The app Teams (technical name `circles`) is optional;
without it, polls use groups and single accounts.

## Installation

Himitsu is not in the App Store yet. To install a release:

1. Download the archive from a release of the
   [GitHub repository](https://github.com/hotochan123/nextcloud-himitsu/releases).
2. Extract it into the `apps/` (or `custom_apps/`) folder of your Nextcloud, so
   the app sits in a folder named `himitsu`.
3. Enable it: `php occ app:enable himitsu` (or on the Apps page). This creates
   the app's database tables.

From source, build the frontend first (`npm ci && npm run build`); details in
[`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md). Access settings are described in
[`docs/ADMIN.md`](docs/ADMIN.md).

## Known limits

The most important ones; the full list is in
[`docs/ADMIN.md`](docs/ADMIN.md#known-limits).

- **Server administrators can break ballot secrecy** if they have the database
  and the instance secret (`config.php` → `secret`). This follows from how
  double voting is prevented and cannot be fixed without changing the design.
- **Database backups and logs from the time a poll is open** can show which
  vote arrived when; votes themselves carry no time and no order.
- **Small groups and unanimous results** reveal how people voted through the
  totals alone.
- **Up to 100 entries** in the list of eligible voters and **50 options** per
  poll; creating polls and voting are rate-limited per account.
- **Not yet:** finer permissions (who may create polls for a group) and a PDF
  export.

## Development

```
npm ci && npm run build     # the bundle in js/
npm test                    # JavaScript unit tests
dev/tally/run.sh            # reference count of all voting methods (Docker)
DB=all dev/it/run.sh        # API integration tests on four databases (Docker)
dev/e2e/run.sh              # browser tests with Playwright (Docker)
```

PHPUnit, translations, the structure, the data model and the release steps are
described in [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## How this app is built (AI disclosure)
<!-- factory:ai-about -->
Himitsu is vibe-coded. The maintainer ([hotochan123](https://github.com/hotochan123))
does not write the code by hand. They set the goals, make the product decisions
and try the app out in the browser. Everything else is written by AI coding
agents:

- all code – PHP, JavaScript/Vue, CSS and the database migrations;
- the tests and the development tools;
- the documentation, including this README, and the translations.

**Tool and models.** The agents run in Anthropic's Claude Code. The private
development history up to this release has 265 commits (merges not
counted), from 16 July 2026 to 26 December 2026. Each commit written by an agent carries a
`Co-Authored-By` trailer naming the model: Claude Opus 5.5 (146 commits), Claude Opus 5.6 (117 commits) and Claude Opus 4.8 (2 commits).

**How a change is made.** The maintainer decides what goes in, in question
rounds with an agent. Each change then runs as one job of an automated
pipeline: an agent writes a short specification with acceptance criteria,
builds the change with tests, runs the checks and reviews its own change; a
second agent that has not seen the work reviews it again for correctness,
security and usability, and only then is it merged. The maintainer tries the
result in the browser before a release.
<!-- /factory:ai-about -->

**Verification.** Himitsu is checked by JavaScript unit tests (`npm test`,
including a check that every text is translated in both German variants), PHP
unit tests with PHPUnit for the tallying of all seven methods, the vote token,
the access rules and the input limits, a second, independently written count of
all seven methods that is compared with the app's on about 19,000 cases, API
integration scenarios against a throwaway Nextcloud on SQLite, PostgreSQL, MariaDB and MySQL (including a check
that the votes table holds no user id), and browser tests with Playwright on
laptop, tablet and phone sizes, light and dark, in English and both German
variants. Integration and browser tests run on Nextcloud 34 and 35. Besides
these, every round builds the bundle, lints all PHP files, validates
`info.xml` against the App Store schema and builds a store archive, signs it
with a throwaway certificate and has Nextcloud's integrity check verify it.
The development pipeline runs all of these checks automatically in every job;
there is no CI in this public repository, and the tests need Docker, so outside
the pipeline they are run by hand.

<!-- factory:ai-outro -->
**History.** This public repository gets one commit per release, exported from
the private development repository; the development history, with the job
files of the pipeline, stays private. The code is the same.

**What this means for you.** All tests and reviews above were written or done
by AI agents of the same kind, so they check the code against the agents' own
reading of the requirements. There has been **no independent human code review
and no security audit.** Evaluate Himitsu yourself before you rely on it,
especially for anything sensitive or open to the internet. Issues and reviews
are welcome ([issue tracker](https://github.com/hotochan123/nextcloud-himitsu/issues)); how to report a
security problem: [`SECURITY.md`](SECURITY.md).
<!-- /factory:ai-outro -->

## Licence

AGPL-3.0-or-later, see [`LICENSE`](LICENSE). Himitsu comes without any
warranty.

Himitsu is an independent project and is not affiliated with any other product
or company of a similar name.
