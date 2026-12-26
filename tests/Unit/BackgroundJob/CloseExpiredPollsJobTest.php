<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\BackgroundJob;

use OCA\Himitsu\BackgroundJob\CloseExpiredPollsJob;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Service\NotificationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\VoterService;
use OCP\AppFramework\Utility\ITimeFactory;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

require_once __DIR__ . '/../../stubs/Doctrine.php';

class CloseExpiredPollsJobTest extends TestCase {
    private function runJob(VoteMapper $votes, PollMapper $polls, LoggerInterface $logger, ?PollService $service = null, ?NotificationService $notifications = null, ?VoterService $voters = null): void {
        $time = $this->createMock(ITimeFactory::class);
        $time->method('getTime')->willReturn(1_800_000_000);
        $job = new CloseExpiredPollsJob($time, $polls, $service ?? $this->createMock(PollService::class), $voters ?? $this->createMock(VoterService::class),
            $notifications ?? $this->createMock(NotificationService::class), $votes, $logger);
        $m = new \ReflectionMethod($job, 'run');
        $m->invoke($job, null);
    }

    public function testShufflesEveryPollWithUnshuffledVotes(): void {
        $votes = $this->createMock(VoteMapper::class);
        $votes->method('findPollsToShuffle')->willReturn([3, 8]);
        $done = [];
        $votes->method('reshufflePoll')->willReturnCallback(function (int $id) use (&$done) {
            $done[] = $id;
            return 1;
        });
        $polls = $this->createMock(PollMapper::class);
        $polls->expects($this->once())->method('findExpiredOpen')->willReturn([]);
        $this->runJob($votes, $polls, $this->createMock(LoggerInterface::class));
        $this->assertSame([3, 8], $done);
    }

    public function testClosesExpiredPollsAndTellsOnlyAboutThoseItClosed(): void {
        $expired = array_map(function (int $id): Poll {
            $p = new Poll();
            $p->setId($id);
            return $p;
        }, [4, 6]);
        $polls = $this->createMock(PollMapper::class);
        $polls->method('findClosingSoon')->willReturn([]);
        $polls->method('findExpiredOpen')->willReturn($expired);
        $service = $this->createMock(PollService::class);
        // poll 4 was closed by hand between the query and now
        $service->expects($this->exactly(2))->method('close')->willReturnCallback(fn (Poll $p) => $p->getId() === 6);
        $voters = $this->createMock(VoterService::class);
        $voters->method('getResultReaderUids')->willReturn(['alice', 'olga']);
        $notifications = $this->createMock(NotificationService::class);
        $notifications->expects($this->once())->method('clearForPoll')->with(6);
        $notifications->expects($this->once())->method('notifyResultsAvailable')->with($expired[1], ['alice', 'olga']);
        $this->runJob($this->createMock(VoteMapper::class), $polls, $this->createMock(LoggerInterface::class), $service, $notifications, $voters);
    }

    public function testRemindsTheEligibleVotersOnceWithin24HoursOfTheDeadline(): void {
        $poll = new Poll();
        $poll->setId(5);
        $poll->setReminderSent(0);
        $polls = $this->createMock(PollMapper::class);
        $polls->expects($this->once())->method('findClosingSoon')->with(1_800_000_000, 1_800_000_000 + 24 * 3600)->willReturn([$poll]);
        $polls->method('findExpiredOpen')->willReturn([]);
        $polls->expects($this->once())->method('update')
            ->with($this->callback(fn (Poll $p) => $p->getId() === 5 && $p->getReminderSent() === 1));
        $service = $this->createMock(PollService::class);
        $voters = $this->createMock(VoterService::class);
        $voters->method('getEligibleVoterUids')->with($poll)->willReturn(['alice', 'bob']);
        $service->expects($this->never())->method('close');
        $notifications = $this->createMock(NotificationService::class);
        $notifications->expects($this->once())->method('notifyClosingSoon')->with($poll, ['alice', 'bob']);
        $notifications->expects($this->never())->method('notifyResultsAvailable');
        $this->runJob($this->createMock(VoteMapper::class), $polls, $this->createMock(LoggerInterface::class), $service, $notifications, $voters);
    }

    public function testAFailingShuffleIsLoggedWithoutDataAndTheRestGoesOn(): void {
        $votes = $this->createMock(VoteMapper::class);
        $votes->method('findPollsToShuffle')->willReturn([3, 8]);
        $done = [];
        $votes->method('reshufflePoll')->willReturnCallback(function (int $id) use (&$done) {
            if ($id === 3) {
                throw new \RuntimeException('payload {"optionId":1} token abc');
            }
            $done[] = $id;
            return 1;
        });
        $polls = $this->createMock(PollMapper::class);
        $polls->method('findClosingSoon')->willReturn([]);
        $polls->expects($this->once())->method('findExpiredOpen')->willReturn([]);
        $logger = $this->createMock(LoggerInterface::class);
        $logger->expects($this->once())->method('warning')->with($this->logicalAnd(
            $this->stringContains('RuntimeException'),
            $this->logicalNot($this->stringContains('optionId')),
            $this->logicalNot($this->stringContains('abc')),
        ));
        $this->runJob($votes, $polls, $logger);
        $this->assertSame([8], $done);
    }
}
