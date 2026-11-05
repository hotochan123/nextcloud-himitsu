<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Himitsu – security and anonymity (threat model)

Back to the [README](../README.md). How to report a security problem:
[`SECURITY.md`](../SECURITY.md).

## How votes stay anonymous

The anonymity of the votes rests on this: the table `himitsu_votes` holds
**no user id**, only a token `HMAC(pollId + ':' + uid)`, keyed with
Nextcloud's server-side instance secret. The token prevents voting twice and
cannot be reversed.

## What this protects and what it does not

- ✅ **Other participants and the creator** cannot tie single votes to a
  person – they only see aggregated results.
- ✅ **Access to the database alone, without the instance secret,** does not
  allow tying votes to people (the token is a hash).
- ⚠️ **Server administrators with access to the database AND the instance
  secret** (`config.php` → `secret`) can recompute the token for every
  eligible uid and so de-anonymise votes. This is inherent to the design: a
  deterministic token is needed to prevent double voting. Whoever does not
  trust the server administration has no cryptographically verifiable
  guarantee of ballot secrecy.
- ⚠️ With **very small groups of voters** or **unanimous results** the
  aggregated result reveals how people voted anyway (inherent, cannot be
  fixed). That is why Himitsu requires at least 3 eligible voters when a poll
  is created; if a group shrinks afterwards, the poll goes on.
- ℹ️ `himitsu_voters` stores **who may vote** (groups, Circles, single
  accounts with their display names), never who has voted. Everybody involved
  in the poll sees this list.

## Access protection of the API

- Results (`/results`) are only available to **participants** (eligible
  voters or the creator), and only after the poll is **closed** or after the
  participant's **own vote** (with "Show results only after the poll has
  ended": only after closing).
- `create` and `vote` are rate-limited per user; the lengths of title and
  options and the number of options are limited on the server (see
  [`ADMIN.md`](ADMIN.md#known-limits)).
- If an administrator limits Himitsu to some groups or accounts, the app and
  its API are only available to them (and to administrators).
