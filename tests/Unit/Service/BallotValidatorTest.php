<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Service\BallotValidator;
use OCA\Himitsu\Service\InvalidBallotException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class BallotValidatorTest extends TestCase {
    private const OPTIONS = [4, 5, 6];

    /** The ballot as PHP gets it from a JSON request body. */
    private function fromJson(string $json): mixed {
        return json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    }

    private function normalize(string $mode, string $json, int $max = 0): array {
        return (new BallotValidator())->normalize($mode, self::OPTIONS, $max, $this->fromJson($json));
    }

    public static function valid(): array {
        return [
            'simple' => [Constants::MODE_SIMPLE_MAJORITY, '{"optionId":5}', '{"optionId":5}'],
            'absolute' => [Constants::MODE_ABSOLUTE_MAJORITY, '{"optionId":4}', '{"optionId":4}'],
            'two thirds' => [Constants::MODE_TWO_THIRDS, '{"optionId":6}', '{"optionId":6}'],
            'multiple choice' => [Constants::MODE_MULTIPLE_CHOICE, '{"selected":[6,4]}', '{"selected":[6,4]}'],
            'resistance in another key order' => [Constants::MODE_RESISTANCE, '{"scores":{"6":10,"4":0,"5":7}}', '{"scores":{"4":0,"5":7,"6":10}}'],
            'consent' => [Constants::MODE_CONSENT, '{"consent":{"4":"yes","5":"reservation","6":"objection"}}', '{"consent":{"4":"yes","5":"reservation","6":"objection"}}'],
            'ranked choice' => [Constants::MODE_RANKED_CHOICE, '{"ranking":[6,4,5]}', '{"ranking":[6,4,5]}'],
        ];
    }

    #[DataProvider('valid')]
    public function testValidBallotComesBackInItsStoredForm(string $mode, string $json, string $stored): void {
        $this->assertSame($stored, json_encode($this->normalize($mode, $json)));
    }

    public static function invalid(): array {
        $m = [
            // AK1: any method
            'extra key' => [Constants::MODE_SIMPLE_MAJORITY, '{"optionId":5,"x":"' . str_repeat('y', 1000) . '"}'],
            'not an object' => [Constants::MODE_SIMPLE_MAJORITY, '5'],
            'list' => [Constants::MODE_SIMPLE_MAJORITY, '[5]'],
            'empty' => [Constants::MODE_CONSENT, '{}'],
            'foreign option' => [Constants::MODE_SIMPLE_MAJORITY, '{"optionId":7}'],
            'id as string' => [Constants::MODE_SIMPLE_MAJORITY, '{"optionId":"5"}'],
            'id as float' => [Constants::MODE_SIMPLE_MAJORITY, '{"optionId":5.0}'],
            'key of another method' => [Constants::MODE_RANKED_CHOICE, '{"selected":[4,5,6]}'],
            // AK2: consent
            'consent "05" next to 5' => [Constants::MODE_CONSENT, '{"consent":{"4":"yes","5":"objection","05":"objection","6":"yes"}}'],
            'consent "005" instead of 5' => [Constants::MODE_CONSENT, '{"consent":{"4":"yes","005":"objection","6":"yes"}}'],
            'consent missing option' => [Constants::MODE_CONSENT, '{"consent":{"4":"yes","5":"yes"}}'],
            'consent unknown value' => [Constants::MODE_CONSENT, '{"consent":{"4":"yes","5":"maybe","6":"yes"}}'],
            'consent as list' => [Constants::MODE_CONSENT, '{"consent":["yes","yes","yes"]}'],
            // AK3: resistance
            'resistance 11' => [Constants::MODE_RESISTANCE, '{"scores":{"4":11,"5":0,"6":0}}'],
            'resistance -1' => [Constants::MODE_RESISTANCE, '{"scores":{"4":-1,"5":0,"6":0}}'],
            'resistance "3"' => [Constants::MODE_RESISTANCE, '{"scores":{"4":"3","5":0,"6":0}}'],
            'resistance 3.5' => [Constants::MODE_RESISTANCE, '{"scores":{"4":3.5,"5":0,"6":0}}'],
            'resistance missing option' => [Constants::MODE_RESISTANCE, '{"scores":{"4":0,"5":0}}'],
            'resistance "05"' => [Constants::MODE_RESISTANCE, '{"scores":{"4":0,"05":10,"6":0}}'],
            'resistance "5" and "05"' => [Constants::MODE_RESISTANCE, '{"scores":{"4":0,"5":10,"05":10,"6":0}}'],
            // AK4: ranked choice
            'ranking "x"' => [Constants::MODE_RANKED_CHOICE, '{"ranking":"x"}'],
            'ranking twice' => [Constants::MODE_RANKED_CHOICE, '{"ranking":[4,4,5]}'],
            'ranking missing option' => [Constants::MODE_RANKED_CHOICE, '{"ranking":[4,5]}'],
            'ranking foreign option' => [Constants::MODE_RANKED_CHOICE, '{"ranking":[4,5,7]}'],
            'ranking as object' => [Constants::MODE_RANKED_CHOICE, '{"ranking":{"a":4,"b":5,"c":6}}'],
            // AK5: multiple choice (beyond "none picked" and "too many", below)
            'selected twice' => [Constants::MODE_MULTIPLE_CHOICE, '{"selected":[4,4]}'],
            'selected id as string' => [Constants::MODE_MULTIPLE_CHOICE, '{"selected":["4"]}'],
            'selected foreign option' => [Constants::MODE_MULTIPLE_CHOICE, '{"selected":[9]}'],
            'selected not a list' => [Constants::MODE_MULTIPLE_CHOICE, '{"selected":"all"}'],
        ];
        return $m;
    }

    #[DataProvider('invalid')]
    public function testUnfitBallotIsRefused(string $mode, string $json): void {
        try {
            $this->normalize($mode, $json);
            $this->fail('expected InvalidBallotException');
        } catch (InvalidBallotException $e) {
            $this->assertSame(InvalidBallotException::UNFIT, $e->reason);
            // the message never repeats the ballot
            $this->assertStringNotContainsString('objection', $e->getMessage());
        }
    }

    public function testMultipleChoiceNoneAndTooMany(): void {
        try {
            $this->normalize(Constants::MODE_MULTIPLE_CHOICE, '{"selected":[]}', 2);
            $this->fail('expected none picked');
        } catch (InvalidBallotException $e) {
            $this->assertSame(InvalidBallotException::NONE_PICKED, $e->reason);
        }
        try {
            $this->normalize(Constants::MODE_MULTIPLE_CHOICE, '{"selected":[4,5,6]}', 2);
            $this->fail('expected too many');
        } catch (InvalidBallotException $e) {
            $this->assertSame(InvalidBallotException::TOO_MANY, $e->reason);
            $this->assertSame(2, $e->max);
        }
    }

    public function testMultipleChoiceWithoutLimitAllowsEveryOption(): void {
        $this->assertSame(['selected' => [4, 5, 6]], $this->normalize(Constants::MODE_MULTIPLE_CHOICE, '{"selected":[4,5,6]}', 0));
    }

    public function testHugeListIsRefusedBeforeItIsWalked(): void {
        $this->expectException(InvalidBallotException::class);
        $this->normalize(Constants::MODE_RANKED_CHOICE, '{"ranking":[' . implode(',', range(1, 200000)) . ']}');
    }

    public function testStoredBallotsAreReadSafely(): void {
        $v = new BallotValidator();
        $this->assertNull($v->tryNormalize(Constants::MODE_RANKED_CHOICE, self::OPTIONS, 0, '{"ranking":"x"}'));
        $this->assertNull($v->tryNormalize(Constants::MODE_RANKED_CHOICE, self::OPTIONS, 0, 'not json'));
        $this->assertNull($v->tryNormalize(Constants::MODE_RANKED_CHOICE, self::OPTIONS, 0, '{"ranking":[[[[[[[[[[4]]]]]]]]]]}'));
        $this->assertSame(['ranking' => [5, 4, 6]], $v->tryNormalize(Constants::MODE_RANKED_CHOICE, self::OPTIONS, 0, '{"ranking":[5,4,6]}'));
        // a poll without options takes no ballot at all
        $this->assertNull($v->tryNormalize(Constants::MODE_CONSENT, [], 0, '{"consent":{}}'));
    }
}
