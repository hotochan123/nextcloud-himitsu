<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCP\IL10N;

/**
 * The outcome of a poll in words, the same in the result mail, the notification and the CSV. The page builds its
 * verdict box in src/resultVerdict.js from the same fields of TallyService::tally() and in the same words
 * (src/resultVerdict.test.js compares them). $region is the locale of the person reading, for the decimal mark;
 * empty = the language of the text.
 */
final class ResultText {
    /** Up to this many tied options are named, more are counted. */
    private const NAMED_TIES = 3;

    /** Did the poll miss its minimum turnout, so that no option may read as passed, blocked or ahead? */
    public static function undecided(array $results): bool {
        return in_array($results['outcome'] ?? null, [TallyService::OUTCOME_NOT_VALID, TallyService::OUTCOME_TURNOUT_PENDING], true);
    }

    /** The outcome in one or two sentences; multiple choice has no verdict and names the options with the most votes. */
    public static function line(array $results, IL10N $l, string $region = ''): string {
        $leading = self::leadingRows($results);
        $names = array_map(fn (array $row) => (string)$row['text'], $leading);
        $verdict = fn (string $title) => $title . ': ' . self::reason($results, $leading, $l, $region);
        return match ($results['outcome'] ?? null) {
            TallyService::OUTCOME_NOT_VALID => $l->t('Not valid – minimum turnout not reached.') . ' ' . $l->t('No option has won or passed.'),
            TallyService::OUTCOME_TURNOUT_PENDING => $l->t('No decision yet – minimum turnout not reached so far.'),
            TallyService::OUTCOME_NO_VOTES => $l->t('No votes cast.'),
            TallyService::OUTCOME_TIE => self::tie($names, $l) . ' ' . self::tieReason($results, $leading[0], $l, $region),
            TallyService::OUTCOME_PASSED => match ($results['type']) {
                'single_choice', 'resistance' => $verdict($l->t('Passed')),
                'ranked_choice' => $verdict($l->t('Winner (instant runoff)')),
            },
            TallyService::OUTCOME_REJECTED => match ($results['type']) {
                'single_choice' => $verdict($l->t('Rejected – no winner')),
                'resistance' => $verdict($l->t('No proposal passed')),
            },
            default => match ($results['type'] ?? '') {
                'consent' => self::consent($results['options'] ?? [], $l),
                'multiple_choice' => self::mostVotes($results, $l, $region),
                default => '',
            },
        };
    }

    /** What the verdict on the option in first place rests on: its votes, its average and the threshold, or the rounds. */
    private static function reason(array $results, array $leading, IL10N $l, string $region): string {
        $first = $leading[0];
        $option = (string)$first['text'];
        $passed = $results['outcome'] === TallyService::OUTCOME_PASSED;
        if ($results['type'] === 'single_choice') {
            $votes = [$option, (string)$first['count'], self::number($first['percent'], $l, $region)];
            return $passed
                ? $l->n('“%1$s” has %2$s of %n vote cast (%3$s %%).', '“%1$s” has %2$s of %n votes cast (%3$s %%).', $results['totalVotes'], $votes)
                : $l->n('“%1$s” has %2$s of %n vote cast (%3$s %%) — the required threshold was not reached.', '“%1$s” has %2$s of %n votes cast (%3$s %%) — the required threshold was not reached.', $results['totalVotes'], $votes);
        }
        if ($results['type'] === 'ranked_choice') {
            return $l->n('“%1$s” wins after %n round.', '“%1$s” wins after %n rounds.', count($results['rounds']), [$option]);
        }
        $average = self::number($first['averageResistance'], $l, $region);
        $threshold = self::threshold($results, $l, $region);
        return match (true) {
            $passed => $l->t('“%1$s” has the lowest resistance with an average of %2$s, not above the threshold of %3$s.', [$option, $average, $threshold]),
            count($leading) > 1 => $l->t('Even the lowest average resistance, %1$s, is above the threshold of %2$s.', [$average, $threshold]),
            default => $l->t('Even “%1$s” is above the threshold of %2$s with an average of %3$s.', [$option, $threshold, $average]),
        };
    }

