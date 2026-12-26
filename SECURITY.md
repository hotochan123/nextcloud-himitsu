<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Security policy

## Status of the code

Himitsu is written by AI coding agents (Anthropic's Claude Code), not by hand.
It has had no independent human code review and no security audit. What ballot
secrecy protects and what it does not is described in
[`docs/SECURITY-MODEL.md`](docs/SECURITY-MODEL.md), the remaining limits under
"Known limits" in [`docs/ADMIN.md`](docs/ADMIN.md#known-limits). Please
evaluate Himitsu yourself before you rely on it. Details:
[How this app is built](README.md#how-this-app-is-built-ai-disclosure).

## Reporting a vulnerability

Please do not describe a security problem in a public issue.

- **Preferred:** GitHub's private vulnerability reporting – "Report a
  vulnerability" on the repository's
  [Security tab](https://github.com/hotochan123/nextcloud-himitsu/security).
- **If that button is not there** (for example because private reporting has
  been switched off): open an
  [issue](https://github.com/hotochan123/nextcloud-himitsu/issues) that only
  says you have found a security problem and asks for a private way to send the
  details – no description, no proof of concept. The maintainer will answer
  with a contact.

Helpful in a report: the Himitsu version or commit, the Nextcloud version and
database, what an attacker needs (a Nextcloud account, being an eligible voter
or the creator of a poll, administrator rights, database access, …), the steps
to reproduce and the effect.

Himitsu is maintained by one person. There is no bug bounty and no guaranteed
response time; fixes go into the next release, and only the newest release is
supported.

## Scope

In scope:

- the app in this repository: the PHP code, the templates, the JavaScript
  bundle and its sources;
- the pages and the API, the background job, the notifications, the result
  mail and the CSV export;
- anything that ties a vote to a person beyond what
  [`docs/SECURITY-MODEL.md`](docs/SECURITY-MODEL.md) states, or shows results
  to someone who should not see them yet;
- a way around a protection or limit that the documentation describes, for
  example the minimum of 3 eligible voters, the rate limits or the access
  restriction of the admin settings.

Out of scope:

- Nextcloud server itself and other apps – please report those to Nextcloud
  (<https://nextcloud.com/security/>);
- the configuration of your web server or proxy;
- the limits [`docs/SECURITY-MODEL.md`](docs/SECURITY-MODEL.md) and
  [`docs/ADMIN.md`](docs/ADMIN.md#known-limits) document as known, for example
  that server administrators with the database and the instance secret can
  tie votes to people, or that small groups reveal votes through the totals;
- the tools under `dev/` and `tests/`, which are not part of a release.
