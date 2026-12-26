<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Acceptance data set

Data as on a real server for the acceptance run before every release (nc-factory `factory/RULES.md`,
"Acceptance run before every release"): the poll list, the ballots with their confirmation dialog, the results and
the admin page are all longer than the window, with long German text and many accounts with hex IDs.

```
{nc-factory}/factory/devstack.sh up himb 18645 himitsu=.   # after npm run build
dev/abnahme/seed.sh himb                                  # ≈ 3 min the first time, under a minute afterwards
dev/abnahme/pages-check.sh himb                           # every page opens with the data (Playwright container)
```

`factory.json` names both: `abnahme.seed` (`["dev/abnahme/seed.sh", "{ns}"]`) and `abnahme.pages`, every page a
user can open, with placeholders `{poll:<key>}` that the seed resolves (printed at its end and written to
`dev/abnahme/.state/<ns>-pages.json`, git-ignored). The app pages use the pretty URL `/apps/himitsu/…`, which the
dev stack serves.

## What it loads

- 230 accounts with 32-digit hex IDs (as OIDC/Entra hand them out) and German display names up to 60 characters,
  password as alice's (`factory/devstack.sh env <ns>`), in 12 groups with long names; the big one,
  "Mitgliederversammlung der Wohnungsbaugenossenschaft Süd eG", holds all of them and alice and bob.
- 44 polls, titles of 63 to 181 characters, owned by alice and 14 hex accounts:
  - 18 closed ones of all seven modes, each with exactly 200 votes (alice's included where she voted), among them
    a ranked choice with 15 options and runoff rounds, a resistance poll with 12, a consent with 8 motions and a
    two-thirds majority with a quorum;
  - 26 open ones of all seven modes, among them the ranked choice with 15 options of long German text (up to 217
    characters) and the resistance poll with 12, both still to vote for alice; nine with 10 to 120 votes in, alice
    voted in five; one of alice's with 90 single hex accounts as eligible voters; deadlines none, in 2 days, in 3 weeks;
  - four for a group without alice, so she sees 40.
- The admin's access setting restricted to the 12 groups and 40 single hex accounts: carol is locked out.
- It prints the figures, counted on the server, and the resolved pages.

## How

- `seed.sh` checks the namespace (never `try`) and the stack, and hands its address and the passwords of alice and
  admin to `seed.mjs` in the environment; `data.mjs` is the plan, pure and deterministic.
- Accounts and groups go through the provisioning API (admin); polls, votes, closing and the access list through
  Himitsu's own API as the person who does it, so the tallies and vote tokens are the server's own. Each account
  gets an app password for the run (checking a login password costs Nextcloud a slow hash on every request) that is
  removed again at the end. Nextcloud's rate limits (create 30, vote 60 per hour and account) are met by clearing
  the limiter's keys in the stack's own Redis and retrying a 429.
- Idempotent: a poll is known by its owner and title. A missing one is created, missing votes are cast again ("A
  vote has already been cast" counts as done) and a poll the plan has closed is closed. Nothing is deleted (deleting
  a closed poll mails its result to every voter). A stack brought up again gives the accounts alice's new password.
- `pages-check.sh` logs in as the page's account, opens each page at 1366×768, waits for the plan's text and
  measures the tallest scroll area; it votes, closes and saves nothing.
