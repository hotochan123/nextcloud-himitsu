<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\Vote;

/**
 * Reine Auszählungslogik, unabhängig von Datenbank/HTTP. Erwartet die Payloads
 * der Vote-Entities bereits als assoziative Arrays (json_decode'd).
 *
 * Erwartete Payload-Struktur je Modus (vom Frontend gesendet):
 *  - simple_majority / absolute_majority / two_thirds_majority:
 *        { "optionId": int }
 *  - resistance (Widerstandsabfrage, 0=kein Widerstand .. 10=Veto):
 *        { "scores": { "<optionId>": int(0..10), ... } }
 *  - consent (Konsent je Option):
 *        { "consent": { "<optionId>": "yes"|"reservation"|"objection", ... } }
 *  - multiple_choice:
 *        { "selected": [optionId, ...] }
 *  - ranked_choice (beste zuerst):
 *        { "ranking": [optionId, ...] }
 */
class TallyService {
    /** Exactly one option in first place, and it meets what the method asks for. */
    public const OUTCOME_PASSED = 'passed';
    /** The first place misses the required majority or is above the allowed resistance. */
    public const OUTCOME_REJECTED = 'rejected';
    /** Several options in first place: no winner, nothing passed. */
    public const OUTCOME_TIE = 'tie';
    /** No counted ballot. */
    public const OUTCOME_NO_VOTES = 'no_votes';
    /** Closed without reaching the minimum turnout: whatever the votes say, no winner and nothing passed. */
    public const OUTCOME_NOT_VALID = 'not_valid';
    /** Still open and the minimum turnout not reached yet: nothing is decided so far. */
    public const OUTCOME_TURNOUT_PENDING = 'turnout_pending';

    public function __construct(
        private BallotValidator $ballots = new BallotValidator(),
    ) {
    }

    /**
     * @param PollOption[] $options
     * @param Vote[] $votes
     * @param int $eligibleVoterCount Anzahl Wahlberechtigter (für Quoren)
     * @param int $thresholdPercent modusabhängiger Schwellwert
     * @param int $maxSelections multiple choice limit of the poll (0 = all options)
     * @param int $pollId seed of the lot that breaks a ranked-choice tie for last place (reproducible per poll)
     * @return array the result; 'countedBallots' = number of ballots that fit the poll and were counted.
     *     The verdict is the same three fields in every method:
     *     'outcome'          one of the OUTCOME_* constants, or null when the method decides per option
     *                        (consent) or not at all (multiple choice) and there are votes
     *     'leadingOptionIds' the options in first place (several = tied), empty without votes or with outcome null
     *     'winnerOptionId'   the one leading option, only when it passed
     *     Multiple choice also has 'mostChosenOptionId': the one option most participants chose, a mark and
     *     no verdict; null when several share that place, nobody voted or the minimum turnout is missed.
     *     The minimum turnout is not known here: withoutDecision() replaces the verdict when it is missed.
     */
    public function tally(string $mode, array $options, array $votes, int $eligibleVoterCount, int $thresholdPercent, int $maxSelections = 0, int $pollId = 0): array {
        // Only ballots that fit the poll count: a malformed one stored by an older version is skipped
        // instead of breaking results, export and deleting for everyone.
        $optionIds = array_map(fn (PollOption $o) => $o->getId(), $options);
        $payloads = [];
        foreach ($votes as $v) {
            $ballot = $this->ballots->tryNormalize($mode, $optionIds, $maxSelections, $v->getPayload());
            if ($ballot !== null) {
                $payloads[] = $ballot;
            }
        }

        $result = match ($mode) {
            Constants::MODE_SIMPLE_MAJORITY => $this->tallySingleChoice($options, $payloads, false, 0),
            Constants::MODE_ABSOLUTE_MAJORITY => $this->tallySingleChoice($options, $payloads, true, 50),
            Constants::MODE_TWO_THIRDS => $this->tallySingleChoice($options, $payloads, true, 67),
            Constants::MODE_RESISTANCE => $this->tallyResistance($options, $payloads, $thresholdPercent),
            Constants::MODE_CONSENT => $this->tallyConsent($options, $payloads),
            Constants::MODE_MULTIPLE_CHOICE => $this->tallyMultipleChoice($options, $payloads),
            Constants::MODE_RANKED_CHOICE => $this->tallyRankedChoice($options, $payloads, $pollId),
            default => throw new \InvalidArgumentException('Unknown voting method: ' . $mode),
        };
        $result['countedBallots'] = count($payloads);
        return $result;
    }

