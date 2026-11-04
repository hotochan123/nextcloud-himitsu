<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Service\TallyService;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class TallyServiceTest extends TestCase {
    private TallyService $tally;

    protected function setUp(): void {
        $this->tally = new TallyService();
    }

    /** @return PollOption[] options with ids 1..n, texts A, B, C, … */
    private function options(int $n): array {
        $out = [];
        for ($i = 1; $i <= $n; $i++) {
            $o = new PollOption();
            $o->setId($i);
            $o->setText(chr(64 + $i));
            $o->setPosition($i - 1);
            $out[] = $o;
        }
        return $out;
    }

    /** @return Vote[] */
    private function votes(array ...$payloads): array {
        return array_map(function (array $p): Vote {
            $v = new Vote();
            $v->setPayload(json_encode($p));
            return $v;
        }, $payloads);
    }

    /** @return Vote[] $n single-choice votes for each option id given as key */
    private function singleVotes(array $countsById): array {
        $out = [];
        foreach ($countsById as $id => $n) {
            for ($i = 0; $i < $n; $i++) {
                $out[] = ['optionId' => $id];
            }
        }
        return $this->votes(...$out);
    }

    private function tallyOf(string $mode, int $optionCount, array $votes, int $threshold = 0): array {
        return $this->tally->tally($mode, $this->options($optionCount), $votes, 10, $threshold);
    }

    // -- simple majority --------------------------------------------------------

    public function testSimpleMajorityMostVotesWins(): void {
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 3, $this->singleVotes([1 => 1, 2 => 3, 3 => 2]));
        $this->assertSame('single_choice', $r['type']);
        $this->assertSame(6, $r['totalVotes']);
        $this->assertSame(2, $r['winnerOptionId']);
        $this->assertSame(50.0, $r['winnerPercent']);
        $this->assertNull($r['requiredPercent']);
        $this->assertTrue($r['passed']);
        $this->assertSame([
            ['optionId' => 1, 'text' => 'A', 'count' => 1],
            ['optionId' => 2, 'text' => 'B', 'count' => 3],
            ['optionId' => 3, 'text' => 'C', 'count' => 2],
        ], $r['counts']);
    }

    public function testSimpleMajorityTieGoesToFirstOption(): void {
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 2, $this->singleVotes([1 => 2, 2 => 2]));
        $this->assertSame(1, $r['winnerOptionId']);
        $this->assertTrue($r['passed']);
    }

    public function testSimpleMajorityIgnoresUnknownAndMissingOptionIds(): void {
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 2, $this->votes(['optionId' => 1], ['optionId' => 99], [], ['other' => 2]));
        $this->assertSame(1, $r['totalVotes']);
        $this->assertSame(1, $r['winnerOptionId']);
        $this->assertSame(100.0, $r['winnerPercent']);
    }

    public function testSimpleMajorityWithoutVotesDoesNotPass(): void {
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 2, []);
        $this->assertSame(0, $r['totalVotes']);
        $this->assertSame(0.0, $r['winnerPercent']);
        $this->assertFalse($r['passed']);
    }

    public function testBrokenPayloadCountsAsEmptyVote(): void {
        $v = new Vote();
        $v->setPayload('not json');
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 2, [$v]);
        $this->assertSame(0, $r['totalVotes']);
    }

    // -- absolute majority ------------------------------------------------------

    public function testAbsoluteMajorityExactlyHalfFails(): void {
        $r = $this->tallyOf(Constants::MODE_ABSOLUTE_MAJORITY, 2, $this->singleVotes([1 => 2, 2 => 2]));
        $this->assertSame(50, $r['requiredPercent']);
        $this->assertSame(50.0, $r['winnerPercent']);
        $this->assertFalse($r['passed']);
    }

    public function testAbsoluteMajorityTwoOfFourFails(): void {
        $r = $this->tallyOf(Constants::MODE_ABSOLUTE_MAJORITY, 3, $this->singleVotes([1 => 2, 2 => 1, 3 => 1]));
        $this->assertSame(1, $r['winnerOptionId']);
        $this->assertFalse($r['passed']);
    }

    public function testAbsoluteMajorityOverHalfPasses(): void {
        $r = $this->tallyOf(Constants::MODE_ABSOLUTE_MAJORITY, 2, $this->singleVotes([1 => 2, 2 => 3]));
        $this->assertSame(2, $r['winnerOptionId']);
        $this->assertSame(60.0, $r['winnerPercent']);
        $this->assertTrue($r['passed']);
    }

    public function testAbsoluteMajorityWithoutVotesFails(): void {
        $this->assertFalse($this->tallyOf(Constants::MODE_ABSOLUTE_MAJORITY, 2, [])['passed']);
    }

    // -- two-thirds majority ----------------------------------------------------

    public function testTwoThirdsThreeOfFourPasses(): void {
        $r = $this->tallyOf(Constants::MODE_TWO_THIRDS, 2, $this->singleVotes([1 => 3, 2 => 1]));
        $this->assertSame(67, $r['requiredPercent']);
        $this->assertSame(75.0, $r['winnerPercent']);
        $this->assertTrue($r['passed']);
    }

    public function testTwoThirdsHalfFails(): void {
        $r = $this->tallyOf(Constants::MODE_TWO_THIRDS, 2, $this->singleVotes([1 => 1, 2 => 1]));
        $this->assertFalse($r['passed']);
    }

    public function testTwoThirdsSixtyPercentFails(): void {
        $r = $this->tallyOf(Constants::MODE_TWO_THIRDS, 2, $this->singleVotes([1 => 3, 2 => 2]));
        $this->assertSame(60.0, $r['winnerPercent']);
        $this->assertFalse($r['passed']);
    }

    /** @return array<string, array{int, int, bool}> winner votes, other votes, passed */
    public static function twoThirdsBoundaryProvider(): array {
        return [
            '2 of 3 passes' => [2, 1, true],
            '4 of 6 passes' => [4, 2, true],
            '3 of 5 fails' => [3, 2, false],
            '67 of 100 passes' => [67, 33, true],
            '66 of 100 fails' => [66, 34, false],
            '200 of 300 passes' => [200, 100, true],
            '199 of 300 fails' => [199, 101, false],
        ];
    }

    #[DataProvider('twoThirdsBoundaryProvider')]
    public function testTwoThirdsBoundary(int $winner, int $other, bool $passed): void {
        $r = $this->tallyOf(Constants::MODE_TWO_THIRDS, 2, $this->singleVotes([1 => $winner, 2 => $other]));
        $this->assertSame(1, $r['winnerOptionId']);
        $this->assertSame($passed, $r['passed']);
    }

    public function testTwoThirdsWithoutVotesFails(): void {
        $this->assertFalse($this->tallyOf(Constants::MODE_TWO_THIRDS, 2, [])['passed']);
    }

    // -- resistance -------------------------------------------------------------

    public function testResistanceAveragesClampsAndPicksLowest(): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 3, $this->votes(
            ['scores' => ['1' => 2, '2' => 8, '99' => 0]],
            ['scores' => ['1' => -5, '2' => 15]],
            ['scores' => ['1' => 4]],
        ), 40);
        $this->assertSame('resistance', $r['type']);
        $this->assertEquals(4, $r['maxAverageResistanceAllowed']);
        $this->assertSame(3, $r['totalRespondents']);
        $this->assertSame(1, $r['winnerOptionId']);

        [$a, $b, $c] = $r['options'];
        // (2 + 0 + 4) / 3: the -5 is clamped to 0
        $this->assertSame(2.0, $a['averageResistance']);
        $this->assertSame(3, $a['responses']);
        $this->assertTrue($a['passed']);
        // (8 + 10) / 2: the 15 is clamped to 10
        $this->assertSame(9.0, $b['averageResistance']);
        $this->assertFalse($b['passed']);
        // no answer at all
        $this->assertNull($c['averageResistance']);
        $this->assertSame(0, $c['responses']);
        $this->assertFalse($c['passed']);
    }

    public function testResistanceDefaultThresholdIsFive(): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->votes(['scores' => ['1' => 5, '2' => 6]]), 0);
        $this->assertSame(5.0, $r['maxAverageResistanceAllowed']);
        $this->assertTrue($r['options'][0]['passed']);
        $this->assertFalse($r['options'][1]['passed']);
    }

    public function testResistanceWithoutVotesHasNoWinner(): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 2, []);
        $this->assertNull($r['winnerOptionId']);
        $this->assertSame(0, $r['totalRespondents']);
    }

    // -- consent ----------------------------------------------------------------

    public function testConsentOneObjectionBlocksReservationDoesNot(): void {
        $r = $this->tallyOf(Constants::MODE_CONSENT, 2, $this->votes(
            ['consent' => ['1' => 'yes', '2' => 'yes']],
            ['consent' => ['1' => 'reservation', '2' => 'objection']],
            ['consent' => ['1' => 'maybe', '2' => 'yes', '7' => 'objection']],
        ));
        $this->assertSame('consent', $r['type']);
        $this->assertSame(3, $r['totalRespondents']);
        [$a, $b] = $r['options'];
        $this->assertSame(['yes' => 1, 'reservation' => 1, 'objection' => 0], [
            'yes' => $a['yes'], 'reservation' => $a['reservation'], 'objection' => $a['objection'],
        ]);
        $this->assertTrue($a['passed']);
        $this->assertSame(2, $b['yes']);
        $this->assertSame(1, $b['objection']);
        $this->assertFalse($b['passed']);
    }

    public function testConsentSingleOptionWithoutVotesPasses(): void {
        $r = $this->tallyOf(Constants::MODE_CONSENT, 1, []);
        $this->assertCount(1, $r['options']);
        $this->assertTrue($r['options'][0]['passed']);
    }

    // -- multiple choice --------------------------------------------------------

    public function testMultipleChoiceCountsAndSortsDescending(): void {
        $r = $this->tallyOf(Constants::MODE_MULTIPLE_CHOICE, 3, $this->votes(
            ['selected' => [1, 3]],
            ['selected' => [3]],
            ['selected' => [2, 3, 42]],
            ['selected' => []],
            ['selected' => 'nonsense'],
        ));
        $this->assertSame('multiple_choice', $r['type']);
        $this->assertSame(3, $r['totalRespondents']);
        $this->assertSame([
            ['optionId' => 3, 'text' => 'C', 'count' => 3],
            ['optionId' => 1, 'text' => 'A', 'count' => 1],
            ['optionId' => 2, 'text' => 'B', 'count' => 1],
        ], $r['counts']);
    }

    // -- ranked choice (instant runoff) -----------------------------------------

    public function testRankedChoiceFirstRoundMajority(): void {
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 3, $this->votes(
            ['ranking' => [1, 2, 3]],
            ['ranking' => [1, 3, 2]],
            ['ranking' => [2, 1, 3]],
        ));
        $this->assertSame('ranked_choice', $r['type']);
        $this->assertSame(1, $r['winnerOptionId']);
        $this->assertCount(1, $r['rounds']);
        $this->assertSame(3, $r['rounds'][0]['totalVotes']);
    }

    public function testRankedChoiceEliminatesWeakestAndTransfers(): void {
        // A 2, B 2, C 1 in round 1: C goes, its ballot moves to B
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 3, $this->votes(
            ['ranking' => [1, 2]],
            ['ranking' => [1, 3]],
            ['ranking' => [2, 1]],
            ['ranking' => [2, 3]],
            ['ranking' => [3, 2]],
        ));
        $this->assertCount(2, $r['rounds']);
        $this->assertSame([2, 2, 1], array_column($r['rounds'][0]['counts'], 'count'));
        $this->assertSame([1, 2], array_column($r['rounds'][1]['counts'], 'optionId'));
        $this->assertSame([2, 3], array_column($r['rounds'][1]['counts'], 'count'));
        $this->assertSame(2, $r['winnerOptionId']);
    }

    public function testRankedChoiceTiedLastPlacesAreBothEliminated(): void {
        // A 3, B 1, C 1, D 2: B and C go together, then A 4 of 7 wins
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 4, $this->votes(
            ['ranking' => [1]],
            ['ranking' => [1]],
            ['ranking' => [1]],
            ['ranking' => [2, 1]],
            ['ranking' => [3, 4]],
            ['ranking' => [4]],
            ['ranking' => [4]],
        ));
        $this->assertCount(2, $r['rounds']);
        $this->assertSame([1, 4], array_column($r['rounds'][1]['counts'], 'optionId'));
        $this->assertSame([4, 3], array_column($r['rounds'][1]['counts'], 'count'));
        $this->assertSame(1, $r['winnerOptionId']);
    }

    public function testRankedChoiceTieOfAllEndsWithoutWinner(): void {
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 2, $this->votes(
            ['ranking' => [1, 2]],
            ['ranking' => [2, 1]],
        ));
        $this->assertNull($r['winnerOptionId']);
        $this->assertCount(1, $r['rounds']);
    }

    public function testRankedChoiceExhaustedBallotDropsOutOfTotal(): void {
        // A 2, B 2, C 1; the C ballot ranks only C and is exhausted after round 1
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 3, $this->votes(
            ['ranking' => [1]],
            ['ranking' => [1, 2]],
            ['ranking' => [2, 1]],
            ['ranking' => [2]],
            ['ranking' => [3]],
            ['ranking' => []],
        ));
        $this->assertSame(5, $r['totalRespondents']);
        $this->assertSame(5, $r['rounds'][0]['totalVotes']);
        $this->assertSame(4, $r['rounds'][1]['totalVotes']);
        // 2 : 2 of 4 is no majority, both are last: everyone is out, no winner
        $this->assertNull($r['winnerOptionId']);
    }

    public function testRankedChoiceWithoutBallotsHasNoWinner(): void {
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 2, []);
        $this->assertNull($r['winnerOptionId']);
        $this->assertSame(0, $r['totalRespondents']);
    }

    // -- unknown mode -----------------------------------------------------------

    public function testUnknownModeThrows(): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->tallyOf('dictatorship', 2, []);
    }
}
