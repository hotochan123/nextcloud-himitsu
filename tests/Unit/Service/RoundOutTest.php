<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Service\ExportService;
use OCA\Himitsu\Service\ResultText;
use OCA\Himitsu\Service\TallyService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use PHPUnit\Framework\TestCase;

/** Ranked choice in words: who drops out in each round and why, from the real count to the text of the CSV and the mail. */
class RoundOutTest extends TestCase {
    /**
     * @param string[] $texts option texts, ids from 1
     * @param array<int, array{int, int[]}> $groups [number of ballots, ranking]
     */
    private function ranked(array $texts, array $groups, int $pollId = 1): array {
        $options = array_map(function (int $i, string $text) {
            $o = new PollOption();
            $o->setId($i + 1);
            $o->setText($text);
            return $o;
        }, array_keys($texts), $texts);
        $votes = [];
        foreach ($groups as [$n, $ranking]) {
            for ($i = 0; $i < $n; $i++) {
                $v = new Vote();
                $v->setPayload(json_encode(['ranking' => $ranking]));
                $votes[] = $v;
            }
        }
        return (new TallyService())->tally(Constants::MODE_RANKED_CHOICE, $options, $votes, 100, 0, 0, $pollId);
    }

    /** @return string[] one text per round */
    private function sentences(array $r, FakeL10n $l): array {
        return array_map(fn (array $round) => ResultText::roundOut($round, $l), $r['rounds']);
    }

    /** @return string[][] rows of the table of rounds, header first */
    private function table(array $r, FakeL10n $l): array {
        $poll = new Poll();
        $poll->setTitle('T');
        $poll->setMode(Constants::MODE_RANKED_CHOICE);
        $csv = substr((new ExportService())->toCsv($poll, $r, $l), 3);
        $rows = array_map(fn (string $line) => str_getcsv($line, ';', '"', ''), explode("\r\n", rtrim($csv, "\r\n")));
        return array_slice($rows, array_search([null], $rows, false) + 1);
    }

    private const EARLIER_ROUND = [[5, [1, 2, 3, 4]], [3, [2, 3, 1, 4]], [4, [3, 2, 1, 4]], [1, [4, 2, 3, 1]]];

    public function testDropsOutWithTheFewestVotesOrByAnEarlierRound(): void {
        $r = $this->ranked(['A', 'B', 'C', 'D'], self::EARLIER_ROUND);
        $this->assertSame(['“D” drops out.', '“B” drops out: as many votes as “C”, but fewer in an earlier round.', ''], $this->sentences($r, FakeL10n::english()));
        $this->assertSame(['„D“ scheidet aus.', '„B“ scheidet aus: gleich viele Stimmen wie „C“, aber weniger in einer früheren Runde.', ''], $this->sentences($r, FakeL10n::german()));
        $this->assertSame('', ResultText::lots($r, FakeL10n::english()));
    }

    public function testEarlierRoundNamesEveryTiedOption(): void {
        // round 1: A 6, B 2, C 3, D 3, E 1 → E goes to B; round 2: B, C and D have 3
        $r = $this->ranked(['A', 'B', 'C', 'D', 'E'], [[6, [1, 2, 3, 4, 5]], [2, [2, 1, 3, 4, 5]], [3, [3, 1, 2, 4, 5]], [3, [4, 1, 2, 3, 5]], [1, [5, 2, 1, 3, 4]]]);
        $this->assertSame('„B“ scheidet aus: gleich viele Stimmen wie „C“ und „D“, aber weniger in einer früheren Runde.', $this->sentences($r, FakeL10n::german())[1]);
    }

    public function testLotNamesEveryOptionItWasDrawnAmong(): void {
        // B, C, D and E have one vote each in round 1
        $r = $this->ranked(['A', 'B', 'C', 'D', 'E'], [[3, [1, 2, 3, 4, 5]], [1, [2, 1, 3, 4, 5]], [1, [3, 1, 2, 4, 5]], [1, [4, 1, 2, 3, 5]], [1, [5, 1, 2, 3, 4]]]);
        $out = $r['rounds'][0]['eliminatedOptionId'];
        [$b, $c, $d] = array_values(array_diff_key([2 => 'B', 3 => 'C', 4 => 'D', 5 => 'E'], [$out => true]));
        $name = 'ABCDE'[$out - 1];
        $this->assertSame("“{$name}” drops out: tied with “{$b}”, “{$c}” and “{$d}”, decided by lot.", $this->sentences($r, FakeL10n::english())[0]);
        $this->assertSame("„{$name}“ scheidet aus: Gleichstand mit „{$b}“, „{$c}“ und „{$d}“, das Los hat entschieden.", $this->sentences($r, FakeL10n::german())[0]);
        $this->assertSame("Bei Gleichstand auf dem letzten Platz hat das Los entschieden, wer ausscheidet: „{$name}“ (Runde 1).", ResultText::lots($r, FakeL10n::german()));
    }