    /**
     * The same counts without a decision, in every method: for a poll that missed its minimum turnout.
     * The 'passed' of a resistance option stays: it says that the average is within the limit, a measure
     * and no verdict.
     *
     * @param array $result of tally()
     * @param string $outcome OUTCOME_NOT_VALID or OUTCOME_TURNOUT_PENDING
     */
    public function withoutDecision(array $result, string $outcome): array {
        $result = array_merge($result, $this->verdict($outcome));
        if ($result['type'] === 'single_choice') {
            $result['passed'] = false;
        }
        if ($result['type'] === 'multiple_choice') {
            $result['mostChosenOptionId'] = null;
        }
        if ($result['type'] === 'consent') {
            foreach ($result['options'] as $i => $option) {
                $result['options'][$i]['passed'] = false;
            }
        }
        return $result;
    }

    /**
     * The verdict fields of a result (see tally()).
     *
     * @param int[] $leadingIds
     */
    private function verdict(?string $outcome, array $leadingIds = []): array {
        return [
            'outcome' => $outcome,
            'leadingOptionIds' => $leadingIds,
            'winnerOptionId' => $outcome === self::OUTCOME_PASSED ? $leadingIds[0] : null,
        ];
    }

    // -- Einfache / absolute / Zweidrittelmehrheit ---------------------------

    private function tallySingleChoice(array $options, array $payloads, bool $requiresThreshold, int $thresholdPercent): array {
        $counts = $this->zeroCounts($options);
        $total = 0;

        foreach ($payloads as $p) {
            $optionId = $p['optionId'] ?? null;
            if ($optionId !== null && array_key_exists($optionId, $counts)) {
                $counts[$optionId]++;
                $total++;
            }
        }

        $leadingCount = $counts !== [] ? max($counts) : 0;
        $leadingIds = $total > 0 ? array_keys($counts, $leadingCount, true) : [];
        // Decided on whole counts, never on the rounded percentage (2 of 3 votes is 66.7 %).
        $enough = !$requiresThreshold || match ($thresholdPercent) {
            50 => $this->strictlyOverHalf($leadingCount, $total),
            67 => $this->atLeastTwoThirds($leadingCount, $total),
        };
        $outcome = match (true) {
            $total === 0 => self::OUTCOME_NO_VOTES,
            count($leadingIds) > 1 => self::OUTCOME_TIE,
            $enough => self::OUTCOME_PASSED,
            default => self::OUTCOME_REJECTED,
        };

        return [
            'type' => 'single_choice',
            'totalVotes' => $total,
            'counts' => $this->withShare($this->countsWithText($options, $counts), $total),
            'leadingPercent' => $total > 0 ? round(($leadingCount / $total) * 100, 1) : 0.0,
            'requiredPercent' => $requiresThreshold ? $thresholdPercent : null,
            'passed' => $outcome === self::OUTCOME_PASSED,
        ] + $this->verdict($outcome, $leadingIds);
    }

    private function strictlyOverHalf(int $count, int $total): bool {
        return $count * 2 > $total;
    }

    private function atLeastTwoThirds(int $count, int $total): bool {
        return $count * 3 >= $total * 2;
    }

    // -- Widerstandsabfrage / systemisches Konsensieren -----------------------

    private function tallyResistance(array $options, array $payloads, int $thresholdPercent): array {
        // Highest allowed average resistance on a 0-100 scale (0..10 * 10), taken as stored:
        // 0 passes only options nobody resists. The default is set when the poll is created.
        $limit = $thresholdPercent;

        $sums = $this->zeroCounts($options);
        $n = $this->zeroCounts($options);

        foreach ($payloads as $p) {
            $scores = $p['scores'] ?? [];
            foreach ($scores as $optionId => $score) {
                $optionId = (int)$optionId;
                if (!array_key_exists($optionId, $sums)) {
                    continue;
                }
                $sums[$optionId] += max(0, min(10, (int)$score));
                $n[$optionId]++;
            }
        }

        $withinLimit = [];
        $leadingIds = []; // lowest average so far
        foreach ($options as $option) {
            $id = $option->getId();
            // sum / responses <= limit / 10, decided on whole numbers, never on the rounded average
            $withinLimit[$id] = $n[$id] > 0 && $sums[$id] * 10 <= $limit * $n[$id];
            if ($n[$id] === 0) {
                continue;
            }
            // Averages compared as whole numbers (a/b < c/d ⇔ a·d < c·b), so rounding never makes a tie.
            $best = $leadingIds[0] ?? null;
            $cmp = $best === null ? -1 : $sums[$id] * $n[$best] <=> $sums[$best] * $n[$id];
            if ($cmp < 0) {
                $leadingIds = [$id];
            } elseif ($cmp === 0) {
                $leadingIds[] = $id;
            }
        }

        $digits = $this->averageDigits($sums, $n, $limit, $leadingIds[0] ?? null);
        $results = [];
        foreach ($options as $option) {
            $id = $option->getId();
            $results[] = [
                'optionId' => $id,
                'text' => $option->getText(),
                'averageResistance' => $n[$id] > 0 ? round($sums[$id] / $n[$id], $digits) : null,
                'responses' => $n[$id],
                'passed' => $withinLimit[$id],
            ];
        }
        $outcome = match (true) {
            $leadingIds === [] => self::OUTCOME_NO_VOTES,
            // above the limit nothing passes, however many share the lowest average
            !$withinLimit[$leadingIds[0]] => self::OUTCOME_REJECTED,
            count($leadingIds) > 1 => self::OUTCOME_TIE,
            default => self::OUTCOME_PASSED,
        };

        return [
            'type' => 'resistance',
            'maxAverageResistanceAllowed' => (float)($limit / 10),
            'options' => $results,
            'totalRespondents' => count($payloads),
        ] + $this->verdict($outcome, $leadingIds);
    }

