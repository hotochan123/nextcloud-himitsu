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
use OCA\Himitsu\Service\ResultMailService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\AppFramework\Http;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../stubs/Doctrine.php';

/**
 * Who may see a poll and its results: creator olga, eligible voters alice and bob,
 * outsider mallory.
 */
class PollApiControllerTest extends TestCase {
    private PollService&MockObject $pollService;
    private AccessService&MockObject $access;
    private Poll $poll;
    private string $uid = 'alice';
    private bool $appAllowed = true;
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
        $this->pollService->method('find')->with(5)->willReturn($this->poll);
        $this->pollService->method('isEligible')->willReturnCallback(fn (Poll $p, string $uid) => in_array($uid, ['alice', 'bob'], true));
        $this->pollService->method('hasCurrentUserVoted')->willReturnCallback(fn (int $id, string $uid) => in_array($uid, $this->voted, true));
        $this->pollService->method('getResults')->willReturn(['type' => 'single_choice']);

        $this->access = $this->createMock(AccessService::class);
        $this->access->method('isUserAllowed')->willReturnCallback(fn () => $this->appAllowed);
    }

    private function controller(): PollApiController {
        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn($this->uid);
        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn($user);
        return new PollApiController(
            $this->createMock(IRequest::class),
            $this->pollService,
            $this->createMock(PollMapper::class),
            $this->createMock(PollOptionMapper::class),
            $session,
            $this->createMock(IGroupManager::class),
            $this->access,
            $this->createMock(NotificationService::class),
            $this->createMock(ExportService::class),
            $this->createMock(ResultMailService::class),
            FakeL10n::english(),
        );
    }

    private function resultsStatus(string $uid): int {
        $this->uid = $uid;
        return $this->controller()->results(5)->getStatus();
    }

    public function testOutsiderGetsNoResults(): void {
        $this->poll->setStatus(Constants::STATUS_CLOSED);
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus('mallory'));
    }

    public function testEligibleVoterSeesOpenResultsOnlyAfterOwnVote(): void {
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus('alice'));
        $this->voted[] = 'alice';
        $this->assertSame(Http::STATUS_OK, $this->resultsStatus('alice'));
        // bob has not voted yet
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus('bob'));
    }

    public function testHiddenResultsStayHiddenUntilClosedEvenForTheCreator(): void {
        $this->poll->setHideResults(1);
        $this->voted = ['alice', 'olga'];
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus('alice'));
        $this->assertSame(Http::STATUS_FORBIDDEN, $this->resultsStatus('olga'));
        $this->poll->setStatus(Constants::STATUS_CLOSED);
        $this->assertSame(Http::STATUS_OK, $this->resultsStatus('alice'));
        $this->assertSame(Http::STATUS_OK, $this->resultsStatus('olga'));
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
}
