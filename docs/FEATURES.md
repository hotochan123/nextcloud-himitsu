<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Himitsu – features in detail

Back to the [README](../README.md). What ballot secrecy protects and what it
does not: [`SECURITY-MODEL.md`](SECURITY-MODEL.md). Settings and limits for
administrators: [`ADMIN.md`](ADMIN.md).

## Voting methods

- **Simple majority** – the option with the most votes wins.
- **Absolute majority** – an option needs more than 50 % of the votes cast.
- **Two-thirds majority** – an option needs at least two thirds of the votes
  cast (2 of 3 or 4 of 6 votes are enough).
- **Resistance poll** (systemic consensing) – everyone rates each option from
  0 to 10 by how much they object to it; the creator sets the highest average
  resistance an option may have.
- **Consent** – everyone answers with consent, reservation or objection.
- **Multiple choice** – several options can be chosen; the points add up.
- **Ranked choice** – voters rank the options; counted by instant runoff.

## Eligible voters

- Any mix of your own Nextcloud groups, Circles and single accounts. People are
  found with Nextcloud's people search, as when sharing; the administrators'
  sharing settings apply.
- To vote yourself, pick the entry "Me (name)" at the top of the list; it is
  not preselected.
- Each account has one vote, even if it is in several of the chosen groups.
- Groups and Circles count their members live; single accounts are fixed from
  the start of the poll.
- At least 3 eligible voters, so that the vote stays secret. If a group shrinks
  afterwards, the poll goes on.
- Everybody involved sees whom the poll is for ("For: …"); who has voted stays
  secret.

### Circles

The Circles integration is an optional soft dependency (checked with
`class_exists`). If the Circles app is not installed, only Nextcloud groups and
single accounts are available as sources of eligible voters – the app works
anyway.

## Creating a poll

A three-step wizard: basics (title, description, method, deadline), options,
and a live preview of the ballot. Besides that:

- **Deadline** with quick choices (for example "In 1 week"); polls can also be
  closed by hand.
- **Minimum turnout** (optional): the result shows whether it was reached.
- **Show results only after the poll has ended:** nobody, not even the
  creator, sees interim results. Without it, eligible voters see the results
  as soon as they have voted themselves.

## Secret ballot

Votes are stored without a user id. A token computed with HMAC from the poll
id and the user id, keyed with Nextcloud's server-side secret, prevents voting
twice without tying the vote to a person. The limits of this protection are in
[`SECURITY-MODEL.md`](SECURITY-MODEL.md).

## Notifications and mail

- A notification for a new poll, a reminder once a poll closes within the
  next 24 hours, and "results available" after it closes.
- When a closed poll is deleted, the aggregated result is first sent to all
  eligible voters, by mail and as an in-app notification, each in their own
  language.

## Export

The results as CSV. Cells that begin with `=`, `+`, `-` or `@` get a leading
apostrophe, so spreadsheet programs show them as text and do not run them as
formulas.

## Languages

English and German, following the language setting of your own Nextcloud
account: interface, admin page, error messages, notifications, result mail and
CSV headers. "Deutsch (Du)" uses the informal "du", "Deutsch (Förmlich: Sie)"
the formal "Sie"; every other language shows English.

## Planned

- Finer permissions (for example who may create polls for a group).
- PDF export of the results (CSV export exists).