    /**
     * Decimals for the averages of one poll: two, or as many more as it takes that no shown average
     * contradicts the decision (3.004 above a limit of 3; the lowest one equal to one that is not lowest).
     *
     * @param array<int, int> $sums
     * @param array<int, int> $n responses per option
     */
    private function averageDigits(array $sums, array $n, int $limit, ?int $leadingId): int {
        $answered = array_keys(array_filter($n));
        for ($digits = 2; $digits < DisplayRounding::MAX_DIGITS; $digits++) {
            foreach ($answered as $id) {
                if (!DisplayRounding::keepsSide($sums[$id], $n[$id], $limit, 10, $digits)
                    || !DisplayRounding::keepsSide($sums[$id], $n[$id], $sums[$leadingId], $n[$leadingId], $digits)) {
                    continue 2;
                }
            }
            break;
        }
        return $digits;
    }

    // -- Konsent ---------------------------------------------------------------

    private function tallyConsent(array $options, array $payloads): array {
        $tally = [];
        foreach ($options as $option) {
            $tally[$option->getId()] = [
                Constants::CONSENT_YES => 0,
                Constants::CONSENT_RESERVATION => 0,
                Constants::CONSENT_OBJECTION => 0,
            ];
        }

        foreach ($payloads as $p) {
            $consent = $p['consent'] ?? [];
            foreach ($consent as $optionId => $value) {
                $optionId = (int)$optionId;
                if (isset($tally[$optionId][$value])) {
                    $tally[$optionId][$value]++;
                }
            }
        }

        $results = [];
        foreach ($options as $option) {
            $id = $option->getId();
            $counts = $tally[$id];
            $responses = array_sum($counts);
            $results[] = [
                'optionId' => $id,
                'text' => $option->getText(),
                'yes' => $counts[Constants::CONSENT_YES],
                'reservation' => $counts[Constants::CONSENT_RESERVATION],
                'objection' => $counts[Constants::CONSENT_OBJECTION],
                'responses' => $responses,
                // One objection blocks the option; without any response nobody has consented.
                'passed' => $responses > 0 && $counts[Constants::CONSENT_OBJECTION] === 0,
            ];
        }

        return [
            'type' => 'consent',
            'options' => $results,
            'totalRespondents' => count($payloads),
        ] + $this->verdict($payloads === [] ? self::OUTCOME_NO_VOTES : null);
    }

    // -- Mehrfachauswahl ---------------------------------------------------------

    private function tallyMultipleChoice(array $options, array $payloads): array {
        $counts = $this->zeroCounts($options);
        $respondents = 0;

        foreach ($payloads as $p) {
            $selected = $p['selected'] ?? [];
            if (!is_array($selected) || empty($selected)) {
                continue;
            }
            $respondents++;
            foreach ($selected as $optionId) {
                $optionId = (int)$optionId;
                if (array_key_exists($optionId, $counts)) {
                    $counts[$optionId]++;
                }
            }
        }

        arsort($counts);
        $mostChosen = $respondents > 0 ? array_keys($counts, max($counts), true) : [];

        return [
            'type' => 'multiple_choice',
            'totalRespondents' => $respondents,
            // 'percent' = share of the participants who chose the option, not of all choices
            'counts' => $this->withShare($this->countsWithText($options, $counts), $respondents),
            'mostChosenOptionId' => count($mostChosen) === 1 ? $mostChosen[0] : null,
        ] + $this->verdict($respondents === 0 ? self::OUTCOME_NO_VOTES : null);
    }

    // -- Rangfolge / Instant-Runoff ------------------------------------------------

