<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Db\Voter;
use OCA\Himitsu\Db\VoterMapper;
use OCA\Himitsu\Service\TallyService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\AppFramework\Db\DoesNotExistException;
use PHPUnit\Framework\Attributes\DataProvider;

class PollServiceTest extends PollTestCase {
    private function create(array $override = []): Poll {
        $a = $override + [
            'title' => 'Lunch',
            'description' => '',
            'mode' => Constants::MODE_SIMPLE_MAJORITY,
            'options' => ['Pizza', 'Sushi'],
            'threshold' => 0,
            'maxSelections' => 0,
            'quorum' => 0,
            'closesAt' => null,
            'voters' => [['type' => 'group', 'id' => 'big']],
        ];
        return $this->service->createPoll(
            $a['title'], $a['description'], $a['mode'], $a['voters'], 'olga',
            $a['options'], $a['threshold'], $a['maxSelections'], $a['quorum'], $a['closesAt'],
        );
    }

    // -- createPoll: limits ---------------------------------------------------------

    public static function invalidPolls(): array {
        return [
            'unknown mode' => [['mode' => 'dictatorship']],
            'empty title' => [['title' => '   ']],
            'title 256 chars' => [['title' => str_repeat('ä', 256)]],
            'description 2001 chars' => [['description' => str_repeat('ä', 2001)]],
            'option 501 chars' => [['options' => ['Pizza', str_repeat('ä', 501)]]],
            '51 options' => [['options' => array_map(fn ($i) => "Option $i", range(1, 51))]],
            'one option' => [['options' => ['Pizza', '  ', '']]],
            'threshold below 0' => [['threshold' => -1]],
            'threshold above 100' => [['threshold' => 101]],
            'quorum below 0' => [['quorum' => -1]],
            'quorum above 100' => [['quorum' => 101]],
            'deadline in the past' => [['closesAt' => time() - 60]],
            'no voters' => [['voters' => []]],
            'two eligible voters' => [['voters' => [['type' => 'group', 'id' => 'team']]]],
            'group of others' => [['voters' => [['type' => 'group', 'id' => 'foreign']]]],
            'unknown group' => [['voters' => [['type' => 'group', 'id' => 'gone'], ['type' => 'group', 'id' => 'big']]]],
            'person the search does not find' => [['voters' => [['type' => 'group', 'id' => 'big'], ['type' => 'user', 'id' => 'mallory']]]],
            'unknown type' => [['voters' => [['type' => 'everyone', 'id' => 'x'], ['type' => 'group', 'id' => 'big']]]],
            'entry without id' => [['voters' => [['type' => 'user'], ['type' => 'group', 'id' => 'big']]]],
            'entry not a list' => [['voters' => ['alice', ['type' => 'group', 'id' => 'big']]]],
            '101 entries' => [['voters' => array_map(fn ($i) => ['type' => 'user', 'id' => 'alice' . $i], range(1, 101))]],
        ];
    }

    #[DataProvider('invalidPolls')]
    public function testCreatePollRejectsInvalidInput(array $override): void {
        try {
            $this->create($override);
            $this->fail('expected InvalidArgumentException');
        } catch (\InvalidArgumentException) {
            $this->assertSame([], $this->insertedPolls);
            $this->assertSame([], $this->insertedOptions);
            $this->assertSame([], $this->insertedVoters);
        }
    }

    public function testCreatePollAcceptsValuesRightAtTheLimits(): void {
        $options = array_map(fn ($i) => "Option $i", range(1, 49));
        $options[] = str_repeat('ä', 500);
        $poll = $this->create([
            'title' => str_repeat('ä', 255),
            'description' => str_repeat('ä', 2000),
            'options' => $options,
            'threshold' => 100,
            'quorum' => 100,
        ]);
        $this->assertSame(255, mb_strlen($poll->getTitle()));
        $this->assertCount(50, $this->insertedOptions);
        $this->assertSame(100, $poll->getThresholdPercent());
        $this->assertSame(100, $poll->getQuorumPercent());
    }

    public function testThresholdIsStoredAsGivenAndTheDefaultExplicitly(): void {
        $stored = fn (string $mode, ?int $threshold) => $this->create(['mode' => $mode, 'threshold' => $threshold])->getThresholdPercent();
        $this->assertSame(50, $stored(Constants::MODE_RESISTANCE, null), 'not given: average 5');
        $this->assertSame(0, $stored(Constants::MODE_RESISTANCE, 0), '0 means 0');
        $this->assertSame(35, $stored(Constants::MODE_RESISTANCE, 35));
        $this->assertSame(0, $stored(Constants::MODE_SIMPLE_MAJORITY, null));
        // the parameter left out altogether, as an older client does
        $voters = [['type' => 'group', 'id' => 'big']];
        $this->assertSame(50, $this->service->createPoll('Lunch', '', Constants::MODE_RESISTANCE, $voters, 'olga', ['Pizza', 'Sushi'])->getThresholdPercent());
    }

    public function testCreatePollTrimsAndDropsEmptyOptions(): void {
        $poll = $this->create(['title' => '  Lunch  ', 'options' => ['  Pizza ', '', '   ', 'Sushi']]);
        $this->assertSame('Lunch', $poll->getTitle());
        $this->assertSame(['Pizza', 'Sushi'], array_map(fn (PollOption $o) => $o->getText(), $this->insertedOptions));
        $this->assertSame([0, 1], array_map(fn (PollOption $o) => $o->getPosition(), $this->insertedOptions));
        $this->assertSame([$poll->getId(), $poll->getId()], array_map(fn (PollOption $o) => $o->getPollId(), $this->insertedOptions));
        $this->assertSame(Constants::STATUS_OPEN, $poll->getStatus());
        $this->assertSame('olga', $poll->getOwnerUid());
    }

