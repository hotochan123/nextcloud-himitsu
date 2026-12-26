<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Constants;

/**
 * Checks a ballot against its poll and gives it back in its one stored form. The same check runs when
 * a vote is cast and again when votes are counted, so a hand-made ballot can neither count twice
 * nor break a poll. Pure logic, no database.
 *
 * A valid ballot is an array with exactly one key per voting method:
 *  - simple / absolute / two-thirds majority: {"optionId": id}
 *  - multiple choice: {"selected": [id, …]}, each option of the poll at most once, 1 .. maxSelections
 *  - resistance: {"scores": {id: 0..10, …}}, every option of the poll exactly once
 *  - consent: {"consent": {id: "yes"|"reservation"|"objection", …}}, every option exactly once
 *  - ranked choice: {"ranking": [id, …]}, every option of the poll exactly once
 * Option ids must be integers (JSON numbers); "05" or "5" as a string is no id.
 */
class BallotValidator {

    /**
     * @param int[] $optionIds the poll's option ids, in the poll's order
     * @param int $maxSelections multiple choice limit, 0 = all options
     * @return array the ballot in its stored form
     * @throws InvalidBallotException
     */
    public function normalize(string $mode, array $optionIds, int $maxSelections, #[\SensitiveParameter] mixed $payload): array {
        $optionIds = array_values(array_map('intval', $optionIds));
        $key = match ($mode) {
            Constants::MODE_SIMPLE_MAJORITY, Constants::MODE_ABSOLUTE_MAJORITY, Constants::MODE_TWO_THIRDS => 'optionId',
            Constants::MODE_MULTIPLE_CHOICE => 'selected',
            Constants::MODE_RESISTANCE => 'scores',
            Constants::MODE_CONSENT => 'consent',
            Constants::MODE_RANKED_CHOICE => 'ranking',
            default => throw new InvalidBallotException(InvalidBallotException::UNFIT),
        };
        if ($optionIds === [] || !is_array($payload) || count($payload) !== 1 || !array_key_exists($key, $payload)) {
            throw $this->unfit();
        }
        $value = $payload[$key];

        switch ($mode) {
            case Constants::MODE_MULTIPLE_CHOICE:
                return ['selected' => $this->selection($value, $optionIds, $maxSelections)];
            case Constants::MODE_RESISTANCE:
                return ['scores' => $this->perOption($value, $optionIds,
                    fn ($v) => is_int($v) && $v >= 0 && $v <= 10)];
            case Constants::MODE_CONSENT:
                return ['consent' => $this->perOption($value, $optionIds,
                    fn ($v) => is_string($v) && in_array($v, Constants::CONSENT_VALUES, true))];
            case Constants::MODE_RANKED_CHOICE:
                return ['ranking' => $this->ranking($value, $optionIds)];
            default:
                if (!is_int($value) || !in_array($value, $optionIds, true)) {
                    throw $this->unfit();
                }
                return ['optionId' => $value];
        }
    }

    /** The ballot of a stored vote in its stored form, or null when it does not fit (it is then not counted). */
    public function tryNormalize(string $mode, array $optionIds, int $maxSelections, #[\SensitiveParameter] string $json): ?array {
        try {
            $payload = json_decode($json, true, 8, JSON_THROW_ON_ERROR);
            return $this->normalize($mode, $optionIds, $maxSelections, $payload);
        } catch (\JsonException|InvalidBallotException) {
            return null;
        }
    }

    private function selection(#[\SensitiveParameter] mixed $value, array $optionIds, int $maxSelections): array {
        if (!is_array($value) || !array_is_list($value)) {
            throw $this->unfit();
        }
        if ($value === []) {
            throw new InvalidBallotException(InvalidBallotException::NONE_PICKED);
        }
        $max = $maxSelections > 0 ? min($maxSelections, count($optionIds)) : count($optionIds);
        if (count($value) > $max) {
            throw new InvalidBallotException(InvalidBallotException::TOO_MANY, $max);
        }
        $this->distinctOptions($value, $optionIds);
        return $value;
    }

    private function ranking(#[\SensitiveParameter] mixed $value, array $optionIds): array {
        if (!is_array($value) || !array_is_list($value) || count($value) !== count($optionIds)) {
            throw $this->unfit();
        }
        $this->distinctOptions($value, $optionIds);
        return $value;
    }

    /** Every entry an option id of the poll, none twice. */
    private function distinctOptions(#[\SensitiveParameter] array $ids, array $optionIds): void {
        $seen = [];
        foreach ($ids as $id) {
            if (!is_int($id) || !in_array($id, $optionIds, true) || isset($seen[$id])) {
                throw $this->unfit();
            }
            $seen[$id] = true;
        }
    }

    /** An object with every option id of the poll as key exactly once and a fitting value each; in option order. */
    private function perOption(#[\SensitiveParameter] mixed $value, array $optionIds, callable $fits): array {
        if (!is_array($value) || count($value) !== count($optionIds)) {
            throw $this->unfit();
        }
        $out = [];
        foreach ($optionIds as $id) {
            // PHP turns the JSON key "5" into the integer 5; "05" or "5.0" stay strings and miss here.
            if (!array_key_exists($id, $value) || !$fits($value[$id])) {
                throw $this->unfit();
            }
            $out[$id] = $value[$id];
        }
        foreach (array_keys($value) as $k) {
            if (!is_int($k)) {
                throw $this->unfit();
            }
        }
        return $out;
    }

    private function unfit(): InvalidBallotException {
        return new InvalidBallotException(InvalidBallotException::UNFIT);
    }
}
