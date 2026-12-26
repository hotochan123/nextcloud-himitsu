<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Controller;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Controller\PollApiController;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\PollOptionMapper;
use OCA\Himitsu\Service\AccessService;
use OCA\Himitsu\Service\ExportService;
use OCA\Himitsu\Service\NotificationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\ResultDistributionService;
use OCA\Himitsu\Service\VoterService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Http;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../stubs/Doctrine.php';

/**
 * Who may see a poll and its results: creator olga, eligible voters alice and bob,
 * outsider mallory.
 */
class PollApiControllerTest extends TestCase {
    private PollService&MockObject $pollService;
    private VoterService&MockObject $voterService;
    private AccessService&MockObject $access;
    private Poll $poll;
    private string $uid = 'alice';
    private bool $appAllowed = true;
    private ResultDistributionService&MockObject $distribution;
    private NotificationService&MockObject $notifications;
    private PollMapper&MockObject $pollMapper;
    /** @var string[] users who already voted in poll 5 */
    private array $voted = [];

    protected function setUp(): void {
        $this->poll = new Poll();
        $this->poll->setId(5);
        $this->poll->setOwnerUid('olga');
        $this->poll->setStatus(Constants::STATUS_OPEN);
        $this->poll->setMode(Constants::MODE_SIMPLE_MAJORITY);
        $this->poll->setSourceType(Constants::SOURCE_GROUP);
        $this->poll->setSourceId('team');

        $this->pollService = $this->createMock(PollService::class);
        $this->voterService = $this->createMock(VoterService::class);
        $eligible = fn (string $uid) => in_array($uid, ['alice', 'bob'], true);
        $this->voterService->method('isEligible')->willReturnCallback(fn (Poll $p, string $uid) => $eligible($uid));
        $this->pollService->method('findFor')->willReturnCallback(fn (int $id, string $uid) => $id === 5 && ($uid === 'olga' || $eligible($uid))
            ? $this->poll
            : throw new DoesNotExistException('Poll not found'));
        $this->pollService->method('hasCurrentUserVoted')->willReturnCallback(fn (int $id, string $uid) => in_array($uid, $this->voted, true));
        $this->pollService->method('getResults')->willReturn(['type' => 'single_choice']);

        $this->distribution = $this->createMock(ResultDistributionService::class);
        $this->notifications = $this->createMock(NotificationService::class);
        $this->pollMapper = $this->createMock(PollMapper::class);
        $this->access = $this->createMock(AccessService::class);
        $this->access->method('isUserAllowed')->willReturnCallback(fn () => $this->appAllowed);
    }

    private function controller(): PollApiController {
        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn($this->uid);
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn($user);
        $groups = $this->createMock(IGroupManager::class);
        $groups->method('getUserGroups')->willReturn([]);
        return new PollApiController(
            $this->createMock(IRequest::class),
            $this->pollService,
            $this->voterService,
            $this->pollMapper,
            $this->createMock(PollOptionMapper::class),
            $session,
            $groups,
            $this->access,
            $this->notifications,
            $this->createMock(ExportService::class),
            $this->distribution,
            FakeL10n::english(),
            $this->createMock(\OCA\Himitsu\Service\ReaderDate::class),
        );
    }

    private function resultsStatus(string $uid): int {
        $this->uid = $uid;
        return $this->controller()->results(5)->getStatus();
    }

    public function testOutsiderGetsNoResults(): void {
        $this->poll->setStatus(Constants::STATUS_CLOSED);
        $this->assertSame(Http::STATUS_NOT_FOUND, $this->resultsStatus('mallory'));
    }

