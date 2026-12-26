<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Himitsu – features in detail

Back to the [README](../README.md). What ballot secrecy protects and what it
does not: [`SECURITY-MODEL.md`](SECURITY-MODEL.md). Settings and limits for
administrators: [`ADMIN.md`](ADMIN.md).

## Voting methods

These rules hold in every method:

- **Whole counts decide**, never a rounded percentage or average. Where the
  rounded turnout or average would read as if the decision were wrong, it is shown
  with more decimals.
- **A tie for first place has no winner and nothing passes:** "Tie between A and B –
  no decision" (more than three tied options are counted instead of named). A tie
  behind the first place changes nothing.
- **Only complete ballots count.** One that does not fit the poll (stored by an older
  version, say) counts neither as a vote nor for the turnout; the result says how many
  there were.
- **A missed minimum turnout makes the result invalid:** "Not valid – minimum turnout
  not reached", no winner, nothing passed, no option marked, whatever the votes say.
  It is reached when the counted ballots are at least the required share of the
  eligible voters: 31 of 47 (65.96 %) do not reach 66 %, 33 of 50 do.
- **Without a vote** the result reads "No votes cast".

Only an option that passed is marked as the winner. The result page, the result mail,
the notification and the CSV export state the verdict in the same words, with the figures
behind it: "Passed: “A” has 2 of 3 votes cast (66.7 %)." or "Rejected – no winner: …".
Percentages have at most one decimal and stand next to their count. Decimals follow the
region of the reader's Nextcloud account, as on the page (66,7 % in Germany).

### Simple majority

- **Wins:** the option with the most votes, however few they are.
- **Percentages:** of the votes cast.
- **Tie:** several options with the most votes – no decision.

### Absolute majority

- **Passes:** the option with more than half of the votes cast. Exactly 50 % is not
  enough.
- **Percentages:** of the votes cast, not of the eligible voters.
- **Tie:** several options with the most votes – no decision. One option ahead without
  the majority: "Rejected".

### Two-thirds majority

- **Passes:** the option with at least two thirds of the votes cast. Exactly two thirds
  are enough (2 of 3, 4 of 6).
- **Percentages:** of the votes cast, not of the eligible voters.
- **Tie:** as with the absolute majority.

### Resistance poll (systemic consensing)

- Everyone rates every option from 0 (no resistance) to 10. The creator sets the highest
  average resistance an option may have (0 to 10, 5 is filled in). The summary before
  creating the poll and the ballot name this limit.
- **Passes:** the option with the lowest average, if that average is not above the limit.
  Exactly at the limit is enough; 751 points from 250 people (3.004) are above a limit of
  3. With 0 only an option nobody resists can pass.
- **Averages:** points divided by the people whose ballot was counted. The verdict names
  the average and the limit ("above the threshold of 3").
- **Tie:** several options with the same lowest average within the limit – no decision.
  If even the lowest average is above the limit, nothing passes, tied or not.
- A slider starts without a value; 0 has to be set like any other. On a phone or tablet
  a slider changes only by a tap or a sideways drag; scrolling over it leaves its value.

### Consent

- Everyone answers every option with consent, reservation or objection; no answer is
  preset.
- **Passes:** each option on its own, when at least one person has responded and nobody
  objects. One objection blocks the option; reservations do not.
- **Numbers:** how many gave each answer. There is no winner among the options and so no
  tie.

### Multiple choice

- Everyone chooses one or more options, up to the number the creator allows (all of them
  unless the creator types a number from 2 to 50).
- **No verdict:** nothing passes or is rejected. The option with the most votes is marked
  "Most votes"; mail, notification and CSV name it with its figures: "Most votes: “A” with 8 of 10 (80 %)."
- **Percentages:** of the participants ("8 of 10 · 80 %"), so they can add up to more
  than 100. A participant is anyone whose ballot was counted.
- **Tie:** when several options share the most votes, none is marked; mail, notification and CSV
  name up to three of them and count more.

### Ranked choice (instant runoff)

- Everyone ranks all options. The ballot starts in the order of the options; it can be
  cast once the voter has moved an option or confirmed that order with "This order is
  fine".
- **Rounds:** each round every ballot counts for its highest option still
  in the race.
