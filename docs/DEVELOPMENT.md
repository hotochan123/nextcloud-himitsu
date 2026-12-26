<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Himitsu – development

Back to the [README](../README.md).

## Development environment

1. Copy or clone the repository to `nextcloud/apps/himitsu`.
2. Build the frontend:
   ```bash
   cd apps/himitsu
   npm ci
   npm run build
   ```
   (`npm run dev` builds without minification, `npm run watch` rebuilds on
   every change.)
3. Enable the app:
   ```bash
   php occ app:enable himitsu
   ```
   This runs the migrations, which create the four tables `himitsu_polls`,
   `himitsu_options`, `himitsu_votes` and `himitsu_voters`.

## Structure

| Part | Where |
|---|---|
| Server | `lib/`: controllers (`PollApiController`, `AdminApiController`, `PageController`), services (poll, voters, tally, access, anonymization, export, notifications, result mail, voter backfill), mappers, the background job `CloseExpiredPollsJob`, migrations; `appinfo/routes.php`, `templates/` |
| Client | `src/`: Vue 3 with `@nextcloud/vue` 9 and vue-router; poll list, poll detail, create wizard, vote form, results and admin settings; client rules in `src/pollRules.js` and `src/apiClient.js`. Built with webpack into `js/` (not in git) |
| Translations | `l10n/` |
| Tests | `tests/` (PHPUnit), `src/**/*.test.js` (JavaScript), `dev/tally/` (reference count), `dev/it/` (integration), `dev/e2e/` (browser) |

## Data model

| Table | Holds |
|---|---|
| `himitsu_polls` | a poll: title, description, method, deadline, status, minimum turnout, threshold, reminder sent, and from closing on the time and the number of eligible voters (the column `hide_results` of older versions is unused) |
| `himitsu_options` | the options of a poll |
| `himitsu_votes` | the votes, with a token `HMAC(pollId + ':' + uid)` instead of a user id (see [`SECURITY-MODEL.md`](SECURITY-MODEL.md)) |
| `himitsu_voters` | who may vote: groups, teams and single accounts with display names – never who has voted |

## Tests

| What | Command |
|---|---|
| JavaScript unit tests | `npm test` |
| PHP unit tests | `dev/unit/run.sh` (PHPUnit with `tests/phpunit.xml`, in a PHP container without the module `intl` and in one with it; needs `composer install` once, factory check `php-unit`) |
| Tally reference (a second, independent count of all seven voting methods compared with the server's; after a changed rule, change `reference.mjs` by hand from [`FEATURES.md`](FEATURES.md#voting-methods), never from the PHP code) | `dev/tally/run.sh` |
| Integration (API on SQLite, PostgreSQL, MariaDB, MySQL) | `DB=all dev/it/run.sh`, see [`dev/it/README.md`](../dev/it/README.md) |
| Browser E2E (Playwright; laptop, tablet, phone; light and dark; English, German Du and Sie) | `dev/e2e/run.sh`, see [`dev/e2e/README.md`](../dev/e2e/README.md) |
| Store archive (signable, passes the integrity check) | `dev/store/check.sh` after `npm run build` |
| Acceptance data set (as on a real server, for the acceptance run before a release) | `dev/abnahme/seed.sh <ns>` into a running nc-factory dev stack, then `dev/abnahme/pages-check.sh <ns>`, see [`dev/abnahme/README.md`](../dev/abnahme/README.md) |

Integration and browser tests start their own throwaway Nextcloud in Docker
(Nextcloud 34 by default, `IMAGE=nextcloud:35.0.1-apache` for 35).

## Translations

Source texts are English (`t('himitsu', …)` in the client, `$l->t()` on the
server). The German texts are in `l10n/de.json` (informal "Du") and
`l10n/de_DE.json` (formal "Sie"); after editing them run
`node dev/l10n/build.mjs`, which writes `de.js` and `de_DE.js`. `npm test`
checks that every source text is translated in both files, that both have the
same texts and placeholders, and that `de_DE.json` never uses the informal
"du".

## Release

How a release is built, signed and published to the App Store, and how the
store screenshots are made, is described (in German) in
[`RELEASE.md`](RELEASE.md).

## Design documents

`Design-Brief.md`, `UX-Uebergabe.md` and `design/` hold the design briefs and
handoffs of earlier redesign rounds (in German).
