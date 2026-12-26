<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Service\NotificationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\ResultDistributionService;
use OCA\Himitsu\Service\ResultMailService;
use OCA\Himitsu\Service\VoterService;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../stubs/Doctrine.php';

/** Who hears what when a poll of 4711 (the creator, eligible too), alice and bob is deleted. */
class ResultDistributionServiceTest extends TestCase {
    /** @return array<string, array{string, int, bool, bool, string[]}> status, votes, closed only to be deleted; result sent, told afterwards */
    public static function polls(): array {
        return [
            'open with votes' => [Constants::STATUS_OPEN, 2, false, false, ['alice', 'bob']],
            // the same as with votes, or the notification would tell that somebody has voted
            'open without votes' => [Constants::STATUS_OPEN, 0, false, false, ['alice', 'bob']],
            'closed with votes' => [Constants::STATUS_CLOSED, 2, false, true, []],
            'closed without votes' => [Constants::STATUS_CLOSED, 0, false, false, []],
            'closed for deleting, with votes' => [Constants::STATUS_CLOSED, 2, true, true, []],
            'closed for deleting, without votes' => [Constants::STATUS_CLOSED, 0, true, false, ['alice', 'bob']],
        ];
    }

    /** @param string[] $told */
    #[DataProvider('polls')]
    public function testResultOrNoticeNeverBoth(string $status, int $votes, bool $wasOpen, bool $sent, array $told): void {
        $poll = new Poll();
        $poll->setId(5);
        $poll->setStatus($status);
        $polls = $this->createMock(PollService::class);
        $polls->method('hasRecordedResult')->willReturnCallback(fn (Poll $p) => $p->isClosed() && $votes > 0);
        $voters = $this->createMock(VoterService::class);
        $voters->method('getEligibleVoterUids')->willReturn(['4711', 'alice', 'bob']);
        $polls->method('getResults')->willReturn([]);
        $mail = $this->createMock(ResultMailService::class);
        $mail->expects($this->exactly($sent ? 1 : 0))->method('broadcast');
        $notifications = $this->createMock(NotificationService::class);
        $notifications->expects($this->once())->method('clearForPoll')->with(5);
        $notifications->expects($this->exactly($sent ? 1 : 0))->method('notifyResultsDistributed');
        $notifications->expects($this->never())->method('notifyDeletedBeforeEnd');
        $service = new ResultDistributionService($polls, $voters, $mail, $notifications);
        $this->assertSame($told, $service->beforeDeleting($poll, '4711', $wasOpen));
    }

    public function testTheSummaryKnowsWhoseMailWasSent(): void {
        $poll = new Poll();
        $poll->setId(5);
        $poll->setStatus(Constants::STATUS_CLOSED);
        $polls = $this->createMock(PollService::class);
        $polls->method('hasRecordedResult')->willReturn(true);
        $voters = $this->createMock(VoterService::class);
        $voters->method('getEligibleVoterUids')->willReturn(['4711', 'alice', 'bob']);
        $polls->method('getResults')->willReturn([]);
        $mail = $this->createMock(ResultMailService::class);
        // a user id of digits becomes a number as an array key
        $mail->method('broadcast')->willReturn(['4711', 'bob']);
        $mail->method('summaryFor')->willReturnCallback(fn (string $uid, Poll $p, array $results, bool $mailed) => $mailed ? 'mailed' : 'not mailed');
        $said = [];
        $notifications = $this->createMock(NotificationService::class);
        $notifications->expects($this->once())->method('notifyResultsDistributed')->willReturnCallback(function (Poll $p, array $uids, callable $summaryFor) use (&$said): void {
            $said = array_map($summaryFor, $uids);
        });
        (new ResultDistributionService($polls, $voters, $mail, $notifications))->beforeDeleting($poll);
        $this->assertSame(['mailed', 'not mailed', 'mailed'], $said);
    }

    public function testTellsAfterDeleting(): void {
        $poll = new Poll();
        $notifications = $this->createMock(NotificationService::class);
        $notifications->expects($this->once())->method('notifyDeletedBeforeEnd')->with($poll, ['alice']);
        (new ResultDistributionService($this->createMock(PollService::class), $this->createMock(VoterService::class), $this->createMock(ResultMailService::class), $notifications))->afterDeleting($poll, ['alice']);
    }
}