    /**
     * Instant runoff: each round every ranking counts for its highest remaining option; an option
     * with more than half wins; otherwise exactly one option drops out. Among options tied for last,
     * the one with fewer votes in the previous round goes (looking back round by round); if they
     * are still tied, a lot seeded by poll id, round and the tied option ids decides. When every
     * remaining option has the same count, it is a true tie: no winner.
     *
     * Each round: counts (with 'percent' of the round's votes), totalVotes, eliminatedOptionId (null when the count ends in this round),
     * tieBreak (null, "previous" or "lot"), tiedOptionIds (every option tied for last, the eliminated
     * one included; empty without a tie) and lotOptionIds (those the lot was drawn among; empty without one).
     */
    private function tallyRankedChoice(array $options, array $payloads, int $pollId): array {
        $remaining = array_map(fn (PollOption $o) => $o->getId(), $options);
        $rankings = array_values(array_filter(
            array_map(fn ($p) => array_map('intval', $p['ranking'] ?? []), $payloads),
            fn ($r) => !empty($r)
        ));

        $rounds = [];
        $history = []; // counts per round: optionId => votes
        $winnerId = null;

        while (count($remaining) > 1) {
            $counts = array_fill_keys($remaining, 0);
            $total = 0;

            foreach ($rankings as $ranking) {
                foreach ($ranking as $optId) {
                    if (array_key_exists($optId, $counts)) {
                        $counts[$optId]++;
                        $total++;
                        break;
                    }
                }
            }

            $round = [
                'counts' => $this->withShare($this->countsWithText($options, $counts), $total),
                'totalVotes' => $total,
                'eliminatedOptionId' => null,
                'tieBreak' => null,
                'tiedOptionIds' => [],
                'lotOptionIds' => [],
            ];
            $history[] = $counts;

            if ($total === 0) {
                $rounds[] = $round;
                break;
            }

            foreach ($counts as $optId => $c) {
                if ($c * 2 > $total) {
                    $winnerId = $optId;
                    $rounds[] = $round;
                    break 2;
                }
            }

            $min = min($counts);
            if (max($counts) === $min) {
                // every remaining option has the same count: a true tie, no winner
                $rounds[] = $round;
                break;
            }

            $tied = array_values(array_filter($remaining, fn ($id) => $counts[$id] === $min));
            $tieBreak = null;
            if (count($tied) > 1) {
                $round['tiedOptionIds'] = $tied;
                $tieBreak = 'previous';
                for ($j = count($history) - 2; $j >= 0 && count($tied) > 1; $j--) {
                    $before = $history[$j];
                    $least = min(array_map(fn ($id) => $before[$id], $tied));
                    $tied = array_values(array_filter($tied, fn ($id) => $before[$id] === $least));
                }
                if (count($tied) > 1) {
                    $tieBreak = 'lot';
                    $round['lotOptionIds'] = $tied;
                    $tied = [$this->drawLot($pollId, count($history), $tied)];
                }
            }

            $eliminated = $tied[0];
            $round['eliminatedOptionId'] = $eliminated;
            $round['tieBreak'] = $tieBreak;
            $rounds[] = $round;
            $remaining = array_values(array_filter($remaining, fn ($id) => $id !== $eliminated));
        }

        if ($winnerId === null && count($remaining) === 1) {
            $winnerId = $remaining[0];
        }
        $verdict = match (true) {
            $rankings === [] => $this->verdict(self::OUTCOME_NO_VOTES),
            $winnerId !== null => $this->verdict(self::OUTCOME_PASSED, [$winnerId]),
            default => $this->verdict(self::OUTCOME_TIE, $remaining),
        };

        return [
            'type' => 'ranked_choice',
            'rounds' => $rounds,
            'totalRespondents' => count($rankings),
        ] + $verdict;
    }

    /**
     * The lot among options still tied for last: seeded only by poll id, round number and the
     * tied option ids (never by votes or people), so the same poll always draws the same option.
     *
     * @param int[] $tied
     */
    private function drawLot(int $pollId, int $roundNumber, array $tied): int {
        sort($tied);
        $hash = hash('sha256', 'himitsu-irv-lot|' . $pollId . '|' . $roundNumber . '|' . implode(',', $tied));
        return $tied[hexdec(substr($hash, 0, 8)) % count($tied)];
    }

    // -- Hilfsfunktionen --------------------------------------------------------

    private function zeroCounts(array $options): array {
        $counts = [];
        foreach ($options as $option) {
            $counts[$option->getId()] = 0;
        }
        return $counts;
    }

    /** Adds 'percent' to every row: its count as a share of $total with one decimal, the one number every output shows. */
    private function withShare(array $rows, int $total): array {
        return array_map(
            fn (array $c) => $c + ['percent' => $total > 0 ? round($c['count'] / $total * 100, 1) : 0.0],
            $rows,
        );
    }

    private function countsWithText(array $options, array $counts): array {
        $textById = [];
        foreach ($options as $option) {
            $textById[$option->getId()] = $option->getText();
        }
        $out = [];
        foreach ($counts as $optId => $c) {
            $out[] = ['optionId' => $optId, 'text' => $textById[$optId] ?? '', 'count' => $c];
        }
        return $out;
    }
}