    public function testLotAfterAnEarlierRoundSaysWhatDecidedAgainstWhom(): void {
        // round 2: B, C and D have 4; D had more in round 1, between B and C a lot decides
        $r = $this->ranked(['A', 'B', 'C', 'D', 'E'], [[5, [1, 2, 3, 4, 5]], [3, [2, 1, 3, 4, 5]], [3, [3, 1, 2, 4, 5]], [4, [4, 1, 2, 3, 5]], [1, [5, 2, 1, 3, 4]], [1, [5, 3, 1, 2, 4]]]);
        [$out, $other] = $r['rounds'][1]['eliminatedOptionId'] === 2 ? ['B', 'C'] : ['C', 'B'];
        $this->assertSame("“{$out}” drops out: as many votes as “D”, but fewer in an earlier round. Also tied with “{$other}”, decided by lot.", $this->sentences($r, FakeL10n::english())[1]);
        $this->assertSame("„{$out}“ scheidet aus: gleich viele Stimmen wie „D“, aber weniger in einer früheren Runde. Auch Gleichstand mit „{$other}“, hier hat das Los entschieden.", $this->sentences($r, FakeL10n::german())[1]);
    }

    public function testNobodyDropsOutWhenAllRemainingOptionsAreTied(): void {
        foreach ([$this->ranked(['A', 'B'], [[5, [1, 2]], [5, [2, 1]]]), $this->ranked(['A', 'B', 'C'], [[4, [1, 2, 3]], [4, [2, 3, 1]], [4, [3, 1, 2]]]), $this->ranked(['A', 'B'], [])] as $r) {
            $this->assertSame([''], $this->sentences($r, FakeL10n::german()));
            $this->assertSame('', ResultText::lots($r, FakeL10n::german()));
        }
    }

    public function testLotsOfSeveralRoundsAreOneSentence(): void {
        $round = fn (?int $out, ?string $tieBreak) => ['counts' => [['optionId' => 1, 'text' => '100 % %n', 'count' => 1], ['optionId' => 2, 'text' => 'B', 'count' => 1]], 'eliminatedOptionId' => $out, 'tieBreak' => $tieBreak];
        $r = ['type' => 'ranked_choice', 'rounds' => [$round(1, 'lot'), $round(2, 'previous'), $round(2, 'lot'), $round(null, null)]];
        $this->assertSame('Dropped out by lot after a tie for last place: “100 % %n” (round 1) and “B” (round 3).', ResultText::lots($r, FakeL10n::english()));
    }

    public function testCsvSaysItInTheRowOfTheOptionThatDropsOut(): void {
        $r = $this->ranked(['=1+1', 'B; "x"', 'C', 'D'], self::EARLIER_ROUND);
        $de = $this->table($r, FakeL10n::german());
        $this->assertSame(['Runde', 'Option', 'Stimmen', 'Anteil der Stimmen (%)', 'Scheidet aus'], $de[0]);
        $this->assertSame(['1', 'D', '1', '7,7', '„D“ scheidet aus.'], $de[4]);
        $this->assertSame(['2', 'B; "x"', '4', '30,8', '„B; "x"“ scheidet aus: gleich viele Stimmen wie „C“, aber weniger in einer früheren Runde.'], $de[6]);
        $this->assertSame(['', '', '', '', '', '', ''], array_column([$de[1], $de[2], $de[3], $de[5], $de[7], $de[8], $de[9]], 4));
        $this->assertCount(10, $de);
        $this->assertSame(['Round', 'Option', 'Votes', 'Share of votes (%)', 'Drops out'], $this->table($r, FakeL10n::english())[0]);
    }
}
