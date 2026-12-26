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

    private function tallyOf(string $mode, int $optionCount, array $votes, int $threshold = 50): array {
        return $this->tally->tally($mode, $this->options($optionCount), $votes, 10, $threshold);
    }

    /** @param int[] $leading */
    private function assertVerdict(?string $outcome, array $leading, ?int $winner, array $r): void {
        $this->assertSame([$outcome, $leading, $winner], [$r['outcome'], $r['leadingOptionIds'], $r['winnerOptionId']]);
    }

    /** @return array<string, array{string}> */
    public static function modes(): array {
        return array_combine($m = [
            Constants::MODE_SIMPLE_MAJORITY, Constants::MODE_ABSOLUTE_MAJORITY, Constants::MODE_TWO_THIRDS, Constants::MODE_RESISTANCE,
            Constants::MODE_CONSENT, Constants::MODE_MULTIPLE_CHOICE, Constants::MODE_RANKED_CHOICE,
        ], array_map(fn ($x) => [$x], $m));
    }

    #[DataProvider('modes')]
    public function testWithoutVotesThereIsNoWinnerInAnyMethod(string $mode): void {
        foreach ([1, 3] as $options) {
            $r = $this->tallyOf($mode, $options, [], 50);
            $this->assertVerdict('no_votes', [], null, $r);
            $this->assertFalse($r['passed'] ?? false);
            foreach ($r['options'] ?? [] as $o) {
                $this->assertFalse($o['passed']);
            }
        }
        // ballots that do not fit are not counted: the same verdict
        $this->assertVerdict('no_votes', [], null, $this->tallyOf($mode, 2, $this->votes(['x' => 1])));
    }

    /** @return array<string, array{string}> */
    public static function majorities(): array {
        return ['simple' => [Constants::MODE_SIMPLE_MAJORITY], 'absolute' => [Constants::MODE_ABSOLUTE_MAJORITY], 'two thirds' => [Constants::MODE_TWO_THIRDS]];
    }

    #[DataProvider('majorities')]
    public function testMajorityTieNamesNoWinner(string $mode): void {
        $r = $this->tallyOf($mode, 2, $this->singleVotes([1 => 2, 2 => 2]));
        $this->assertVerdict('tie', [1, 2], null, $r);
        $this->assertFalse($r['passed']);
        $this->assertSame(50.0, $r['leadingPercent']);

        $r = $this->tallyOf($mode, 3, $this->singleVotes([1 => 1, 2 => 1, 3 => 1]));
        $this->assertVerdict('tie', [1, 2, 3], null, $r);
        $this->assertFalse($r['passed']);

        // only the first place counts: a tie behind the leader changes nothing, a tie not at the front of the list is found
        $this->assertVerdict('passed', [2], 2, $this->tallyOf($mode, 3, $this->singleVotes([1 => 1, 2 => 6, 3 => 1])));
        $this->assertVerdict('tie', [2, 3], null, $this->tallyOf($mode, 3, $this->singleVotes([1 => 1, 2 => 2, 3 => 2])));
    }

    // -- simple majority --------------------------------------------------------

    public function testSimpleMajorityMostVotesWins(): void {
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 3, $this->singleVotes([1 => 1, 2 => 3, 3 => 2]));
        $this->assertSame('single_choice', $r['type']);
        $this->assertSame(6, $r['totalVotes']);
        $this->assertSame(2, $r['winnerOptionId']);
        $this->assertSame(50.0, $r['leadingPercent']);
        $this->assertNull($r['requiredPercent']);
        $this->assertTrue($r['passed']);
        $this->assertSame([
            ['optionId' => 1, 'text' => 'A', 'count' => 1, 'percent' => 16.7],
            ['optionId' => 2, 'text' => 'B', 'count' => 3, 'percent' => 50.0],
            ['optionId' => 3, 'text' => 'C', 'count' => 2, 'percent' => 33.3],
        ], $r['counts']);
    }

    public function testSimpleMajorityIgnoresUnknownAndMissingOptionIds(): void {
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 2, $this->votes(['optionId' => 1], ['optionId' => 99], [], ['other' => 2]));
        $this->assertSame(1, $r['totalVotes']);
        $this->assertSame(1, $r['winnerOptionId']);
        $this->assertSame(100.0, $r['leadingPercent']);
    }

    public function testSimpleMajorityWithoutVotesDoesNotPass(): void {
        $r = $this->tallyOf(Constants::MODE_SIMPLE_MAJORITY, 2, []);
        $this->assertSame(0, $r['totalVotes']);
        $this->assertSame(0.0, $r['leadingPercent']);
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
        $this->assertSame(50.0, $r['leadingPercent']);
        $this->assertFalse($r['passed']);
    }

    public function testAbsoluteMajorityTwoOfFourFails(): void {
        $r = $this->tallyOf(Constants::MODE_ABSOLUTE_MAJORITY, 3, $this->singleVotes([1 => 2, 2 => 1, 3 => 1]));
        $this->assertVerdict('rejected', [1], null, $r);
        $this->assertFalse($r['passed']);
    }

    public function testAbsoluteMajorityOverHalfPasses(): void {
        $r = $this->tallyOf(Constants::MODE_ABSOLUTE_MAJORITY, 2, $this->singleVotes([1 => 2, 2 => 3]));
        $this->assertSame(2, $r['winnerOptionId']);
        $this->assertSame(60.0, $r['leadingPercent']);
        $this->assertTrue($r['passed']);
    }

    public function testAbsoluteMajorityWithoutVotesFails(): void {
        $this->assertFalse($this->tallyOf(Constants::MODE_ABSOLUTE_MAJORITY, 2, [])['passed']);
    }

    // -- two-thirds majority ----------------------------------------------------

    public function testTwoThirdsThreeOfFourPasses(): void {
        $r = $this->tallyOf(Constants::MODE_TWO_THIRDS, 2, $this->singleVotes([1 => 3, 2 => 1]));
        $this->assertSame(67, $r['requiredPercent']);
        $this->assertSame(75.0, $r['leadingPercent']);
        $this->assertTrue($r['passed']);
    }

    public function testTwoThirdsHalfFails(): void {
        $r = $this->tallyOf(Constants::MODE_TWO_THIRDS, 2, $this->singleVotes([1 => 1, 2 => 1]));
        $this->assertFalse($r['passed']);
    }

    public function testTwoThirdsSixtyPercentFails(): void {
        $r = $this->tallyOf(Constants::MODE_TWO_THIRDS, 2, $this->singleVotes([1 => 3, 2 => 2]));
        $this->assertSame(60.0, $r['leadingPercent']);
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
        $this->assertVerdict($passed ? 'passed' : 'rejected', [1], $passed ? 1 : null, $r);
        $this->assertSame($passed, $r['passed']);
    }

    public function testTwoThirdsWithoutVotesFails(): void {
        $this->assertFalse($this->tallyOf(Constants::MODE_TWO_THIRDS, 2, [])['passed']);
    }

    // -- resistance -------------------------------------------------------------

    public function testResistanceAveragesAndPicksLowestSkippingUnfitBallots(): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 3, $this->votes(
            ['scores' => ['1' => 2, '2' => 8, '3' => 6]],
            ['scores' => ['1' => 0, '2' => 10, '3' => 6]],
            ['scores' => ['1' => 4, '2' => 9, '3' => 6]],
            // not counted: out of range, an unknown option, a missing option
            ['scores' => ['1' => -5, '2' => 15, '3' => 0]],
            ['scores' => ['1' => 2, '2' => 8, '99' => 0]],
            ['scores' => ['1' => 4]],
        ), 40);
        $this->assertSame('resistance', $r['type']);
        $this->assertEquals(4, $r['maxAverageResistanceAllowed']);
        $this->assertSame(3, $r['totalRespondents']);
        $this->assertSame(3, $r['countedBallots']);
        $this->assertSame(1, $r['winnerOptionId']);

        [$a, $b, $c] = $r['options'];
        $this->assertSame(2.0, $a['averageResistance']);
        $this->assertSame(3, $a['responses']);
        $this->assertTrue($a['passed']);
        $this->assertSame(9.0, $b['averageResistance']);
        $this->assertFalse($b['passed']);
        $this->assertSame(6.0, $c['averageResistance']);
        $this->assertFalse($c['passed']);
    }

    public function testResistanceLimitZeroMeansZero(): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->votes(['scores' => ['1' => 1, '2' => 0]], ['scores' => ['1' => 0, '2' => 0]]), 0);
        $this->assertSame(0.0, $r['maxAverageResistanceAllowed']);
        $this->assertSame([false, true], array_column($r['options'], 'passed'));
        $this->assertVerdict('passed', [2], 2, $r);
        // nobody resists either one: a tie; everything resisted a little: nothing passes
        $this->assertVerdict('tie', [1, 2], null, $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->votes(['scores' => ['1' => 0, '2' => 0]]), 0));
        $this->assertVerdict('rejected', [1], null, $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->votes(['scores' => ['1' => 1, '2' => 5]]), 0));
    }

    public function testResistanceWithoutVotesHasNoWinner(): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 2, []);
        $this->assertNull($r['winnerOptionId']);
        $this->assertSame(0, $r['totalRespondents']);
    }

    public function testResistanceTieForTheLowestAverage(): void {
        $votes = $this->votes(['scores' => ['1' => 2, '2' => 9, '3' => 4]], ['scores' => ['1' => 4, '2' => 9, '3' => 2]]);
        $within = $this->tallyOf(Constants::MODE_RESISTANCE, 3, $votes, 50);
        $this->assertVerdict('tie', [1, 3], null, $within);
        // above the limit no proposal passes, tie or not
        $this->assertVerdict('rejected', [1, 3], null, $this->tallyOf(Constants::MODE_RESISTANCE, 3, $votes, 20));
        $this->assertVerdict('rejected', [1], null, $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->votes(['scores' => ['1' => 6, '2' => 7]]), 50));
    }

    /**
     * Ballots whose scores add up to the given sum per option.
     *
     * @param array<int, int> $sums option id => sum
     * @return Vote[]
     */
    private function resistanceVotes(int $ballots, array $sums): array {
        $out = [];
        for ($i = 0; $i < $ballots; $i++) {
            $scores = [];
            foreach ($sums as $id => $sum) {
                $scores[(string)$id] = intdiv($sum, $ballots) + ($i < $sum % $ballots ? 1 : 0);
            }
            $out[] = ['scores' => $scores];
        }
        return $this->votes(...$out);
    }

    public static function resistanceLimits(): array {
        // ballots, sum of option 1, limit (0-100), within the limit?, shown average
        return [
            '751 of 250 is above 3' => [250, 751, 30, false, 3.004],
            '750 of 250 is exactly 3' => [250, 750, 30, true, 3.0],
            '749 of 250 is below 3' => [250, 749, 30, true, 2.996],
            '1501 of 500 needs three decimals' => [500, 1501, 30, false, 3.002],
            'one point over in 3000 ballots' => [3000, 9001, 30, false, 3.0003],
            'exactly 4.5' => [20, 90, 45, true, 4.5],
            'one point above 4.5' => [20, 91, 45, false, 4.55],
            'exactly 4.1' => [10, 41, 41, true, 4.1],
            'exactly 0.7' => [10, 7, 7, true, 0.7],
            'far from the limit: two decimals' => [3, 4, 30, true, 1.33],
            'limit 5, one point over' => [250, 1251, 50, false, 5.004],
            'limit 0, no resistance' => [250, 0, 0, true, 0.0],
            'limit 0, one point in 250 ballots' => [250, 1, 0, false, 0.004],
        ];
    }

    #[DataProvider('resistanceLimits')]
    public function testResistanceLimitIsDecidedOnTheSum(int $ballots, int $sum, int $limit, bool $within, float $shown): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->resistanceVotes($ballots, [1 => $sum, 2 => $ballots * 10]), $limit);
        $this->assertSame($within, $r['options'][0]['passed']);
        $this->assertSame($shown, $r['options'][0]['averageResistance']);
        $this->assertVerdict($within ? 'passed' : 'rejected', [1], $within ? 1 : null, $r);
    }

    public function testResistanceAveragesThatOnlyRoundAlikeAreNoTie(): void {
        // 301 ballots: sums 301 and 300, averages 1 and 0.9967; two decimals would show 1 for both
        foreach ([[1 => 301, 2 => 300], [1 => 300, 2 => 301]] as $sums) {
            $lowest = array_search(300, $sums, true);
            $r = $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->resistanceVotes(301, $sums), 50);
            $this->assertVerdict('passed', [$lowest], $lowest, $r);
            $shown = array_column($r['options'], 'averageResistance', 'optionId');
            $this->assertSame([0.997, 1.0], [$shown[$lowest], $shown[3 - $lowest]]);
        }
    }

    public function testResistanceTrueTieKeepsTwoDecimals(): void {
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 3, $this->resistanceVotes(3, [1 => 4, 2 => 4, 3 => 30]), 50);
        $this->assertVerdict('tie', [1, 2], null, $r);
        $this->assertSame([1.33, 1.33, 10.0], array_column($r['options'], 'averageResistance'));
    }

    // -- consent ----------------------------------------------------------------

    public function testConsentOneObjectionBlocksReservationDoesNot(): void {
        $r = $this->tallyOf(Constants::MODE_CONSENT, 2, $this->votes(
            ['consent' => ['1' => 'yes', '2' => 'yes']],
            ['consent' => ['1' => 'reservation', '2' => 'objection']],
            ['consent' => ['1' => 'reservation', '2' => 'yes']],
            // not counted: an unknown value, an unknown option
            ['consent' => ['1' => 'maybe', '2' => 'yes']],
            ['consent' => ['1' => 'yes', '2' => 'yes', '7' => 'objection']],
        ));
        $this->assertSame('consent', $r['type']);
        $this->assertSame(3, $r['totalRespondents']);
        [$a, $b] = $r['options'];
        $this->assertSame(['yes' => 1, 'reservation' => 2, 'objection' => 0], [
            'yes' => $a['yes'], 'reservation' => $a['reservation'], 'objection' => $a['objection'],
        ]);
        $this->assertTrue($a['passed']);
        $this->assertSame(2, $b['yes']);
        $this->assertSame(1, $b['objection']);
        $this->assertFalse($b['passed']);
    }

    public function testConsentNeedsAResponseToPass(): void {
        $r = $this->tallyOf(Constants::MODE_CONSENT, 1, []);
        $this->assertCount(1, $r['options']);
        $this->assertSame(0, $r['options'][0]['responses']);
        $this->assertFalse($r['options'][0]['passed']);

        $r = $this->tallyOf(Constants::MODE_CONSENT, 1, $this->votes(['consent' => ['1' => 'reservation']]));
        $this->assertVerdict(null, [], null, $r);
        $this->assertSame(1, $r['options'][0]['responses']);
        $this->assertTrue($r['options'][0]['passed']);
    }

    // -- multiple choice --------------------------------------------------------

    public function testMultipleChoiceCountsAndSortsDescending(): void {
        $r = $this->tallyOf(Constants::MODE_MULTIPLE_CHOICE, 3, $this->votes(
            ['selected' => [1, 3]],
            ['selected' => [3]],
            ['selected' => [2, 3]],
            // not counted: an unknown option, nothing picked, no list, the same option twice
            ['selected' => [2, 3, 42]],
            ['selected' => []],
            ['selected' => 'nonsense'],
            ['selected' => [3, 3]],
        ));
        $this->assertSame('multiple_choice', $r['type']);
        $this->assertSame(3, $r['totalRespondents']);
        $this->assertSame([
            ['optionId' => 3, 'text' => 'C', 'count' => 3, 'percent' => 100.0],
            ['optionId' => 1, 'text' => 'A', 'count' => 1, 'percent' => 33.3],
            ['optionId' => 2, 'text' => 'B', 'count' => 1, 'percent' => 33.3],
        ], $r['counts']);
        // a tie for second place does not touch the first
        $this->assertSame(3, $r['mostChosenOptionId']);
        $this->assertVerdict(null, [], null, $r);
    }

    /**
     * @param array<int, int[]> $ballots chosen options => how often
     * @param array<int, float> $percents option id => share of the participants
     */
    #[DataProvider('approvals')]
    public function testMultipleChoiceShareIsOfTheParticipants(array $ballots, array $percents, ?int $most): void {
        $votes = [];
        foreach ($ballots as [$times, $selected]) {
            array_push($votes, ...$this->votes(...array_fill(0, $times, ['selected' => $selected])));
        }
        $r = $this->tallyOf(Constants::MODE_MULTIPLE_CHOICE, 3, $votes);
        $shares = array_column($r['counts'], 'percent', 'optionId');
        ksort($shares);
        $this->assertSame($percents, $shares);
        $this->assertSame($most, $r['mostChosenOptionId']);
    }

    public static function approvals(): array {
        return [
            'ten people choose A and B' => [[[10, [1, 2]]], [1 => 100.0, 2 => 100.0, 3 => 0.0], null],
            '8 of 10' => [[[8, [1, 2]], [2, [2]]], [1 => 80.0, 2 => 100.0, 3 => 0.0], 2],
            '2 of 3' => [[[2, [1]], [1, [3]]], [1 => 66.7, 2 => 0.0, 3 => 33.3], 1],
            // both are shown as 50 %, one vote apart
            'decided on whole counts' => [[[1000, [1]], [1001, [2]]], [1 => 50.0, 2 => 50.0, 3 => 0.0], 2],
            'all three share the place' => [[[2, [1, 2, 3]]], [1 => 100.0, 2 => 100.0, 3 => 100.0], null],
            'no votes' => [[], [1 => 0.0, 2 => 0.0, 3 => 0.0], null],
        ];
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
            ['ranking' => [1, 2, 3]],
            ['ranking' => [1, 3, 2]],
            ['ranking' => [2, 1, 3]],
            ['ranking' => [2, 3, 1]],
            ['ranking' => [3, 2, 1]],
        ));
        $this->assertCount(2, $r['rounds']);
        $this->assertSame([2, 2, 1], array_column($r['rounds'][0]['counts'], 'count'));
        $this->assertSame([1, 2], array_column($r['rounds'][1]['counts'], 'optionId'));
        $this->assertSame([2, 3], array_column($r['rounds'][1]['counts'], 'count'));
        $this->assertSame(2, $r['winnerOptionId']);
    }

    /** @return Vote[] $n copies of each ranking: [[n, [ids…]], …] */
    private function rankings(array $groups): array {
        $out = [];
        foreach ($groups as [$n, $ranking]) {
            for ($i = 0; $i < $n; $i++) {
                $out[] = ['ranking' => $ranking];
            }
        }
        return $this->votes(...$out);
    }

    private function rankedOf(int $optionCount, array $votes, int $pollId): array {
        return $this->tally->tally(Constants::MODE_RANKED_CHOICE, $this->options($optionCount), $votes, 10, 0, 0, $pollId);
    }

    public function testRankedChoiceTiedLastPlacesDropOneAtATime(): void {
        // A 3, B 1, C 1, D 2: only one of B and C goes in round 1 (by lot, no earlier round), round 2 counts three
        $votes = $this->votes(
            ['ranking' => [1, 2, 3, 4]],
            ['ranking' => [1, 3, 2, 4]],
            ['ranking' => [1, 4, 2, 3]],
            ['ranking' => [2, 1, 3, 4]],
            ['ranking' => [3, 4, 1, 2]],
            ['ranking' => [4, 1, 2, 3]],
            ['ranking' => [4, 2, 3, 1]],
        );
        foreach (range(1, 20) as $pollId) {
            $r = $this->rankedOf(4, $votes, $pollId);
            $this->assertContains($r['rounds'][0]['eliminatedOptionId'], [2, 3]);
            $this->assertSame('lot', $r['rounds'][0]['tieBreak']);
            $this->assertCount(3, $r['rounds'][1]['counts']);
            $this->assertSame(1, $r['winnerOptionId']);
        }
    }

    public function testRankedChoiceAuditExampleElectsBOrCNotA(): void {
        // 4x A, 3x B>C, 3x C>B: A is last choice for 6 of 10; dropping B and C together made A win with 40 %
        $votes = $this->rankings([[4, [1, 2, 3]], [3, [2, 3, 1]], [3, [3, 2, 1]]]);
        $winners = [];
        foreach (range(1, 40) as $pollId) {
            $r = $this->rankedOf(3, $votes, $pollId);
            $this->assertCount(2, $r['rounds']);
            $this->assertSame([4, 3, 3], array_column($r['rounds'][0]['counts'], 'count'));
            $this->assertSame('lot', $r['rounds'][0]['tieBreak']);
            $this->assertContains($r['winnerOptionId'], [2, 3]);
            $final = array_column($r['rounds'][1]['counts'], 'count', 'optionId');
            $this->assertSame(6, $final[$r['winnerOptionId']]);
            $this->assertSame(4, $final[1]);
            $winners[$r['winnerOptionId']] = true;
        }
        // the lot depends on the poll, not on the order of the options
        $this->assertCount(2, $winners);
    }

    public function testRankedChoiceUniqueLastNeedsNoTieBreak(): void {
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 3, $this->rankings([[2, [1, 2, 3]], [2, [2, 1, 3]], [1, [3, 2, 1]]]));
        $this->assertSame(3, $r['rounds'][0]['eliminatedOptionId']);
        $this->assertNull($r['rounds'][0]['tieBreak']);
        $this->assertNull($r['rounds'][1]['eliminatedOptionId']);
        $this->assertNull($r['rounds'][1]['tieBreak']);
    }

    public function testRankedChoiceTieForLastIsBrokenByThePreviousRound(): void {
        // round 1: A 5, B 3, C 4, D 1 → D goes; round 2: A 5, B 4, C 4 → B had fewer in round 1, B goes; C wins 8 of 13
        $votes = $this->rankings([[5, [1, 2, 3, 4]], [3, [2, 3, 1, 4]], [4, [3, 2, 1, 4]], [1, [4, 2, 3, 1]]]);
        foreach ([1, 2, 3, 99] as $pollId) {
            $r = $this->rankedOf(4, $votes, $pollId);
            $this->assertCount(3, $r['rounds']);
            $this->assertSame(4, $r['rounds'][0]['eliminatedOptionId']);
            $this->assertNull($r['rounds'][0]['tieBreak']);
            $this->assertSame([5, 4, 4], array_column($r['rounds'][1]['counts'], 'count'));
            $this->assertSame(2, $r['rounds'][1]['eliminatedOptionId']);
            $this->assertSame('previous', $r['rounds'][1]['tieBreak']);
            $this->assertSame([5, 8], array_column($r['rounds'][2]['counts'], 'count'));
            $this->assertSame(3, $r['winnerOptionId']);
        }
    }

    public function testRankedChoiceTieBreakLooksBackRoundByRound(): void {
        // options A B C D E F; round 1: A 8, B 3, C 2, D 2, E 1, F 8 → E goes (to C);
        // round 2: B 3, C 3, D 2 → D goes (one to B, one to C);
        // round 3: B 4, C 4 tied, also tied in round 2 (3, 3), round 1 decides: C had 2 → C goes
        $votes = $this->rankings([
            [8, [1, 6, 2, 3, 4, 5]],
            [8, [6, 1, 2, 3, 4, 5]],
            [3, [2, 3, 1, 6, 4, 5]],
            [2, [3, 2, 1, 6, 4, 5]],
            [1, [4, 2, 3, 1, 6, 5]],
            [1, [4, 3, 2, 1, 6, 5]],
            [1, [5, 3, 2, 1, 6, 4]],
        ]);
        foreach ([1, 2, 3, 99] as $pollId) {
            $r = $this->rankedOf(6, $votes, $pollId);
            $this->assertSame(5, $r['rounds'][0]['eliminatedOptionId']);
            $this->assertSame(4, $r['rounds'][1]['eliminatedOptionId']);
            $this->assertNull($r['rounds'][1]['tieBreak']);
            $round3 = array_column($r['rounds'][2]['counts'], 'count', 'optionId');
            $this->assertSame(4, $round3[2]);
            $this->assertSame(4, $round3[3]);
            $this->assertSame(3, $r['rounds'][2]['eliminatedOptionId']);
            $this->assertSame('previous', $r['rounds'][2]['tieBreak']);
        }
    }

    public function testRankedChoiceNamesTheTiedOptionsAndThoseTheLotWasDrawnAmong(): void {
        $ids = fn (array $r) => array_map(fn (array $x) => [$x['tiedOptionIds'], $x['lotOptionIds']], $r['rounds']);
        // no tie, a tie decided by round 1, the last round
        $previous = $this->rankings([[5, [1, 2, 3, 4]], [3, [2, 3, 1, 4]], [4, [3, 2, 1, 4]], [1, [4, 2, 3, 1]]]);
        $this->assertSame([[[], []], [[2, 3], []], [[], []]], $ids($this->rankedOf(4, $previous, 1)));
        // round 1: A 5, B 3, C 3, D 4, E 2 → E goes; round 2: B, C and D have 4, D was ahead in round 1, so the lot is between B and C
        $mixed = $this->rankings([[5, [1, 2, 3, 4, 5]], [3, [2, 1, 3, 4, 5]], [3, [3, 1, 2, 4, 5]], [4, [4, 1, 2, 3, 5]], [1, [5, 2, 1, 3, 4]], [1, [5, 3, 1, 2, 4]]]);
        foreach (range(1, 10) as $pollId) {
            $r = $this->rankedOf(5, $mixed, $pollId);
            $this->assertSame([[2, 3, 4], [2, 3]], $ids($r)[1]);
            $this->assertSame('lot', $r['rounds'][1]['tieBreak']);
            $this->assertContains($r['rounds'][1]['eliminatedOptionId'], [2, 3]);
        }
        // all remaining options tied: nobody drops out, no lot
        $this->assertSame([[[], []]], $ids($this->rankedOf(2, $this->rankings([[5, [1, 2]], [5, [2, 1]]]), 1)));
    }

    public function testRankedChoiceLotIsTheSameOnEveryCountOfThePoll(): void {
        // B and C tie in every round: the lot decides, and it does not depend on the order of the stored ballots
        $groups = [[4, [1, 2, 3]], [3, [2, 3, 1]], [3, [3, 2, 1]]];
        $votes = $this->rankings($groups);
        $reversed = $this->rankings(array_reverse($groups));
        foreach (range(1, 10) as $pollId) {
            $a = $this->rankedOf(3, $votes, $pollId);
            $b = $this->rankedOf(3, $reversed, $pollId);
            $this->assertSame($a['rounds'][0]['eliminatedOptionId'], $b['rounds'][0]['eliminatedOptionId']);
            $this->assertSame($a['winnerOptionId'], $b['winnerOptionId']);
            $this->assertSame($a, $this->rankedOf(3, $votes, $pollId));
        }
    }

    public function testRankedChoiceTieOfThreeEndsWithoutWinner(): void {
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 3, $this->rankings([[1, [1, 2, 3]], [1, [2, 3, 1]], [1, [3, 1, 2]]]));
        $this->assertVerdict('tie', [1, 2, 3], null, $r);
        $this->assertCount(1, $r['rounds']);
        $this->assertNull($r['rounds'][0]['eliminatedOptionId']);
        $this->assertNull($r['rounds'][0]['tieBreak']);
    }

    public function testRankedChoiceTieOfAllEndsWithoutWinner(): void {
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 2, $this->votes(
            ['ranking' => [1, 2]],
            ['ranking' => [2, 1]],
        ));
        $this->assertVerdict('tie', [1, 2], null, $r);
        $this->assertCount(1, $r['rounds']);
        $this->assertNull($r['rounds'][0]['eliminatedOptionId']);
    }

    public function testRankedChoiceCountsOnlyCompleteRankings(): void {
        // a ranking must name every option once: partial, empty or repeated rankings are not counted
        $r = $this->tallyOf(Constants::MODE_RANKED_CHOICE, 3, $this->votes(
            ['ranking' => [1, 2, 3]],
            ['ranking' => [1, 3, 2]],
            ['ranking' => [2, 1, 3]],
            ['ranking' => [1]],
            ['ranking' => [3]],
            ['ranking' => []],
            ['ranking' => [3, 3, 3]],
        ));
        $this->assertSame(3, $r['totalRespondents']);
        $this->assertSame(3, $r['countedBallots']);
        $this->assertSame(3, $r['rounds'][0]['totalVotes']);
        $this->assertSame(1, $r['winnerOptionId']);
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

    // -- malformed ballots already stored ---------------------------------------

    /** Stored ballots that do not fit a 3-option poll, as raw JSON: none may count or throw. */
    private const BROKEN = [
        '{"ranking":"x"}',
        '"5"',
        '{}',
        '[]',
        'null',
        '{"optionId":1',
        '{"scores":{"5":10,"05":10}}',
        '{"consent":{"1":"objection","01":"objection","001":"objection"}}',
        '{"selected":"all"}',
        '{"optionId":"1"}',
        '{"optionId":1,"extra":"' . 'x' . '"}',
    ];

    public static function validBallotsPerMode(): array {
        return [
            'simple' => [Constants::MODE_SIMPLE_MAJORITY, ['{"optionId":1}', '{"optionId":2}', '{"optionId":1}']],
            'absolute' => [Constants::MODE_ABSOLUTE_MAJORITY, ['{"optionId":1}', '{"optionId":3}']],
            'two thirds' => [Constants::MODE_TWO_THIRDS, ['{"optionId":2}', '{"optionId":2}', '{"optionId":1}']],
            'resistance' => [Constants::MODE_RESISTANCE, ['{"scores":{"1":0,"2":4,"3":10}}', '{"scores":{"1":3,"2":3,"3":3}}']],
            'consent' => [Constants::MODE_CONSENT, ['{"consent":{"1":"yes","2":"reservation","3":"objection"}}', '{"consent":{"1":"yes","2":"yes","3":"yes"}}']],
            'multiple choice' => [Constants::MODE_MULTIPLE_CHOICE, ['{"selected":[1,2]}', '{"selected":[3]}']],
            'ranked choice' => [Constants::MODE_RANKED_CHOICE, ['{"ranking":[1,2,3]}', '{"ranking":[3,1,2]}', '{"ranking":[2,3,1]}']],
        ];
    }

    /** @return Vote[] */
    private function rawVotes(array $json): array {
        return array_map(function (string $p): Vote {
            $v = new Vote();
            $v->setPayload($p);
            return $v;
        }, $json);
    }

    #[DataProvider('validBallotsPerMode')]
    public function testBrokenStoredBallotsAreSkippedAndCountNothing(string $mode, array $valid): void {
        $clean = $this->tallyOf($mode, 3, $this->rawVotes($valid));
        $mixed = $this->tallyOf($mode, 3, $this->rawVotes(array_merge(self::BROKEN, $valid, self::BROKEN)));
        $this->assertSame(count($valid), $clean['countedBallots']);
        $this->assertSame($clean, $mixed);
    }

    public function testBallotOfAnOlderVersionStillCounts(): void {
        // as older versions stored them: integer values, option ids as object keys
        $r = $this->tallyOf(Constants::MODE_RESISTANCE, 2, $this->rawVotes(['{"scores":{"1":3,"2":7}}']));
        $this->assertSame(1, $r['countedBallots']);
        $this->assertSame(3.0, $r['options'][0]['averageResistance']);
    }
}
