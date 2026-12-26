# Changelog

## [Unreleased]

## [0.7.0] – 2026-12-26

First release in the Nextcloud App Store, for Nextcloud 34 and 35.

### Added
- Eligible voters can be any mix of your groups, teams and single accounts,
  found with Nextcloud's own user search. "Me" puts yourself on the list.
  Every account has one vote, even when it is in several of the groups.
- English and German. Every text, notification, mail and CSV file follows the
  language of the account; formal German is included.
- Ranked choice says below each round which option leaves and why, also when a
  tie was decided by an earlier round or by lot.
- When an account is deleted, its open polls end and the voters are told.
  Administrators can delete polls whose creator no longer exists.

### Changed
- Results and the CSV export are available only after a poll has ended, for
  everyone including the creator. Interim results could give single votes away.
- A poll is closed from the minute of its deadline and keeps its list of
  eligible voters from then on: turnout no longer changes when people join or
  leave a group later.
- Consent and resistance poll start without a preset answer; you can vote once
  you have answered every option. In ranked choice you move an option or confirm
  that the order is right.
- A resistance poll with the limit 0 now accepts only options without any
  resistance; before, 0 or an empty field counted as 5. This also applies to
  polls created earlier, so the verdict of an old poll can change.
- When the minimum turnout is missed, the result is "Not valid" in every voting
  method, without a winner.
- Multiple choice shows how many participants chose each option ("8 of 10 ·
  80 %") instead of the share of all ticks.
- Page, mail, notification and CSV state a result in the same words and numbers.
- The "New poll" wizard points out problems right at the field and asks before
  a draft is dropped, also with the browser's back button.
- Nextcloud versions before 34 are no longer supported.

### Fixed
- Ranked choice could name the wrong winner, because all options with the
  fewest votes left at once. Now one leaves per round and its votes move on.
- A tie or a poll without votes no longer has a winner. A two-thirds majority
  passes at exactly two thirds. Minimum turnout and the limit of a resistance
  poll are compared exactly, not rounded.
- Polls for a Nextcloud team reach its members.
- Disabled accounts and accounts without access to Himitsu no longer count as
  eligible voters.
- After jumping in the browser history from one poll to another, "Close" and
  "Delete" act on the poll you see.
- When loading or saving fails, Himitsu says so where it happened and offers
  "Try again".
- Multiple choice without a limit you set allows every option, and the wizard now
  says so. Before, it showed a limit of 2 that did not apply.
- Long texts, ballots and dialogs fit on phones and tablets, and everything can
  be reached with the keyboard.

### Security
- The server checks every ballot. A crafted ballot could count one person
  several times or break the result page.
- Votes no longer carry the time they were cast, and their order in the
  database is shuffled every few minutes, so they can no longer be matched with
  the times in server logs. Existing votes are shuffled after the update. What
  a server administrator could still find out is described in the README.
- An error while voting no longer writes the account together with its ballot
  to the Nextcloud log.
- Accounts can no longer find out how many polls exist that are not theirs.
- Titles and options that start with a formula character are neutralised in the
  CSV export.