- **Wins:** the option with more than half of the ballots in a round. Otherwise exactly
  one option drops out, the one with the fewest votes, and the next round begins.
- **Percentages:** of all counted ballots, the same number in every round: every ballot
  ranks every option, so none is ever used up.
- **Tie for last place:** the one with fewer votes in the round before drops out (looking
  back round by round). If they were tied in every round, a lot decides whose seed comes
  from the poll, so every view of the result shows the same outcome.
- **Who drops out, and why:** a sentence under each round names the option that drops out
  and, after a tie for last place, every option it was tied with and what decided: fewer
  votes in an earlier round, or the lot. The CSV has the same sentences; the result mail
  names the options that dropped out by lot.
- **Tie:** when all remaining options have the same number of votes – no decision.

### Ballots

A ballot is complete or it is refused: a choice of one of the poll's options
(majorities), a value from 0 to 10 for every option (resistance), an answer for
every option (consent), one to the allowed number of different options
(multiple choice), every option ranked exactly once (ranked choice). A consent
poll has 1 to 50 options, the other methods 2 to 50. In consent and
resistance polls "Cast binding vote" stays locked until every option has an answer;
the note above it counts the open ones and "Show" leads to the next and
frames it. In a ranked choice it stays locked until the voter has moved an option or
pressed "This order is fine" in the same note. The confirm
dialog lists every answer.

Before something that cannot be undone (casting a vote, closing or deleting a poll,
discarding a draft) a small dialog asks, on a phone too: a box in the middle whose title and
buttons stay in view while a long text scrolls. Cancel, the close button and Escape
lead back to the button that opened it, also for the keyboard.

Everything works with the keyboard alone: after each action the focus is where one goes on, such as the result after closing
a poll or the first poll added by "Show more".

## Eligible voters

- Any mix of your own Nextcloud groups, teams and single accounts. People are
  found with Nextcloud's people search, as when sharing; the administrators'
  sharing settings apply.
- To vote yourself, pick the entry "Me (name)" at the top of the list; it is
  not preselected. Your groups follow, then your teams, each in alphabetical order.