    /** What the tied options have in common; $first is one of them. */
    private static function tieReason(array $results, array $first, IL10N $l, string $region): string {
        return match ($results['type']) {
            'single_choice' => $l->n('Each has %1$s of %n vote cast (%2$s %%).', 'Each has %1$s of %n votes cast (%2$s %%).', $results['totalVotes'], [(string)$first['count'], self::number($first['percent'], $l, $region)]),
            'resistance' => $l->t('Each has the lowest resistance with an average of %1$s, not above the threshold of %2$s.', [self::number($first['averageResistance'], $l, $region), self::threshold($results, $l, $region)]),
            default => $l->n('After %n round all remaining options have the same number of votes.', 'After %n rounds all remaining options have the same number of votes.', count($results['rounds'])),
        };
    }

    /** Resistance poll: the highest average that still passes. */
    public static function threshold(array $results, IL10N $l, string $region = ''): string {
        return self::number($results['maxAverageResistanceAllowed'], $l, $region);
    }

    /** The voting method as the page names it. */
    public static function mode(string $mode, IL10N $l): string {
        return match ($mode) {
            Constants::MODE_SIMPLE_MAJORITY => $l->t('Simple majority'),
            Constants::MODE_ABSOLUTE_MAJORITY => $l->t('Absolute majority'),
            Constants::MODE_TWO_THIRDS => $l->t('Two-thirds majority'),
            Constants::MODE_RESISTANCE => $l->t('Resistance poll'),
            Constants::MODE_CONSENT => $l->t('Consent'),
            Constants::MODE_MULTIPLE_CHOICE => $l->t('Multiple choice'),
            Constants::MODE_RANKED_CHOICE => $l->t('Ranked choice'),
            default => $mode,
        };
    }

    /** "2 of 3 (66.7 %)": who voted, of everybody eligible. */
    public static function turnout(array $turnout, IL10N $l, string $region = ''): string {
        return $l->t('%1$s of %2$s (%3$s %%)', [(string)$turnout['voted'], (string)$turnout['eligible'], self::number($turnout['percent'], $l, $region)]);
    }

    /**
     * Ranked choice: which option drops out in this round and, when several were tied for last, why this one.
     * Names every tied option. Empty for the round the count ends in. The page says the same (roundSentence()
     * in src/resultVerdict.js).
     */
    public static function roundOut(array $round, IL10N $l): string {
        $out = $round['eliminatedOptionId'] ?? null;
        if ($out === null) {
            return '';
        }
        $texts = array_column($round['counts'], 'text', 'optionId');
        $names = fn (array $ids) => self::names(array_map(fn (int $id) => (string)$texts[$id], array_values($ids)), $l);
        $option = $names([$out]);
        $lot = array_diff($round['lotOptionIds'], [$out]);
        // tied now, but ahead of the eliminated option in an earlier round
        $ahead = array_diff($round['tiedOptionIds'], $lot, [$out]);
        return match (true) {
            $lot !== [] && $ahead !== [] => $l->t('%1$s drops out: as many votes as %2$s, but fewer in an earlier round. Also tied with %3$s, decided by lot.', [$option, $names($ahead), $names($lot)]),
            $lot !== [] => $l->t('%1$s drops out: tied with %2$s, decided by lot.', [$option, $names($lot)]),
            $ahead !== [] => $l->t('%1$s drops out: as many votes as %2$s, but fewer in an earlier round.', [$option, $names($ahead)]),
            default => $l->t('%s drops out.', [$option]),
        };
    }

    /** Ranked choice: the options that dropped out by lot, with their rounds; empty when no lot was drawn. */
    public static function lots(array $results, IL10N $l): string {
        $items = [];
        foreach ($results['rounds'] ?? [] as $i => $round) {
            if (($round['tieBreak'] ?? null) === 'lot') {
                $texts = array_column($round['counts'], 'text', 'optionId');
                $items[] = $l->t('“%1$s” (round %2$s)', [(string)$texts[$round['eliminatedOptionId']], (string)($i + 1)]);
            }
        }
        return $items === [] ? '' : $l->t('Dropped out by lot after a tie for last place: %s.', [self::enumerate($items, $l)]);
    }