    public function testCreatePollDeadlineZeroMeansNoneFutureIsKept(): void {
        $this->assertNull($this->create(['closesAt' => 0])->getClosesAt());
        $future = time() + 3600;
        $this->assertSame($future, $this->create(['closesAt' => $future])->getClosesAt());
    }

    public function testConsentWithoutAnyOptionIsRefused(): void {
        try {
            $this->create(['mode' => Constants::MODE_CONSENT, 'options' => ['  ', '']]);
            $this->fail('expected InvalidArgumentException');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame('Mindestens eine Option erforderlich', $e->getMessage());
            $this->assertCount(0, $this->insertedPolls);
        }
    }

    public static function optionLimits(): array {
        return [
            'simple majority' => [Constants::MODE_SIMPLE_MAJORITY, 2],
            'absolute majority' => [Constants::MODE_ABSOLUTE_MAJORITY, 2],
            'two thirds' => [Constants::MODE_TWO_THIRDS, 2],
            'multiple choice' => [Constants::MODE_MULTIPLE_CHOICE, 2],
            'resistance' => [Constants::MODE_RESISTANCE, 2],
            'consent' => [Constants::MODE_CONSENT, 1],
            'ranked choice' => [Constants::MODE_RANKED_CHOICE, 2],
        ];
    }

    #[DataProvider('optionLimits')]
    public function testOptionCountPerMode(string $mode, int $min): void {
        $options = fn (int $count) => $count === 0 ? [] : array_map(fn ($i) => "Option $i", range(1, $count));
        foreach ([$min, 50] as $count) {
            $this->insertedOptions = [];
            $this->create(['mode' => $mode, 'options' => $options($count)]);
            $this->assertCount($count, $this->insertedOptions);
        }
        $this->insertedOptions = [];
        foreach (array_unique([0, $min - 1, 51]) as $count) {
            try {
                $this->create(['mode' => $mode, 'options' => $options($count)]);
                $this->fail("$count options accepted");
            } catch (\InvalidArgumentException) {
                $this->assertSame([], $this->insertedOptions);
            }
        }
    }

    public function testMultipleChoiceMaxSelectionsIsClampedToTwoUpToOptionCount(): void {
        $four = ['A', 'B', 'C', 'D'];
        $mc = Constants::MODE_MULTIPLE_CHOICE;
        $this->assertSame(4, $this->create(['mode' => $mc, 'options' => $four, 'maxSelections' => 0])->getMaxSelections());
        $this->assertSame(2, $this->create(['mode' => $mc, 'options' => $four, 'maxSelections' => 1])->getMaxSelections());
        $this->assertSame(3, $this->create(['mode' => $mc, 'options' => $four, 'maxSelections' => 3])->getMaxSelections());
        $this->assertSame(4, $this->create(['mode' => $mc, 'options' => $four, 'maxSelections' => 9])->getMaxSelections());
        // other modes store no limit
        $this->assertSame(0, $this->create(['maxSelections' => 3])->getMaxSelections());
    }

    // -- the mixed voter list ----------------------------------------------------------

    public function testListedPersonVotesOnceOutsiderNot(): void {
        $this->listPoll([['group', 'team'], ['user', 'dave']]);
        $this->service->castVote(5, 'dave', ['optionId' => 1]);
        $this->votedTokens[] = $this->insertedVotes[0]->getTokenHash();
        $this->expectVoteRejected('dave', ['optionId' => 1], 'bereits abgestimmt', 1);
        $this->expectNoPollFor(fn () => $this->service->castVote(5, 'erin', ['optionId' => 1]));
        $this->assertCount(1, $this->insertedVotes);
    }

    public function testCreateStoresTheMergedListWithLabels(): void {
        $poll = $this->create(['voters' => [
            ['type' => 'group', 'id' => 'team'],
            ['type' => 'user', 'id' => 'dave'],
            ['type' => 'group', 'id' => 'team'],
            ['type' => 'user', 'id' => 'alice'],
        ]]);
        $this->assertSame(Constants::SOURCE_MIXED, $poll->getSourceType());
        $this->assertSame(
            [['group', 'team', 'Team'], ['user', 'dave', 'Dave D.'], ['user', 'alice', 'Alice A.']],
            array_map(fn (Voter $v) => [$v->getType(), $v->getRefId(), $v->getLabel()], $this->insertedVoters)
        );
        $this->assertSame([$poll->getId(), $poll->getId(), $poll->getId()], array_map(fn (Voter $v) => $v->getPollId(), $this->insertedVoters));
        $this->db->expects($this->never())->method('rollBack');
    }

    public function testCreateWithThreeEligibleIsAcceptedTwoIsRefused(): void {
        // team (alice, bob) + dave = 3
        $this->create(['voters' => [['type' => 'group', 'id' => 'team'], ['type' => 'user', 'id' => 'dave']]]);
        $this->assertCount(1, $this->insertedPolls);
        // team + alice (already in team) = 2
        try {
            $this->create(['voters' => [['type' => 'group', 'id' => 'team'], ['type' => 'user', 'id' => 'alice']]]);
            $this->fail('expected InvalidArgumentException');
        } catch (\InvalidArgumentException $e) {
            $this->assertStringContainsString('mindestens 3', $e->getMessage());
            $this->assertStringContainsString('2', $e->getMessage());
        }
        $this->assertCount(1, $this->insertedPolls);
    }

    public function testCreateRollsBackWhenAVoterRowFails(): void {
        $voters = $this->createMock(VoterMapper::class);
        $voters->method('insert')->willThrowException(new \RuntimeException('db down'));
        $this->voters = $voters;
        $this->service = $this->service(FakeL10n::german());
        $this->db->expects($this->once())->method('rollBack');
        $this->db->expects($this->never())->method('commit');
        $this->expectExceptionMessage('db down');
        $this->create();
    }

