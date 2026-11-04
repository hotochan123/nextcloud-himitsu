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

    /**
     * @param PollOption[] $options
     * @param Vote[] $votes
     * @param int $eligibleVoterCount Anzahl Wahlberechtigter (für Quoren)
     * @param int $thresholdPercent modusabhängiger Schwellwert
     */
    public function tally(string $mode, array $options, array $votes, int $eligibleVoterCount, int $thresholdPercent): array {
        $payloads = array_map(fn (Vote $v) => json_decode($v->getPayload(), true) ?? [], $votes);

        return match ($mode) {
            Constants::MODE_SIMPLE_MAJORITY => $this->tallySingleChoice($options, $payloads, false, 0),
            Constants::MODE_ABSOLUTE_MAJORITY => $this->tallySingleChoice($options, $payloads, true, 50),
            Constants::MODE_TWO_THIRDS => $this->tallySingleChoice($options, $payloads, true, 67),
            Constants::MODE_RESISTANCE => $this->tallyResistance($options, $payloads, $thresholdPercent),
            Constants::MODE_CONSENT => $this->tallyConsent($options, $payloads),
            Constants::MODE_MULTIPLE_CHOICE => $this->tallyMultipleChoice($options, $payloads),
            Constants::MODE_RANKED_CHOICE => $this->tallyRankedChoice($options, $payloads),
            default => throw new \InvalidArgumentException('Unknown voting method: ' . $mode),
        };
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

        $winnerId = null;
        $winnerCount = -1;
        foreach ($counts as $optId => $c) {
            if ($c > $winnerCount) {
                $winnerCount = $c;
                $winnerId = $optId;
            }
        }

        $winnerPercent = $total > 0 ? round(($winnerCount / $total) * 100, 1) : 0.0;
        // Decided on whole counts, never on the rounded percentage (2 of 3 votes is 66.7 %).
        $passed = $total > 0 && (!$requiresThreshold || match ($thresholdPercent) {
            50 => $this->strictlyOverHalf($winnerCount, $total),
            67 => $this->atLeastTwoThirds($winnerCount, $total),
            default => $winnerPercent > $thresholdPercent,
        });

        return [
            'type' => 'single_choice',
            'totalVotes' => $total,
            'counts' => $this->countsWithText($options, $counts),
            'winnerOptionId' => $winnerId,
            'winnerPercent' => $winnerPercent,
            'requiredPercent' => $requiresThreshold ? $thresholdPercent : null,
            'passed' => $passed,
        ];
    }

    private function strictlyOverHalf(int $count, int $total): bool {
        return $count * 2 > $total;
    }

    private function atLeastTwoThirds(int $count, int $total): bool {
        return $count * 3 >= $total * 2;
    }

    // -- Widerstandsabfrage / systemisches Konsensieren -----------------------

    private function tallyResistance(array $options, array $payloads, int $thresholdPercent): array {
        // thresholdPercent wird hier als max. erlaubter durchschnittlicher
        // Widerstand auf einer 0-100 Skala interpretiert (0..10 * 10).
        $maxAvgAllowed = $thresholdPercent > 0 ? $thresholdPercent / 10 : 5.0;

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

        $results = [];
        $bestOptionId = null;
        $bestAvg = null;
        foreach ($options as $option) {
            $id = $option->getId();
            $avg = $n[$id] > 0 ? round($sums[$id] / $n[$id], 2) : null;
            $results[] = [
                'optionId' => $id,
                'text' => $option->getText(),
                'averageResistance' => $avg,
                'responses' => $n[$id],
                'passed' => $avg !== null && $avg <= $maxAvgAllowed,
            ];
            if ($avg !== null && ($bestAvg === null || $avg < $bestAvg)) {
                $bestAvg = $avg;
                $bestOptionId = $id;
            }
        }

        return [
            'type' => 'resistance',
            'maxAverageResistanceAllowed' => $maxAvgAllowed,
            'options' => $results,
            'winnerOptionId' => $bestOptionId,
            'totalRespondents' => count($payloads),
        ];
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
            $results[] = [
                'optionId' => $id,
                'text' => $option->getText(),
                'yes' => $counts[Constants::CONSENT_YES],
                'reservation' => $counts[Constants::CONSENT_RESERVATION],
                'objection' => $counts[Constants::CONSENT_OBJECTION],
                // Konsent-Prinzip: ein einziger begründeter Einspruch blockiert den Vorschlag.
                'passed' => $counts[Constants::CONSENT_OBJECTION] === 0,
            ];
        }

        return [
            'type' => 'consent',
            'options' => $results,
            'totalRespondents' => count($payloads),
        ];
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

        return [
            'type' => 'multiple_choice',
            'totalRespondents' => $respondents,
            'counts' => $this->countsWithText($options, $counts),
        ];
    }

    // -- Rangfolge / Instant-Runoff ------------------------------------------------

    private function tallyRankedChoice(array $options, array $payloads): array {
        $remaining = array_map(fn (PollOption $o) => $o->getId(), $options);
        $rankings = array_values(array_filter(
            array_map(fn ($p) => array_map('intval', $p['ranking'] ?? []), $payloads),
            fn ($r) => !empty($r)
        ));

        $rounds = [];
        $winnerId = null;

        while (count($remaining) > 1) {
            $counts = array_fill_keys($remaining, 0);
            $total = 0;

            foreach ($rankings as $ranking) {
                $topChoice = null;
                foreach ($ranking as $optId) {
                    if (in_array($optId, $remaining, true)) {
                        $topChoice = $optId;
                        break;
                    }
                }
                if ($topChoice !== null) {
                    $counts[$topChoice]++;
                    $total++;
                }
            }

            $roundResult = $this->countsWithText($options, $counts);
            $rounds[] = ['counts' => $roundResult, 'totalVotes' => $total];

            if ($total === 0) {
                break;
            }

            // Absolute Mehrheit in dieser Runde erreicht?
            foreach ($counts as $optId => $c) {
                if ($c * 2 > $total) {
                    $winnerId = $optId;
                    break 2;
                }
            }

            // Option(en) mit den wenigsten Stimmen ausscheiden lassen.
            $min = min($counts);
            $remaining = array_values(array_filter($remaining, fn ($id) => $counts[$id] !== $min));

            // Sicherheitsnetz gegen Endlosschleife bei Gleichstand aller.
            if (empty($remaining)) {
                break;
            }
        }

        if ($winnerId === null && count($remaining) === 1) {
            $winnerId = $remaining[0];
        }

        return [
            'type' => 'ranked_choice',
            'rounds' => $rounds,
            'winnerOptionId' => $winnerId,
            'totalRespondents' => count($rankings),
        ];
    }

    // -- Hilfsfunktionen --------------------------------------------------------

    private function zeroCounts(array $options): array {
        $counts = [];
        foreach ($options as $option) {
            $counts[$option->getId()] = 0;
        }
        return $counts;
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