    public function testResultsExportAndDeleteOfAForeignPollAnswerLikeAMissingOne(): void {
        $this->uid = 'mallory';
        $this->pollService->expects($this->never())->method('deletePoll');
        foreach ([Constants::STATUS_OPEN, Constants::STATUS_CLOSED] as $status) {
            $this->poll->setStatus($status);
            foreach (['show', 'results', 'exportResults', 'votesToLose', 'destroy'] as $endpoint) {
                $foreign = $this->controller()->$endpoint(5);
                $missing = $this->controller()->$endpoint(6);
                $this->assertSame(Http::STATUS_NOT_FOUND, $foreign->getStatus(), "$endpoint, $status");
                $this->assertSame([$missing->getStatus(), $missing->getData()], [$foreign->getStatus(), $foreign->getData()], "$endpoint, $status");
            }
        }
        // a voter knows the poll and still reads why not
        $this->uid = 'alice';
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->destroy(5)->getStatus());
    }

    public function testOnlyTheCreatorLearnsHowManyVotesDeletingLoses(): void {
        $this->pollService->method('countVotes')->willReturn(2);
        $this->uid = 'olga';
        $this->assertSame(['votes' => 2], $this->controller()->votesToLose(5)->getData());
        $shown = json_encode($this->controller()->show(5)->getData());
        $this->assertStringNotContainsString('"votes"', $shown);
        $this->uid = 'alice';
        $r = $this->controller()->votesToLose(5);
        $this->assertSame([Http::STATUS_FORBIDDEN, ['error' => 'Not allowed']], [$r->getStatus(), $r->getData()]);
    }

    public function testVotersHearOfTheEndOnlyFromTheRequestThatClosedThePoll(): void {
        $this->uid = 'olga';
        $this->pollService->method('closePoll')->willReturnOnConsecutiveCalls([$this->poll, true], [$this->poll, false]);
        $this->notifications->expects($this->once())->method('clearForPoll')->with(5);
        $this->notifications->expects($this->once())->method('notifyResultsAvailable');
        foreach (['closes it', 'closed already'] as $what) {
            $this->assertSame(Http::STATUS_OK, $this->controller()->close(5)->getStatus(), $what);
        }
    }

    public function testTheListSaysWhetherTheAccountMayVote(): void {
        $this->pollMapper->method('findAllVisibleTo')->willReturn([$this->poll]);
        $listed = [];
        $this->voterService->method('listedPollIds')->willReturnCallback(function () use (&$listed): array {
            return $listed;
        });
        $may = function (string $uid): bool {
            $this->uid = $uid;
            return $this->controller()->index()->getData()[0]['isEligible'];
        };
        // a poll of before the voter list: olga created it for a group she is not in
        $this->assertSame([true, false], [$may('alice'), $may('olga')]);
        $this->poll->setSourceType(Constants::SOURCE_MIXED);
        $this->assertFalse($may('olga'));
        $listed = [5];
        $this->assertTrue($may('olga'));
    }

    public function testVotersHearOfTheDeletionOnlyOnceItHappened(): void {
        $this->uid = 'olga';
        $did = [];
        $fails = true;
        $this->distribution->method('beforeDeleting')->with($this->poll, 'olga')->willReturn(['alice', 'bob']);
        $this->distribution->method('afterDeleting')->willReturnCallback(function (Poll $p, array $to) use (&$did): void {
            $did[] = 'tell ' . implode(',', $to);
        });
        $this->pollService->method('deletePoll')->willReturnCallback(function () use (&$did, &$fails): void {
            if ($fails) {
                throw new \RuntimeException('no');
            }
            $did[] = 'delete';
        });
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->destroy(5)->getStatus());
        $this->assertSame([], $did);
        $fails = false;
        $this->assertSame(Http::STATUS_OK, $this->controller()->destroy(5)->getStatus());
        $this->assertSame(['delete', 'tell alice,bob'], $did);
    }

    /** @return array<string, array{int}> */
    public static function storedHideResults(): array {
        // the unused column: 0 = open polls of older versions, which showed interim results
        return ['0' => [0], '1' => [1]];
    }

    #[DataProvider('storedHideResults')]
    public function testNobodySeesResultsOfAnOpenPollNotEvenAfterTheOwnVote(int $stored): void {
        $this->poll->setHideResults($stored);
        $this->pollService->expects($this->never())->method('getResults');
        foreach ([[], ['alice', 'olga']] as $voted) {
            $this->voted = $voted;
            foreach (['alice', 'bob', 'olga'] as $uid) {
                $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus($uid), "results for $uid");
                $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->exportResults(5)->getStatus(), "CSV for $uid");
            }
        }
    }

    #[DataProvider('storedHideResults')]
    public function testResultsShowFromTheDeadlineOnBeforeTheJobRan(int $stored): void {
        $this->poll->setHideResults($stored);
        $this->voted = ['alice'];
        $this->poll->setClosesAt(time() + 60);
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus('alice'));
        $this->poll->setClosesAt(time() - 1);
        $this->assertSame(Http::STATUS_OK, $this->resultsStatus('alice'));
        $this->assertSame(Http::STATUS_OK, $this->resultsStatus('olga'));
        $this->assertSame(Http::STATUS_NOT_FOUND, $this->resultsStatus('mallory'));
    }

    public function testClosedPollShowsResultsToCreatorAndVotersWithoutOwnVote(): void {
        $this->poll->setStatus(Constants::STATUS_CLOSED);
        $this->assertSame(Http::STATUS_OK, $this->resultsStatus('olga'));
        $this->assertSame(Http::STATUS_OK, $this->resultsStatus('bob'));
    }

    public function testShowHidesThePollFromOutsidersAs404(): void {
        $this->uid = 'mallory';
        $this->assertSame(Http::STATUS_NOT_FOUND, $this->controller()->show(5)->getStatus());
        $this->uid = 'alice';
        $response = $this->controller()->show(5);
        $this->assertSame(Http::STATUS_OK, $response->getStatus());
        $this->assertTrue($response->getData()['isEligible']);
        $this->assertFalse($response->getData()['isOwner']);
    }

    public function testBlockedAppDeniesEverythingWith403(): void {
        $this->appAllowed = false;
        $this->poll->setStatus(Constants::STATUS_CLOSED);
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus('olga'));
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->show(5)->getStatus());
        $this->pollService->expects($this->never())->method('castVote');
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->vote(5, ['optionId' => 1])->getStatus());
    }

    /** The headers the controller set; getHeaders() adds those of a running Nextcloud. */
    private function ownHeaders(Http\Response $response): array {
        return (new \ReflectionProperty(Http\Response::class, 'headers'))->getValue($response);
    }

    /** The client replaces the whole app by "No access" for this one refusal, so every endpoint marks it. */
    public function testNoAccessIsMarkedOnEveryEndpoint(): void {
        $this->appAllowed = false;
        $this->uid = 'olga';
        $c = $this->controller();
        $answers = [
            'eligibleSources' => $c->eligibleSources(), 'index' => $c->index(), 'create' => $c->create('T', '', 'simple_majority', ['a', 'b']),
            'searchPeople' => $c->searchPeople('dav'), 'countVoters' => $c->countVoters([]), 'show' => $c->show(5),
            'vote' => $c->vote(5, ['optionId' => 1]), 'results' => $c->results(5), 'exportResults' => $c->exportResults(5),
            'close' => $c->close(5), 'votesToLose' => $c->votesToLose(5), 'destroy' => $c->destroy(5),
        ];
        $endpoints = array_filter(
            (new \ReflectionClass(PollApiController::class))->getMethods(\ReflectionMethod::IS_PUBLIC),
            fn (\ReflectionMethod $m) => $m->class === PollApiController::class && !$m->isConstructor()
        );
        $this->assertEqualsCanonicalizing(array_map(fn (\ReflectionMethod $m) => $m->name, $endpoints), array_keys($answers));
        foreach ($answers as $name => $answer) {
            $this->assertSame([Http::STATUS_FORBIDDEN, 'none'], [$answer->getStatus(), $this->ownHeaders($answer)['X-Himitsu-Access'] ?? null], $name);
        }
    }

    public function testOtherRefusalsAreNotMarkedAsNoAccess(): void {
        $this->uid = 'alice';
        $this->pollService->method('castVote')->willThrowException(new \RuntimeException('Already voted'));
        $this->pollService->method('closePoll')->willThrowException(new \RuntimeException('Not allowed'));
        $c = $this->controller();
        foreach ([$c->vote(5, ['optionId' => 1]), $c->results(5), $c->exportResults(5), $c->close(5), $c->votesToLose(5), $c->destroy(5)] as $i => $answer) {
            $this->assertSame(Http::STATUS_FORBIDDEN, $answer->getStatus(), "answer $i");
            $this->assertArrayNotHasKey('X-Himitsu-Access', $this->ownHeaders($answer), "answer $i");
        }
    }

    public function testBallotThatDoesNotFitIs400AlreadyVotedStays403(): void {
        $this->uid = 'alice';
        $this->pollService->method('castVote')->willReturnCallback(function (int $id, string $uid, array $payload): void {
            if (isset($payload['ranking'])) {
                throw new \InvalidArgumentException('This ballot does not fit this poll');
            }
            throw new \RuntimeException('A vote has already been cast');
        });
        $bad = $this->controller()->vote(5, ['ranking' => 'x']);
        $this->assertSame(Http::STATUS_BAD_REQUEST, $bad->getStatus());
        $this->assertSame(['error' => 'This ballot does not fit this poll'], $bad->getData());
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->vote(5, ['optionId' => 1])->getStatus());
    }

    public function testAnErrorBeforeTheVoteIsStoredHidesTheBallot(): void {
        $before = ini_set('zend.exception_ignore_args', '0');
        try {
            // created in the call, so that its trace runs through vote()
            $this->access = $this->createMock(AccessService::class);
            $this->access->method('isUserAllowed')->willReturnCallback(fn () => throw new \OCP\DB\Exception('gone'));
            $this->controller()->vote(5, ['optionId' => 1]);
            $this->fail('expected the database error');
        } catch (\OCP\DB\Exception $e) {
            $frames = array_values(array_filter($e->getTrace(), fn ($f) => $f['function'] === 'vote'));
            $this->assertSame(5, $frames[0]['args'][0]);
            $this->assertInstanceOf(\SensitiveParameterValue::class, $frames[0]['args'][1]);
        } finally {
            ini_set('zend.exception_ignore_args', (string)$before);
        }
    }

    public function testCreateTakesTheOldSingleSourceAsListAndRefusesWithTheReason(): void {
        $seen = [];
        $this->pollService->method('createPoll')->willReturnCallback(function (string $t, string $d, string $m, array $voters) use (&$seen): Poll {
            $seen[] = $voters;
            throw new \InvalidArgumentException('A poll needs at least 3 eligible voters so that the vote stays secret (now: 2)');
        });
        $this->uid = 'olga';
        $response = $this->controller()->create('T', '', Constants::MODE_SIMPLE_MAJORITY, ['a', 'b'], [], 'group', 'team');
        $this->assertSame(Http::STATUS_BAD_REQUEST, $response->getStatus());
        $this->assertStringContainsString('at least 3', $response->getData()['error']);
        $this->controller()->create('T', '', Constants::MODE_SIMPLE_MAJORITY, ['a', 'b'], [['type' => 'user', 'id' => 'dave']], 'group', 'team');
        $this->assertSame([[['type' => 'group', 'id' => 'team']], [['type' => 'user', 'id' => 'dave']]], $seen);
    }

    public function testCountVotersAnswersTheCountOr400(): void {
        $this->voterService->method('normalizeVoters')->willReturnCallback(function (array $raw): array {
            if (($raw[0]['id'] ?? '') === 'foreign') {
                throw new \InvalidArgumentException('Unknown group or team');
            }
            return $raw;
        });
        $this->voterService->method('countVoters')->willReturn(['count' => 4, 'excluded' => 2]);
        $ok = $this->controller()->countVoters([['type' => 'group', 'id' => 'team']]);
        $this->assertSame(['count' => 4, 'excluded' => 2], $ok->getData());
        $bad = $this->controller()->countVoters([['type' => 'group', 'id' => 'foreign']]);
        $this->assertSame(Http::STATUS_BAD_REQUEST, $bad->getStatus());
        $this->assertArrayNotHasKey('count', $bad->getData());
        $this->appAllowed = false;
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->countVoters([])->getStatus());
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->searchPeople('dav')->getStatus());
    }

    public function testShowNamesWhoThePollIsFor(): void {
        $this->voterService->method('getVoterEntries')->willReturn([['type' => 'group', 'id' => 'team', 'label' => 'Team'], ['type' => 'user', 'id' => 'dave', 'label' => 'Dave']]);
        $data = $this->controller()->show(5)->getData();
        $this->assertSame(['team', 'dave'], array_column($data['voters'], 'id'));
    }

    public function testSourcesStartWithTheOwnAccount(): void {
        $this->voterService->method('getEligibleSourcesForCurrentUser')->willReturn([['type' => 'group', 'id' => 'team', 'label' => 'Team']]);
        $this->voterService->method('ownVoterEntry')->willReturn(['type' => 'user', 'id' => 'alice', 'label' => 'Alice A.']);
        $this->assertSame(
            [['type' => 'user', 'id' => 'alice', 'label' => 'Alice A.', 'self' => true], ['type' => 'group', 'id' => 'team', 'label' => 'Team']],
            $this->controller()->eligibleSources()->getData()
        );
    }
}