    public function testCreatorInTheListCountsOnceAndIsEligible(): void {
        // team (alice, bob) + olga = 3
        $poll = $this->create(['voters' => [['type' => 'group', 'id' => 'team'], ['type' => 'user', 'id' => 'olga']]]);
        $this->assertCount(1, $this->insertedPolls);
        $this->assertSame(['user', 'olga', 'Olga O.'], [$this->insertedVoters[1]->getType(), $this->insertedVoters[1]->getRefId(), $this->insertedVoters[1]->getLabel()]);
        // a group olga is in (alice, bob, olga) + olga herself: olga counts once
        $this->assertSame(3, $this->voterService->countEntries([['type' => 'group', 'id' => 'mine'], ['type' => 'user', 'id' => 'olga']]));
        $listed = $this->listPoll([['group', 'team'], ['user', 'olga']]);
        $this->assertTrue($this->voterService->isEligible($listed, 'olga'));
        $this->assertSame(3, $this->voterService->getEligibleVoterCount($listed));
    }

    // -- castVote -------------------------------------------------------------------------

    public function testEligibleVoterVotesAndTheVoteHoldsNoUid(): void {
        $this->poll();
        $this->service->castVote(5, 'alice', ['optionId' => 1]);
        $this->assertCount(1, $this->insertedVotes);
        $vote = $this->insertedVotes[0];
        $this->assertSame(5, $vote->getPollId());
        $this->assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $vote->getTokenHash());
        $this->assertSame('{"optionId":1}', $vote->getPayload());
        foreach ([$vote->getTokenHash(), $vote->getPayload(), json_encode($vote->jsonSerialize())] as $stored) {
            $this->assertStringNotContainsString('alice', $stored);
        }
    }

    public function testAVoteCarriesNoTimeOfCasting(): void {
        $this->poll();
        $this->service->castVote(5, 'alice', ['optionId' => 1]);
        $vote = $this->insertedVotes[0];
        $this->assertSame(['pollId' => 5, 'payload' => ['optionId' => 1]], $vote->jsonSerialize());
        $this->assertSame(['pollId', 'tokenHash', 'payload'], array_keys($vote->getUpdatedFields()), 'nothing else is set on a vote');
    }

    public function testSameVoterTwiceAtTheSameMomentGetsAlreadyVoted(): void {
        $this->poll();
        $votes = $this->createMock(VoteMapper::class);
        $votes->method('hasVoted')->willReturn(false);
        $votes->method('insertWithRandomId')->willReturn(false);
        $this->votes = $votes;
        $this->service = $this->service(FakeL10n::german());
        try {
            $this->service->castVote(5, 'alice', ['optionId' => 1]);
            $this->fail('expected RuntimeException');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('bereits abgestimmt', $e->getMessage());
        }
    }

    /** Every frame of the exception and of those it wraps, as Nextcloud's log writes them. */
    private function assertNoArguments(\Throwable $e): void {
        for (; $e !== null; $e = $e->getPrevious()) {
            foreach ($e->getTrace() as $frame) {
                if (in_array($frame['function'], ['include', 'include_once', 'require', 'require_once'], true)) {
                    continue; // PHP always names the file here
                }
                $this->assertArrayNotHasKey('args', $frame, ($frame['class'] ?? '') . '::' . $frame['function']);
            }
        }
    }

    public function testAnErrorWhileVotingCarriesNoArguments(): void {
        $before = ini_set('zend.exception_ignore_args', '0');
        try {
            $this->assertArrayHasKey('args', (fn (int $x) => new \Exception())(1)->getTrace()[0], 'PHP collects arguments here');
            $this->poll();
            $votes = $this->createMock(VoteMapper::class);
            $votes->method('insertWithRandomId')->willReturnCallback(function (): bool {
                throw new \OCP\DB\Exception('disk full', 0, new \LogicException('driver'));
            });
            $tokens = 0;
            $votes->method('hasVoted')->willReturnCallback(function () use (&$tokens): bool {
                if (++$tokens > 1) {
                    throw new \OCP\DB\Exception('gone');
                }
                return false;
            });
            $this->votes = $votes;
            $service = $this->service(FakeL10n::german());
            foreach ([fn () => $service->castVote(5, 'alice', ['optionId' => 1]), fn () => $service->hasCurrentUserVoted(5, 'alice')] as $call) {
                try {
                    $call();
                    $this->fail('expected the database error');
                } catch (\OCP\DB\Exception $e) {
                    $this->assertNoArguments($e);
                    $this->assertNotSame('', $e->getFile());
                }
                $this->assertSame('0', ini_get('zend.exception_ignore_args'), 'back to the value before');
            }
        } finally {
            ini_set('zend.exception_ignore_args', (string)$before);
        }
    }

    public function testAnErrorWhileCheckingWhoMayVoteCarriesNoArguments(): void {
        $before = ini_set('zend.exception_ignore_args', '0');
        try {
            $this->poll();
            $this->voters = $this->createMock(VoterMapper::class);
            $this->voters->method('findByPoll')->willReturnCallback(fn () => throw new \OCP\DB\Exception('gone'));
            try {
                $this->service(FakeL10n::german())->castVote(5, 'alice', ['optionId' => 1]);
                $this->fail('expected the database error');
            } catch (\OCP\DB\Exception $e) {
                $this->assertContains('isEligible', array_column($e->getTrace(), 'function'));
                $this->assertNoArguments($e);
            }
        } finally {
            ini_set('zend.exception_ignore_args', (string)$before);
        }
    }

    public function testVotingLeavesTheSettingForArgumentsAsItWas(): void {
        $before = ini_get('zend.exception_ignore_args');
        try {
            foreach (['0', '1'] as $value) {
                ini_set('zend.exception_ignore_args', $value);
                $this->poll();
                $this->service->castVote(5, 'alice', ['optionId' => 1]);
                $this->assertSame($value, ini_get('zend.exception_ignore_args'));
                $this->service->hasCurrentUserVoted(5, 'alice');
                $this->assertSame($value, ini_get('zend.exception_ignore_args'));
            }
        } finally {
            ini_set('zend.exception_ignore_args', (string)$before);
        }
    }

    public function testClosedPollTakesNoVote(): void {
        $this->poll(status: Constants::STATUS_CLOSED);
        $this->expectVoteRejected('alice', ['optionId' => 1], 'geschlossen');
    }

    public function testCreatorWhoIsNoVoterReadsWhyTheyCannotVote(): void {
        $this->poll();
        $this->expectVoteRejected('olga', ['optionId' => 1], 'Nicht wahlberechtigt');
    }

    public function testForOutsidersThePollDoesNotExistOpenOrClosed(): void {
        $poll = $this->poll();
        $this->polls->expects($this->never())->method('delete');
        foreach ([Constants::STATUS_OPEN, Constants::STATUS_CLOSED] as $status) {
            $poll->setStatus($status);
            $this->expectNoPollFor(fn () => $this->service->findFor(5, 'mallory'));
            $this->expectNoPollFor(fn () => $this->service->castVote(5, 'mallory', ['optionId' => 1]));
            $this->expectNoPollFor(fn () => $this->service->castVote(5, 'mallory', ['ranking' => 'x']));
            $this->expectNoPollFor(fn () => $this->service->closePoll(5, 'mallory'));
            $this->expectNoPollFor(fn () => $this->service->deletePoll(5, 'mallory'));
            $this->assertSame($poll, $this->service->findFor(5, 'olga'));
            $this->assertSame($poll, $this->service->findFor(5, 'alice'));
        }
        $this->assertSame([], $this->insertedVotes);
        $this->assertSame([], $this->closed);
    }

    private function expectNoPollFor(callable $ask): void {
        try {
            $ask();
        } catch (DoesNotExistException) {
            return;
        }
        $this->fail('expected DoesNotExistException');
    }

    public function testSecondVoteIsRejected(): void {
        $this->poll();
        $this->service->castVote(5, 'alice', ['optionId' => 1]);
        $this->votedTokens[] = $this->insertedVotes[0]->getTokenHash();
        $this->assertTrue($this->service->hasCurrentUserVoted(5, 'alice'));
        $this->assertFalse($this->service->hasCurrentUserVoted(5, 'bob'));
        $this->expectVoteRejected('alice', ['optionId' => 2], 'bereits abgestimmt', 1);
        // bob still may
        $this->service->castVote(5, 'bob', ['optionId' => 2]);
        $this->assertCount(2, $this->insertedVotes);
    }

    public function testMultipleChoiceWithAnOptionTwiceIsRefused(): void {
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->expectBallotRefused('alice', ['selected' => [3, 3]]);
        $this->expectBallotRefused('alice', ['selected' => [3, '3']]);
    }

    public function testMultipleChoiceIsStoredAsSent(): void {
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->service->castVote(5, 'alice', ['selected' => [3, 1]]);
        $this->assertSame('{"selected":[3,1]}', $this->insertedVotes[0]->getPayload());
    }

    /** One refused hand-made ballot per voting method; nothing is stored, the person may still vote. */
    public static function handMadeBallots(): array {
        return [
            'single: extra data' => [Constants::MODE_SIMPLE_MAJORITY, ['optionId' => 1, 'note' => str_repeat('x', 10000)]],
            'single: foreign option' => [Constants::MODE_ABSOLUTE_MAJORITY, ['optionId' => 99]],
            'single: id as string' => [Constants::MODE_TWO_THIRDS, ['optionId' => '1']],
            'single: wrong key' => [Constants::MODE_SIMPLE_MAJORITY, ['selected' => [1]]],
            'resistance: "5" and "05"' => [Constants::MODE_RESISTANCE, ['scores' => [1 => 10, '01' => 10, 2 => 0, 3 => 0]]],
            'resistance: 11' => [Constants::MODE_RESISTANCE, ['scores' => [1 => 11, 2 => 0, 3 => 0]]],
            'resistance: missing option' => [Constants::MODE_RESISTANCE, ['scores' => [1 => 0, 2 => 0]]],
            'consent: "005"' => [Constants::MODE_CONSENT, ['consent' => [1 => 'objection', '001' => 'objection', 2 => 'yes', 3 => 'yes']]],
            'consent: unknown value' => [Constants::MODE_CONSENT, ['consent' => [1 => 'veto', 2 => 'yes', 3 => 'yes']]],
            'multiple: foreign option' => [Constants::MODE_MULTIPLE_CHOICE, ['selected' => [1, 99]]],
            'ranked: "x"' => [Constants::MODE_RANKED_CHOICE, ['ranking' => 'x']],
            'ranked: partial' => [Constants::MODE_RANKED_CHOICE, ['ranking' => [1, 2]]],
            'ranked: twice' => [Constants::MODE_RANKED_CHOICE, ['ranking' => [1, 1, 2]]],
            'not a ballot' => [Constants::MODE_CONSENT, []],
        ];
    }

    #[DataProvider('handMadeBallots')]
    public function testHandMadeBallotIsRefusedAndNothingStored(string $mode, array $payload): void {
        $this->poll($mode);
        $this->expectBallotRefused('alice', $payload);
    }

    public function testBallotsAreStoredInTheirOneForm(): void {
        $this->poll(Constants::MODE_CONSENT);
        // keys in any order come out in option order, the values as they are
        $this->service->castVote(5, 'alice', ['consent' => [3 => 'objection', 1 => 'yes', 2 => 'reservation']]);
        $this->assertSame('{"consent":{"1":"yes","2":"reservation","3":"objection"}}', $this->insertedVotes[0]->getPayload());
    }

    private function expectBallotRefused(string $uid, array $payload): void {
        try {
            $this->service->castVote(5, $uid, $payload);
            $this->fail('expected InvalidArgumentException');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame('Dieser Stimmzettel passt nicht zu dieser Abstimmung', $e->getMessage());
            $this->assertCount(0, $this->insertedVotes);
        }
    }

    public function testMultipleChoiceTooManyIsRejected(): void {
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->expectVoteRejected('alice', ['selected' => [1, 2, 3]], 'Zu viele');
    }

    public function testMultipleChoiceEmptyIsRejected(): void {
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->expectVoteRejected('alice', ['selected' => []], 'mindestens eine');
    }

    private function expectVoteRejected(string $uid, array $payload, string $message, int $votesBefore = 0): void {
        try {
            $this->service->castVote(5, $uid, $payload);
            $this->fail('expected RuntimeException');
        } catch (\RuntimeException|\InvalidArgumentException $e) {
            $this->assertStringContainsString($message, $e->getMessage());
            $this->assertStringNotContainsString($uid, $e->getMessage());
            $this->assertCount($votesBefore, $this->insertedVotes);
        }
    }

    public function testResultsCountOnlyFittingBallotsAndNameTheOthers(): void {
        $this->poll(Constants::MODE_RANKED_CHOICE, Constants::STATUS_CLOSED);
        $this->votes->method('findByPoll')->willReturn(array_map(function (string $p): Vote {
            $v = new Vote();
            $v->setPayload($p);
            return $v;
        }, ['{"ranking":[2,1,3]}', '{"ranking":"x"}', '{"ranking":[1,2]}', '{"ranking":[2,3,1]}']));
        $r = $this->service->getResults(5);
        $this->assertSame(2, $r['turnout']['voted']);
        $this->assertSame(2, $r['turnout']['invalid']);
        $this->assertSame(2, $r['winnerOptionId']);
        $this->assertArrayNotHasKey('countedBallots', $r);
    }

    public static function turnouts(): array {
        // voted, eligible, minimum turnout, reached?, shown percentage
        return [
            '31 of 47 is below 66' => [31, 47, 66, false, 65.96],
            '31 of 47 is above 65' => [31, 47, 65, true, 66.0],
            '17 of 21 is below 81' => [17, 21, 81, false, 80.95],
            '17 of 21 is above 80' => [17, 21, 80, true, 81.0],
            'exactly half' => [1, 2, 50, true, 50.0],
            'exactly 66' => [33, 50, 66, true, 66.0],
            'one vote below 66 of 50' => [32, 50, 66, false, 64.0],
            'everyone' => [3, 3, 100, true, 100.0],
            'one missing of 2001' => [2000, 2001, 100, false, 99.95],
            'two thirds are below 67' => [2, 3, 67, false, 66.7],
            'just above 33' => [331, 1003, 33, true, 33.001],
            'no votes' => [0, 5, 1, false, 0.0],
            'nobody eligible' => [0, 0, 50, false, 0.0],
            'votes left of a group that is empty now' => [2, 0, 50, false, 0.0],
            'no minimum' => [31, 47, 0, null, 66.0],
        ];
    }

    #[DataProvider('turnouts')]
    public function testMinimumTurnoutIsDecidedOnWholeCounts(int $voted, int $eligible, int $quorum, ?bool $reached, float $shown): void {
        $p = $this->poll(Constants::MODE_SIMPLE_MAJORITY, Constants::STATUS_CLOSED);
        $p->setQuorumPercent($quorum);
        $p->setSourceId('g' . $eligible);
        $this->votes->method('findByPoll')->willReturn(array_map(function (): Vote {
            $v = new Vote();
            $v->setPayload('{"optionId":1}');
            return $v;
        }, $voted > 0 ? range(1, $voted) : []));

        $r = $this->service->getResults(5);
        $this->assertSame([$voted, $eligible], [$r['turnout']['voted'], $r['turnout']['eligible']]);
        $this->assertSame($shown, $r['turnout']['percent']);
        $this->assertSame($reached, $r['quorum']['reached'] ?? null);
    }

    /** @return array<string, array{string, string[]}> per method ballots that would pass (or lead) without a minimum turnout */
    public static function decidedPolls(): array {
        return [
            'simple majority' => [Constants::MODE_SIMPLE_MAJORITY, ['{"optionId":1}', '{"optionId":1}', '{"optionId":2}']],
            'absolute majority' => [Constants::MODE_ABSOLUTE_MAJORITY, ['{"optionId":1}', '{"optionId":1}', '{"optionId":2}']],
            'two thirds' => [Constants::MODE_TWO_THIRDS, ['{"optionId":1}', '{"optionId":1}', '{"optionId":2}']],
            'resistance' => [Constants::MODE_RESISTANCE, array_fill(0, 3, '{"scores":{"1":0,"2":4,"3":9}}')],
            'consent' => [Constants::MODE_CONSENT, array_fill(0, 3, '{"consent":{"1":"yes","2":"reservation","3":"objection"}}')],
            'multiple choice' => [Constants::MODE_MULTIPLE_CHOICE, ['{"selected":[1,2]}', '{"selected":[1]}', '{"selected":[1]}']],
            'ranked choice' => [Constants::MODE_RANKED_CHOICE, ['{"ranking":[1,2,3]}', '{"ranking":[1,3,2]}', '{"ranking":[2,1,3]}']],
            'a tie' => [Constants::MODE_SIMPLE_MAJORITY, ['{"optionId":1}', '{"optionId":2}', '{"optionId":3}']],
            'no votes' => [Constants::MODE_SIMPLE_MAJORITY, []],
        ];
    }

    /** @param string[] $payloads */
    #[DataProvider('decidedPolls')]
    public function testAMissedMinimumTurnoutLeavesNoWinnerAndNothingPassed(string $mode, array $payloads): void {
        $p = $this->poll($mode, Constants::STATUS_CLOSED);
        $p->setThresholdPercent(50);
        $p->setSourceId('g7');
        $this->votes->method('findByPoll')->willReturn(array_map(function (string $payload): Vote {
            $v = new Vote();
            $v->setPayload($payload);
            return $v;
        }, $payloads));
        $counted = $this->service->getResults(5);
        // what says who is ahead or passed; everything else are counts and must not change
        $verdict = ['outcome' => 0, 'leadingOptionIds' => 0, 'winnerOptionId' => 0, 'mostChosenOptionId' => 0, 'passed' => 0, 'quorum' => 0];
        $this->assertSame($mode === Constants::MODE_MULTIPLE_CHOICE ? 1 : null, $counted['mostChosenOptionId'] ?? null);
        $numbers = function (array $r) use ($verdict, $mode): array {
            $r = array_diff_key($r, $verdict);
            if ($mode === Constants::MODE_CONSENT) {
                $r['options'] = array_map(fn (array $o) => array_diff_key($o, ['passed' => 0]), $r['options']);
            }
            return $r;
        };

        $p->setQuorumPercent(50); // 3 of 7
        foreach ([Constants::STATUS_CLOSED => 'not_valid', Constants::STATUS_OPEN => 'turnout_pending'] as $status => $outcome) {
            $p->setStatus($status);
            $r = $this->service->getResults(5);
            $this->assertFalse($r['quorum']['reached']);
            $this->assertSame([$outcome, [], null], [$r['outcome'], $r['leadingOptionIds'], $r['winnerOptionId']]);
            $this->assertFalse($r['passed'] ?? false);
            $this->assertNull($r['mostChosenOptionId'] ?? null);
            if ($mode === Constants::MODE_CONSENT) {
                $this->assertSame([false, false, false], array_column($r['options'], 'passed'));
            }
            $this->assertSame($numbers($counted), $numbers($r));
        }

        // reached exactly: 3 of 6; the verdict of the votes stands
        if ($payloads !== []) {
            $p->setStatus(Constants::STATUS_CLOSED);
            $p->setSourceId('g6');
            $r = $this->service->getResults(5);
            $this->assertTrue($r['quorum']['reached']);
            $this->assertSame(array_intersect_key($counted, ['quorum' => 0] + $verdict), array_diff_key(array_intersect_key($r, $verdict), ['quorum' => 0]));
        }
    }

    public function testClosedRankedPollIsCountedOnReadWithOneEliminationPerRound(): void {
        // 4x A, 3x B>C, 3x C>B: counted on every read, so a closed poll gets the instant-runoff result
        $this->poll(Constants::MODE_RANKED_CHOICE, Constants::STATUS_CLOSED);
        $payloads = array_merge(
            array_fill(0, 4, '{"ranking":[1,2,3]}'),
            array_fill(0, 3, '{"ranking":[2,3,1]}'),
            array_fill(0, 3, '{"ranking":[3,2,1]}'),
        );
        $this->votes->method('findByPoll')->willReturnCallback(fn () => array_map(function (string $p): Vote {
            $v = new Vote();
            $v->setPayload($p);
            return $v;
        }, $payloads));
        $first = $this->service->getResults(5);
        $this->assertContains($first['winnerOptionId'], [2, 3]);
        $this->assertCount(2, $first['rounds']);
        $this->assertSame(6, max(array_column($first['rounds'][1]['counts'], 'count')));
        $this->assertSame($first, $this->service->getResults(5));
        // the lot is seeded by this poll's id
        $direct = (new TallyService())->tally(Constants::MODE_RANKED_CHOICE, $this->options->findByPoll(5),
            $this->votes->findByPoll(5), 3, 0, 0, 5);
        $this->assertSame($direct['rounds'][0]['eliminatedOptionId'], $first['rounds'][0]['eliminatedOptionId']);
    }

    // -- messages in the language of the person asking -----------------------------

    public function testMessagesInEnglish(): void {
        $this->service = $this->service(FakeL10n::english());
        try {
            $this->create(['title' => ' ']);
            $this->fail('expected InvalidArgumentException');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame('The title must not be empty', $e->getMessage());
        }
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->expectVoteRejected('alice', ['selected' => [1, 2, 3]], 'Too many options picked (at most 2)');
    }

    public function testMessagesInGerman(): void {
        try {
            $this->create(['title' => ' ']);
            $this->fail('expected InvalidArgumentException');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame('Titel darf nicht leer sein', $e->getMessage());
        }
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->expectVoteRejected('alice', ['selected' => [1, 2, 3]], 'Zu viele Optionen gewählt (höchstens 2)');
    }

    // -- close and delete: creator only --------------------------------------------

    /** @param int $n ballots for option 1 */
    private function ballots(int $n): void {
        $this->votes->method('findByPoll')->willReturn(array_map(function (): Vote {
            $v = new Vote();
            $v->setPayload('{"optionId":1}');
            return $v;
        }, $n > 0 ? range(1, $n) : []));
    }

    public function testClosingByHandKeepsTheTimeAndTheNumberOfEligibleVoters(): void {
        $p = $this->poll();
        $p->setSourceId('g6');
        $p->setQuorumPercent(50);
        $deadline = time() + 10 * 86400;
        $p->setClosesAt($deadline);
        $this->ballots(3);
        $before = time();
        [$closed, $closedNow] = $this->service->closePoll(5, 'olga');
        $this->assertTrue($closedNow);
        $this->assertGreaterThanOrEqual($before, $closed->getClosedAt());
        $this->assertLessThanOrEqual(time(), $closed->getClosedAt());
        $this->assertSame($deadline, $closed->getClosesAt());
        $this->assertSame($closed->getClosedAt(), $closed->jsonSerialize()['closedAt']);
        $this->assertSame(6, $closed->getEligibleAtClose());

        // somebody joins, others leave: the closed poll keeps "3 of 6, reached"
        foreach (['g7', 'g2', 'gone'] as $today) {
            $p->setSourceId($today);
            $r = $this->service->getResults(5);
            $this->assertSame(['eligible' => 6, 'voted' => 3, 'percent' => 50.0, 'invalid' => 0], $r['turnout']);
            $this->assertTrue($r['quorum']['reached']);
        }

        // closing again changes nothing, and says so
        $this->assertFalse($this->service->closePoll(5, 'olga')[1]);
        $this->assertCount(1, $this->closed);
        $this->assertSame(6, $p->getEligibleAtClose());
    }

    public function testAPassedDeadlineIsTheTimeOfClosing(): void {
        $p = $this->poll();
        $p->setClosesAt(time() - 7200);
        $this->assertTrue($this->service->close($p));
        $this->assertSame([[5, $p->getClosesAt(), 2]], $this->closed);
        $this->assertFalse($this->service->close($p));
    }

    public function testClosedFromTheDeadlineOnBeforeTheJobRan(): void {
        $p = $this->poll();
        $p->setClosesAt(time() + 60);
        $this->assertFalse($p->isClosed());
        $this->assertNull($p->closingTime());
        $this->assertSame('open', $p->jsonSerialize()['status']);
        foreach ([null, 0] as $none) {
            $p->setClosesAt($none);
            $this->assertFalse($p->isClosed());
        }
        foreach ([time(), time() - 7200] as $deadline) {
            $p->setClosesAt($deadline);
            $this->assertTrue($p->isClosed());
            $this->assertSame($deadline, $p->closingTime());
            $this->assertSame('closed', $p->jsonSerialize()['status']);
            $this->assertSame($deadline, $p->jsonSerialize()['closedAt']);
        }
        // closed by hand before its deadline: that time, not the deadline
        $p->setClosesAt(time() - 60);
        $p->setStatus(Constants::STATUS_CLOSED);
        $p->setClosedAt(time() - 3600);
        $this->assertSame($p->getClosedAt(), $p->closingTime());
    }

    public function testNoVoteAfterTheDeadlineBeforeTheJobRan(): void {
        $p = $this->poll();
        $p->setClosesAt(time() + 60);
        $this->service->castVote(5, 'alice', ['optionId' => 1]);
        $this->assertCount(1, $this->insertedVotes);
        $p->setClosesAt(time());
        try {
            $this->service->castVote(5, 'bob', ['optionId' => 1]);
            $this->fail('a vote after the deadline');
        } catch (\RuntimeException $e) {
            $this->assertSame('Abstimmung ist bereits geschlossen', $e->getMessage());
        }
        $this->assertCount(1, $this->insertedVotes);
    }

    public function testTheFirstResultAfterTheDeadlineKeepsTheNumberOfVoters(): void {
        $p = $this->poll();
        $p->setSourceId('g6');
        $p->setQuorumPercent(50);
        $p->setClosesAt(time() + 60);
        $this->ballots(3);
        $this->assertTrue($this->service->getResults(5)['quorum']['reached']);
        $this->assertNull($p->getEligibleAtClose(), 'an open poll keeps no number');

        $p->setClosesAt(time() - 60);
        $this->service->getResults(5);
        // somebody joins before the job runs: 3 of 7 would miss the minimum turnout
        $p->setSourceId('g7');
        foreach ([false, true] as $jobRan) {
            if ($jobRan) {
                $this->assertTrue($this->service->close($p));
                $this->assertSame([[5, $p->getClosesAt(), 6]], $this->closed);
            }
            $r = $this->service->getResults(5);
            $this->assertSame(6, $r['turnout']['eligible']);
            $this->assertTrue($r['quorum']['reached']);
        }
    }

    public function testAMissedMinimumTurnoutIsFinalFromTheDeadlineOn(): void {
        $p = $this->poll();
        $p->setSourceId('g6');
        $p->setQuorumPercent(50);
        $p->setClosesAt(time() + 60);
        $this->ballots(1);
        $this->votes->method('countByPoll')->willReturn(1);
        $this->assertSame(TallyService::OUTCOME_TURNOUT_PENDING, $this->service->getResults(5)['outcome']);
        $this->assertFalse($this->service->hasRecordedResult($p));
        $p->setClosesAt(time() - 1);
        $this->assertSame(TallyService::OUTCOME_NOT_VALID, $this->service->getResults(5)['outcome']);
        $this->assertTrue($this->service->hasRecordedResult($p));
    }

    public function testClosedBeforeTheNumberWasStoredCountsAgainstToday(): void {
        $p = $this->poll(Constants::MODE_SIMPLE_MAJORITY, Constants::STATUS_CLOSED);
        $this->ballots(3);
        $p->setSourceId('g6');
        $this->assertSame(6, $this->service->getResults(5)['turnout']['eligible']);
        $p->setSourceId('g7');
        $this->assertSame(7, $this->service->getResults(5)['turnout']['eligible']);
        $this->assertNull($p->jsonSerialize()['closedAt']);
    }

    public function testWhoeverVotedStaysEligibleAfterLeavingTheGroup(): void {
        $p = $this->poll();
        $p->setSourceId('g3');
        $this->ballots(4);
        $expected = ['eligible' => 4, 'voted' => 4, 'percent' => 100.0, 'invalid' => 0];
        $this->assertSame($expected, $this->service->getResults(5)['turnout']);
        $this->service->closePoll(5, 'olga');
        $this->assertSame($expected, $this->service->getResults(5)['turnout']);
    }

    public function testANumberThatCannotBeFoundOutIsNotKept(): void {
        // a deleted group: nobody
        $p = $this->poll();
        $p->setSourceId('gone');
        $this->service->close($p);
        $this->assertNull($p->getEligibleAtClose());
        $this->assertNotNull($p->getClosedAt());

        // a group and a Circle that cannot be read: 2 would be too few
        $p->setStatus(Constants::STATUS_OPEN);
        $this->voterRows[5] = array_map(function (array $e): Voter {
            $v = new Voter();
            $v->setPollId(5);
            $v->setType($e[0]);
            $v->setRefId($e[1]);
            return $v;
        }, [['group', 'team'], ['circle', 'c1']]);
        $this->service->close($p);
        $this->assertNull($p->getEligibleAtClose());
        $this->assertCount(2, $this->closed);
    }

    public function testMembersOfATeamAreEligible(): void {
        // crew (bob, carol, dave) + group team (alice, bob): bob counts once
        $poll = $this->listPoll([['circle', 'crew'], ['group', 'team']]);
        $uids = $this->voterService->getEligibleVoterUids($poll);
        sort($uids);
        $this->assertSame(['alice', 'bob', 'carol', 'dave'], $uids);
        $this->assertTrue($this->voterService->isEligible($poll, 'dave'));
        $this->assertFalse($this->voterService->isEligible($poll, 'erin'));
        $this->service->close($poll);
        $this->assertSame(4, $poll->getEligibleAtClose());
    }

    // -- only accounts that can vote count ---------------------------------------------

    public function testAccountsWithoutAccessOrDisabledAreNoVoters(): void {
        // crew (bob, carol, dave) + group team (alice, bob) + erin
        $entries = [['circle', 'crew'], ['group', 'team'], ['user', 'erin']];
        $poll = $this->listPoll($entries);
        $list = array_map(fn (array $e) => ['type' => $e[0], 'id' => $e[1]], $entries);
        $this->assertSame(['count' => 5, 'excluded' => 0], $this->voterService->countVoters($list));

        $this->allowed = ['bob', 'alice', 'dave', 'zoe'];
        $this->disabled = ['alice'];
        $uids = $this->voterService->getEligibleVoterUids($poll);
        sort($uids);
        $this->assertSame(['bob', 'dave'], $uids);
        $this->assertSame(['count' => 2, 'excluded' => 3], $this->voterService->countVoters($list));
        foreach (['alice' => false, 'bob' => true, 'carol' => false, 'dave' => true, 'erin' => false, 'zoe' => false] as $uid => $eligible) {
            $this->assertSame($eligible, $this->voterService->isEligible($poll, $uid), $uid);
        }
        $this->expectNoPollFor(fn () => $this->service->castVote(5, 'erin', ['optionId' => 1]));
        $this->assertSame([], $this->insertedVotes);

        // live: let in and enabled again, they count again
        $this->allowed = null;
        $this->disabled = [];
        $this->assertSame(5, $this->voterService->getEligibleVoterCount($poll));
    }

    public function testAPollOnlyOnePersonCouldVoteInIsRefused(): void {
        $this->allowed = ['bob', 'olga'];
        try {
            $this->create();
            $this->fail('created');
        } catch (\InvalidArgumentException $e) {
            $this->assertStringContainsString('(jetzt: 1)', $e->getMessage());
        }
        $this->allowed = null;
        $this->disabled = ['carol'];
        try {
            $this->create();
            $this->fail('created');
        } catch (\InvalidArgumentException $e) {
            $this->assertStringContainsString('(jetzt: 2)', $e->getMessage());
        }
        $this->assertSame([], $this->insertedPolls);
    }

    public function testWhoeverVotedStaysCountedAfterLosingAccess(): void {
        $p = $this->poll();
        $p->setSourceId('g3');
        $this->ballots(2);
        $this->allowed = [];
        // known accounts, none of them can vote any more: 2 of 2, never 2 of 0
        $expected = ['eligible' => 2, 'voted' => 2, 'percent' => 100.0, 'invalid' => 0];
        $this->assertSame($expected, $this->service->getResults(5)['turnout']);
        $this->service->closePoll(5, 'olga');
        $this->allowed = null;
        $this->assertSame($expected, $this->service->getResults(5)['turnout']);
    }

    public function testOnlyTheCreatorClosesThePoll(): void {
        $poll = $this->poll();
        try {
            $this->service->closePoll(5, 'alice');
            $this->fail('expected RuntimeException');
        } catch (\RuntimeException) {
            $this->assertSame(Constants::STATUS_OPEN, $poll->getStatus());
            $this->assertSame([], $this->closed);
        }
        $this->assertSame(Constants::STATUS_CLOSED, $this->service->closePoll(5, 'olga')[0]->getStatus());
    }

    public function testOnlyTheCreatorDeletesThePoll(): void {
        $this->poll();
        $this->polls->expects($this->once())->method('delete');
        $this->votes->expects($this->once())->method('deleteByPoll')->with(5);
        $this->options->expects($this->once())->method('deleteByPoll')->with(5);
        $this->voters->expects($this->once())->method('deleteByPoll')->with(5);
        $this->db->expects($this->once())->method('commit');
        try {
            $this->service->deletePoll(5, 'alice');
            $this->fail('expected RuntimeException');
        } catch (\RuntimeException) {
        }
        $this->service->deletePoll(5, 'olga');
    }

    public function testDeleteRollsBackWhenAStepFails(): void {
        $this->poll();
        $this->options->method('deleteByPoll')->willThrowException(new \RuntimeException('db down'));
        $this->polls->expects($this->never())->method('delete');
        $this->db->expects($this->once())->method('rollBack');
        $this->db->expects($this->never())->method('commit');
        $this->expectExceptionMessage('db down');
        $this->service->deletePoll(5, 'olga');
    }

    public function testAPollWithoutACreatorBelongsToNobody(): void {
        $p = $this->poll();
        $p->setOwnerUid('');
        $this->assertFalse($p->isOwnedBy(''));
        $this->expectNoPollFor(fn () => $this->service->findFor(5, ''));
        $this->expectNoPollFor(fn () => $this->service->closePoll(5, 'olga'));
        $this->assertSame($p, $this->service->findFor(5, 'alice'), 'its voters still reach it');
    }

    public function testClosingTakesTheNumberCountedBefore(): void {
        $p = $this->poll();
        $this->service->close($p, 7);
        $this->assertSame(7, $this->closed[0][2]);
    }
}