    /**
     * "Closed on <day>" as on the page; "Closed" for a poll that closed before the time was kept; empty for
     * an open poll.
     *
     * @param string $day of closing for the person reading, from ReaderDate
     */
    public static function closed(Poll $poll, IL10N $l, string $day): string {
        if (!$poll->isClosed()) {
            return '';
        }
        return $day === '' ? $l->t('Closed') : $l->t('Closed on %s', [$day]);
    }

    /**
     * A number with every decimal it has, in the style of the region as on the page (formatNumber() in
     * src/resultVerdict.js); a German Excel reads "3.004" as three thousand and four.
     */
    public static function number(int|float $value, IL10N $l, string $region = ''): string {
        $region = $region !== '' ? $region : $l->getLanguageCode();
        if (class_exists(\NumberFormatter::class)) {
            $format = new \NumberFormatter($region, \NumberFormatter::DECIMAL);
            $format->setAttribute(\NumberFormatter::MAX_FRACTION_DIGITS, DisplayRounding::MAX_DIGITS);
            $format->setAttribute(\NumberFormatter::GROUPING_USED, 0);
            $text = $format->format($value);
            if (is_string($text)) {
                return $text;
            }
        }
        // PHP's intl is only recommended by Nextcloud
        $s = (string)$value;
        return str_starts_with($region, 'de') ? str_replace('.', ',', $s) : $s;
    }

    /** Consent decides per option: how many passed. */
    private static function consent(array $options, IL10N $l): string {
        $accepted = count(array_filter($options, fn (array $o) => $o['passed'] ?? false));
        return $l->n('%1$s of %n option passed.', '%1$s of %n options passed.', count($options), [(string)$accepted]);
    }

    /** Multiple choice with votes: the option most participants chose, or the options that share that place. */
    private static function mostVotes(array $results, IL10N $l, string $region): string {
        $most = max(array_column($results['counts'], 'count'));
        $rows = array_values(array_filter($results['counts'], fn (array $row) => $row['count'] === $most));
        $share = [(string)$most, (string)$results['totalRespondents'], self::number($rows[0]['percent'], $l, $region)];
        if (count($rows) > self::NAMED_TIES) {
            return $l->n('%n option shares the most votes, each with %1$s of %2$s (%3$s %%).', '%n options share the most votes, each with %1$s of %2$s (%3$s %%).', count($rows), $share);
        }
        $names = self::names(array_column($rows, 'text'), $l);
        return count($rows) === 1
            ? $l->t('Most votes: %1$s with %2$s of %3$s (%4$s %%).', [$names, ...$share])
            : $l->t('Several options share the most votes: %1$s, each with %2$s of %3$s (%4$s %%).', [$names, ...$share]);
    }

    /** @param string[] $names */
    private static function tie(array $names, IL10N $l): string {
        return match (true) {
            count($names) > self::NAMED_TIES => $l->n('Tie between %n option – no decision.', 'Tie between %n options – no decision.', count($names)),
            count($names) === 3 => $l->t('Tie between “%1$s”, “%2$s” and “%3$s” – no decision.', $names),
            default => $l->t('Tie between “%1$s” and “%2$s” – no decision.', $names),
        };
    }

    /** @param string[] $texts option texts, as “A”, “B” and “C” */
    private static function names(array $texts, IL10N $l): string {
        return self::enumerate(array_map(fn (string $text) => $l->t('“%s”', [$text]), $texts), $l);
    }

    /** @param string[] $items */
    private static function enumerate(array $items, IL10N $l): string {
        $last = array_pop($items);
        return $items === [] ? $last : $l->t('%1$s and %2$s', [implode(', ', $items), $last]);
    }

    /** @return array[] the rows of the options in first place, in the order of leadingOptionIds */
    private static function leadingRows(array $results): array {
        $rounds = $results['rounds'] ?? [];
        $rows = $results['counts'] ?? $results['options'] ?? ($rounds !== [] ? end($rounds)['counts'] : []);
        $byId = array_column($rows, null, 'optionId');
        return array_map(fn (int $id) => $byId[$id], $results['leadingOptionIds'] ?? []);
    }
}
