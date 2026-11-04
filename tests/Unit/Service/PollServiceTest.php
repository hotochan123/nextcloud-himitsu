<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\PollOptionMapper;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Service\AnonymizationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\TallyService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\IL10N;
use OCP\IDBConnection;
use OCP\IGroup;
use OCP\IGroupManager;
use OCP\IUser;
use OCP\IUserSession;
use OCP\Security\ICrypto;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../stubs/Doctrine.php';

class PollServiceTest extends TestCase {
    private PollMapper&MockObject $polls;
    private PollOptionMapper&MockObject $options;
    private VoteMapper&MockObject $votes;
    private IDBConnection&MockObject $db;
    private IGroupManager&MockObject $groups;
    private PollService $service;

    /** @var Poll[] polls handed to PollMapper::insert */
    private array $insertedPolls = [];
    /** @var PollOption[] options handed to PollOptionMapper::insert */
    private array $insertedOptions = [];
    /** @var Vote[] votes handed to VoteMapper::insert */
    private array $insertedVotes = [];
    /** @var string[] tokens that already voted */
    private array $votedTokens = [];

    protected function setUp(): void {
        $this->polls = $this->createMock(PollMapper::class);
        $this->options = $this->createMock(PollOptionMapper::class);
        $this->votes = $this->createMock(VoteMapper::class);
        $this->db = $this->createMock(IDBConnection::class);
        $this->groups = $this->createMock(IGroupManager::class);

        $this->polls->method('insert')->willReturnCallback(function (Poll $p): Poll {
            $p->setId(100 + count($this->insertedPolls));
            $this->insertedPolls[] = $p;
            return $p;
        });
        $this->options->method('insert')->willReturnCallback(function (PollOption $o): PollOption {
            $this->insertedOptions[] = $o;
            return $o;
        });
        $this->votes->method('insert')->willReturnCallback(function (Vote $v): Vote {
            $this->insertedVotes[] = $v;
            return $v;
        });
        $this->votes->method('hasVoted')->willReturnCallback(
            fn (int $pollId, string $token) => in_array($token, $this->votedTokens, true)
        );

        // group "team" = alice, bob; group "empty" has nobody; other groups do not exist
        $this->groups->method('get')->willReturnCallback(function (string $gid): ?IGroup {
            $members = ['team' => ['alice', 'bob'], 'empty' => []][$gid] ?? null;
            if ($members === null) {
                return null;
            }
            $group = $this->createMock(IGroup::class);
            $group->method('getUsers')->willReturn(array_map(fn ($uid) => $this->user($uid), $members));
            return $group;
        });

        // German, as the messages below are asserted in German; testMessagesInEnglish covers the source texts
        $this->service = $this->service(FakeL10n::german());
    }

    private function service(IL10N $l): PollService {
        $crypto = $this->createMock(ICrypto::class);
        $crypto->method('calculateHMAC')->willReturnCallback(fn (string $m) => hash_hmac('sha256', $m, 'secret', true));

        return new PollService(
            $this->polls,
            $this->options,
            $this->votes,
            $this->db,
            new AnonymizationService($crypto),
            new TallyService(),
            $this->groups,
            $this->createMock(IUserSession::class),
            $l,
        );
    }

    private function user(string $uid): IUser {
        $u = $this->createMock(IUser::class);
        $u->method('getUID')->willReturn($uid);
        return $u;
    }

    private function poll(string $mode = Constants::MODE_SIMPLE_MAJORITY, string $status = Constants::STATUS_OPEN, int $maxSelections = 0): Poll {
        $p = new Poll();
        $p->setId(5);
        $p->setMode($mode);
        $p->setStatus($status);
        $p->setSourceType(Constants::SOURCE_GROUP);
        $p->setSourceId('team');
        $p->setOwnerUid('olga');
        $p->setMaxSelections($maxSelections);
        $this->polls->method('find')->with(5)->willReturn($p);
        return $p;
    }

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
        ];
        return $this->service->createPoll(
            $a['title'], $a['description'], $a['mode'], Constants::SOURCE_GROUP, 'team', 'olga',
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

    public function testConsentAllowsASingleOption(): void {
        $this->create(['mode' => Constants::MODE_CONSENT, 'options' => ['Proposal']]);
        $this->assertCount(1, $this->insertedOptions);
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

    // -- eligibility --------------------------------------------------------------------

    public function testGroupMemberIsEligibleOutsiderIsNot(): void {
        $poll = $this->poll();
        $this->assertTrue($this->service->isEligible($poll, 'alice'));
        $this->assertFalse($this->service->isEligible($poll, 'mallory'));
        // the creator is not a voter unless in the group
        $this->assertFalse($this->service->isEligible($poll, 'olga'));
        $this->assertSame(2, $this->service->getEligibleVoterCount($poll));
    }

    public function testUnknownGroupOrSourceMakesNobodyEligible(): void {
        $poll = $this->poll();
        $poll->setSourceId('gone');
        $this->assertFalse($this->service->isEligible($poll, 'alice'));
        $poll->setSourceType('nonsense');
        $poll->setSourceId('team');
        $this->assertFalse($this->service->isEligible($poll, 'alice'));
        $this->assertSame(0, $this->service->getEligibleVoterCount($poll));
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

    public function testClosedPollTakesNoVote(): void {
        $this->poll(status: Constants::STATUS_CLOSED);
        $this->expectVoteRejected('alice', ['optionId' => 1], 'geschlossen');
    }

    public function testOutsiderCannotVote(): void {
        $this->poll();
        $this->expectVoteRejected('mallory', ['optionId' => 1], 'Nicht wahlberechtigt');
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

    public function testMultipleChoiceSelectionIsDeduplicated(): void {
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->service->castVote(5, 'alice', ['selected' => [3, '3', 1, 1]]);
        $this->assertSame(['selected' => [3, 1]], json_decode($this->insertedVotes[0]->getPayload(), true));
    }

    public function testMultipleChoiceTooManyIsRejected(): void {
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->expectVoteRejected('alice', ['selected' => [1, 2, 3]], 'Zu viele');
    }

    public function testMultipleChoiceEmptyIsRejected(): void {
        $this->poll(Constants::MODE_MULTIPLE_CHOICE, maxSelections: 2);
        $this->expectVoteRejected('alice', ['selected' => 'all'], 'mindestens eine');
    }

    private function expectVoteRejected(string $uid, array $payload, string $message, int $votesBefore = 0): void {
        try {
            $this->service->castVote(5, $uid, $payload);
            $this->fail('expected RuntimeException');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString($message, $e->getMessage());
            $this->assertStringNotContainsString($uid, $e->getMessage());
            $this->assertCount($votesBefore, $this->insertedVotes);
        }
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

    public function testOnlyTheCreatorClosesThePoll(): void {
        $poll = $this->poll();
        $this->polls->method('update')->willReturnArgument(0);
        try {
            $this->service->closePoll(5, 'alice');
            $this->fail('expected RuntimeException');
        } catch (\RuntimeException) {
            $this->assertSame(Constants::STATUS_OPEN, $poll->getStatus());
        }
        $this->assertSame(Constants::STATUS_CLOSED, $this->service->closePoll(5, 'olga')->getStatus());
    }

    public function testOnlyTheCreatorDeletesThePoll(): void {
        $this->poll();
        $this->polls->expects($this->once())->method('delete');
        $this->votes->expects($this->once())->method('deleteByPoll')->with(5);
        $this->options->expects($this->once())->method('deleteByPoll')->with(5);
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
}