- Each account has one vote, even if it is in several of the chosen groups.
- Only accounts that can vote count: enabled ones that may use Himitsu (if an
  administrator limits the app, see [ADMIN.md](ADMIN.md#settings)). All others
  in the chosen groups count neither for the minimum of 3 nor for the turnout and
  get no notification or result mail; the people search does not offer them and says
  so when it finds nobody. A search that fails says so and can be tried again.
  The list offers only who is not picked yet and stays open, so one search can give
  several people; when all it finds are picked already, it says so. People are
  offered only for the text in the field: as soon as it changes, those of the
  earlier search are gone, also before the server has answered. The same goes
  for the two fields of the admin page.
  A name typed but not picked is named below its field once one leaves it, in the
  wizard and on the admin page. The admin page lists groups and the people found by name.
  The wizard says how many accounts do not count, never which.
- Groups and teams count their members live while the poll is open; single
  accounts are fixed from the start of the poll.
- When a poll closes, by hand or at its deadline, it keeps the time and its
  number of eligible voters. Turnout and minimum turnout of a closed poll do not
  change when people join or leave afterwards. Whoever voted and left the group
  before closing still counts. Polls closed before Himitsu kept this count
  against today's members and show "Closed" without a date.
- A poll is closed from its deadline on, even before the background job has run: no
  more votes, and the results are there. The first result shown after the deadline
  (or else the background job) fixes the number of eligible voters. A page left
  open past the deadline switches to the results by itself, and says so when an
  answered ballot was not cast; a poll list left open moves the poll to "Closed polls".
- The search of the poll list looks through open and closed polls; when only closed
  polls match, they are shown unfolded at once. Going back from a poll, the list is as it
  was left: search, filter, unfolded parts and scroll position. A reload clears search
  and filter. The filter "Open for you" shows only polls you may vote in, so not one you
  created for others.
- At least 3 eligible voters, so that the vote stays secret. If a group shrinks
  afterwards, the poll goes on.
- Everybody involved sees whom the poll is for ("For: …"); who has voted stays
  secret.

### Teams

The app Teams (technical name `circles`) is an optional soft dependency (checked with
`class_exists`). If it is not installed, only Nextcloud groups and
single accounts are available as sources of eligible voters – the app works
anyway.

Who counts as a member of a team: every account that has accepted its
membership, directly or through a group or another team inside it. Invited and
requesting accounts, mail addresses, contacts and accounts of other servers do
not count.

## Creating a poll

A three-step wizard: basics (title, description, method, deadline), options,
and a live preview of the ballot with title and description. Besides that:

- **Deadline** with quick choices (for example "In 1 week"); polls can also be
  closed by hand.
- **Mistakes are named at the field** while typing, and "Next" stays locked and names
  the fields until they are corrected: a deadline in the past or typed only in part,
  a text, option list or voter list over its limit (see
  [ADMIN.md](ADMIN.md#known-limits)), a minimum turnout that is not a whole percentage
  from 0 to 100, a limit for multiple choice below 2 or above 50. A deadline that passes while the wizard is open is named, too, and so
  is a name typed under "Eligible voters" but not picked from the list.
- **The limit for multiple choice stays as typed**, whatever happens to the options. The
  field starts empty, which means that all options may be ticked; it says so, and the
  summary before creating names the limit ("2 of 5" or "all"). When
  fewer options are filled in than it allows, step 2 says so, and all of them may be ticked.
- **Own groups and teams that could not be loaded** are named below "Eligible voters",
  with "Try again", and in the open list, also below the people found. People can be
  searched for and picked meanwhile.
- **Nothing typed is lost by accident**: closing a wizard with anything in it asks
  "Discard draft?" first, also by the browser's back button; a reload or another address
  lets the browser ask. While the poll is being created the wizard stays open, so
  a failed attempt can be repeated.
- **Minimum turnout** (optional): when it is missed, the result is "Not valid –
  minimum turnout not reached" in every voting method: no winner, nothing passed,
  whatever the votes say. The vote counts stay visible.
  The counts decide, not the rounded percentage: 31 of 47 do not reach 66 %.

## Results only after the end

Nobody sees a result, a CSV export or a count of votes while a poll is open:
not the voters after their own vote, and not the creator. This holds for every
poll and cannot be switched off, because two interim results before and after
one vote would show how that person voted. The poll page says so. The one exception is
the dialog in which the creator deletes a running poll: it says how many votes will be lost. The results
are there for all participants as soon as the poll closes, by hand or at its
deadline.

## Secret ballot

Votes are stored pseudonymously, without a user id. A token computed with HMAC from the poll
id and the user id, keyed with Nextcloud's server-side secret, prevents voting
twice without tying the vote to a person. The limits of this protection are in
[`SECURITY-MODEL.md`](SECURITY-MODEL.md).

## Notifications and mail

- A notification for a new poll, a reminder once a poll closes within the
  next 24 hours, and "results available" after it closes; when the deadline closes it, the
  creator hears so too, whether they may vote or not.
- When a running poll is deleted, all eligible voters are told that it was deleted before it ended and that
  there is no result, in the same words whether anybody had voted or not.
- When a closed poll is deleted, the aggregated result is first sent to all
  eligible voters, by mail and as an in-app notification, each in their own
  language. The notification says that the full result comes by mail only when the mail to that account
  was sent; without an email address, or when sending failed, it holds the short result alone. Both
  delete dialogs say beforehand that accounts without an address only get the short result.

## Deleted accounts

When an account is deleted, its open polls close and everybody eligible can read
the result. Administrators can delete polls without a creator on the settings page,
where they see only number and day of creation. A new account with the same user id inherits
nothing. Details in [`ADMIN.md`](ADMIN.md#deleted-accounts).

## Export

The results as CSV, for a closed poll with the day it closed, the voting method, the verdict
and the count and share of every option. Cells that begin with `=`, `+`, `-` or `@` get a leading
apostrophe, so spreadsheet programs show them as text and do not run them as
formulas. When the poll was deleted meanwhile, or you are no longer part of it, the page
says "Poll not found", as it does when you vote, close or delete.

## Languages

English and German, following the language setting of your own Nextcloud
account: interface, admin page, error messages, notifications, result mail and
CSV headers. "Deutsch (Du)" uses the informal "du", "Deutsch (Förmlich: Sie)"
the formal "Sie"; every other language shows English.

## Planned

- Finer permissions (for example who may create polls for a group).
- PDF export of the results (CSV export exists).
