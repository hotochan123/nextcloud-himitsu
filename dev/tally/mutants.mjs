// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Wrong copies of the server code, one mistake each: the check is only worth something when it notices every one.
 * `find` has to occur exactly once in the file. When a change to the code makes an entry miss, put the same mistake
 * into the new code here; drop an entry only together with its rule.
 */
const TALLY = 'Service/TallyService.php'
const POLLS = 'Service/PollService.php'
const BALLOTS = 'Service/BallotValidator.php'

export const MUTANTS = [
	{ name: 'exactly half is an absolute majority', file: TALLY, find: 'return $count * 2 > $total;', put: 'return $count * 2 >= $total;' },
	{ name: 'two thirds need more than two thirds', file: TALLY, find: 'return $count * 3 >= $total * 2;', put: 'return $count * 3 > $total * 2;' },
	{ name: 'two thirds are 67 %', file: TALLY, find: 'return $count * 3 >= $total * 2;', put: 'return $count * 100 >= $total * 67;' },
	{ name: 'a majority tie has a winner', file: TALLY, find: "count($leadingIds) > 1 => self::OUTCOME_TIE,\n            $enough", put: '$enough' },
	{ name: 'resistance has to be below the limit', file: TALLY, find: '$sums[$id] * 10 <= $limit', put: '$sums[$id] * 10 < $limit' },
	{ name: 'resistance decided on the rounded average', file: TALLY, find: '$sums[$id] * 10 <= $limit * $n[$id]', put: 'round($sums[$id] / $n[$id], 2) * 10 <= $limit' },
	{ name: 'lowest resistance picked on rounded averages', file: TALLY, find: '$sums[$id] * $n[$best] <=> $sums[$best] * $n[$id]', put: 'round($sums[$id] / $n[$id], 1) <=> round($sums[$best] / $n[$best], 1)' },
	{ name: 'averages always with two decimals', file: TALLY, find: '$digits < DisplayRounding::MAX_DIGITS', put: '$digits < 2' },
	{ name: 'one objection does not block', file: TALLY, find: '$counts[Constants::CONSENT_OBJECTION] === 0', put: '$counts[Constants::CONSENT_OBJECTION] <= 1' },
	{ name: 'consent without any answer', file: TALLY, find: '$responses > 0 && ', put: '' },
	{ name: 'multiple choice as a share of all ticks', file: TALLY, find: '$this->withShare($this->countsWithText($options, $counts), $respondents)', put: '$this->withShare($this->countsWithText($options, $counts), array_sum($counts))' },
	{ name: 'a tie for most votes is marked', file: TALLY, find: 'count($mostChosen) === 1 ?', put: '$mostChosen !== [] ?' },
	{ name: 'shares as whole percentages', file: TALLY, find: "round($c['count'] / $total * 100, 1)", put: "round($c['count'] / $total * 100)" },
	{ name: 'half of the ballots win the runoff', file: TALLY, find: 'if ($c * 2 > $total)', put: 'if ($c * 2 >= $total)' },
	{ name: 'everyone tied for last drops out together', file: TALLY, find: 'fn ($id) => $id !== $eliminated', put: 'fn ($id) => $counts[$id] !== $min' },
	{ name: 'a tie for last looks back one round only', file: TALLY, find: '$j >= 0 && count($tied) > 1', put: '$j >= max(0, count($history) - 2) && count($tied) > 1' },
	{ name: 'the first option instead of a lot', file: TALLY, find: '[$this->drawLot($pollId, count($history), $tied)]', put: '[min($tied)]' },
	{ name: 'the lot depends on the votes', file: TALLY, find: '$this->drawLot($pollId,', put: '$this->drawLot($pollId + count($rankings),' },
	{ name: 'all remaining options tied, one is drawn out', file: TALLY, find: 'if (max($counts) === $min)', put: 'if (false)' },
	{ name: 'passed although the minimum turnout is missed', file: TALLY, find: "$result['passed'] = false;", put: '' },
	{ name: 'consent passed although the minimum turnout is missed', file: TALLY, find: "$result['options'][$i]['passed'] = false;", put: '' },
	{ name: 'most votes marked although the minimum turnout is missed', file: TALLY, find: "$result['mostChosenOptionId'] = null;", put: '' },
	{ name: 'minimum turnout decided on the rounded percentage', file: POLLS, find: '$votedCount * 100 >= $quorum * $eligibleCount', put: 'round($votedCount * 100 / $eligibleCount) >= $quorum' },
	{ name: 'ballots that do not fit count for the turnout', file: POLLS, find: "$votedCount = $result['countedBallots'];", put: '$votedCount = count($votes);' },
	{ name: 'a ranking of only some options counts', file: BALLOTS, find: ' || count($value) !== count($optionIds)) {\n            throw $this->unfit();\n        }\n        $this->distinctOptions', put: ') {\n            throw $this->unfit();\n        }\n        $this->distinctOptions' },
	{ name: 'a resistance of 11 counts', file: BALLOTS, find: '$v <= 10', put: '$v <= 11' },
	{ name: 'more options than allowed count', file: BALLOTS, find: 'count($value) > $max', put: 'false' },
]
