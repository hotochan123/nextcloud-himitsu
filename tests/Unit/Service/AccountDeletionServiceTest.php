<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Db\VoterMapper;
use OCA\Himitsu\Listener\AccountDeletionListener;
use OCA\Himitsu\Service\AccessService;
use OCA\Himitsu\Service\AccountDeletionService;
use OCA\Himitsu\Service\AnonymizationService;
use OCA\Himitsu\Service\NotificationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\VoterService;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IUser;
use OCP\User\Events\BeforeUserDeletedEvent;
use OCP\User\Events\UserDeletedEvent;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

require_once __DIR__ . '/../../stubs/Doctrine.php';

/**
 * The account "gone" is deleted: it created the open polls 3 and 4 and voted in poll 8; poll 6 of somebody else is
 * past its deadline and not recorded as closed.
 */
class AccountDeletionServiceTest extends TestCase {
    /** @var list<string> what was done, in order */
    private array $done = [];
    /** eligible voters that count right now */
    private int $eligible = 5;
    /** the step that fails */
    private string $broken = '';
    private bool $voted = true;
    /** @var list<array{string, array<string, mixed>}> */
    private array $log = [];

    private function did(string $what): void {
        if ($this->broken !== '' && str_starts_with($what, $this->broken)) {
            throw new \RuntimeException('gone has the token abc');
        }
        $this->done[] = $what;
    }

    private function listener(): AccountDeletionListener {
        // poll 4 is past its deadline: that ended it, not the deletion
        $poll = function (int $id): Poll {
            $p = new Poll();
            $p->setId($id);
            $p->setClosesAt($id === 4 ? time() - 60 : null);
            return $p;
        };
        $polls = $this->createMock(PollMapper::class);
        $polls->method('findOpenByOwner')->willReturnCallback(fn (string $uid) => $uid === 'gone' ? [$poll(3), $poll(4)] : []);
        $polls->method('findExpiredOpen')->willReturn([$poll(6)]);
        $polls->method('keepEligible')->willReturnCallback(fn (int $id, int $n) => $this->did("keep $id=$n"));
        $polls->method('clearOwner')->willReturnCallback(fn (string $uid) => $this->did("owner $uid"));
        $polls->method('markEndedWithAccount')->willReturnCallback(fn (int $id) => $this->did("ended $id"));
        $voters = $this->createMock(VoterMapper::class);
        $voters->method('deleteAccount')->willReturnCallback(fn (string $uid) => $this->did("list $uid"));
        $votes = $this->createMock(VoteMapper::class);
        $votes->method('findPollIdsWithVotes')->willReturn([8, 9]);
        $votes->method('holdsAnyOf')->willReturnCallback(fn (array $tokens) => $this->voted && $tokens === [8 => '8gone', 9 => '9gone']);
        $service = $this->createMock(PollService::class);
        $counting = $this->createMock(VoterService::class);
        $counting->method('countForClosing')->willReturnCallback(fn () => $this->eligible);
        $service->method('close')->willReturnCallback(function (Poll $p, ?int $n = null): bool {
            $this->did("close {$p->getId()}=" . ($n ?? 'now'));
            return true;
        });
        $counting->method('getEligibleVoterUids')->willReturn(['alice']);
        $tokens = $this->createMock(AnonymizationService::class);
        $tokens->method('tokenFor')->willReturnCallback(fn (int $id, string $uid) => $id . $uid);
        $tokens->method('retire')->willReturnCallback(fn (string $uid) => $this->did("retire $uid"));
        $access = $this->createMock(AccessService::class);
        $access->method('removeUser')->willReturnCallback(fn (string $uid) => $this->did("access $uid"));
        $notifications = $this->createMock(NotificationService::class);
        $notifications->method('notifyResultsAvailable')->willReturnCallback(fn (Poll $p, array $to, bool $why = false) => $this->did("tell {$p->getId()} " . implode(',', $to) . ($why ? ' why' : '')));
        $logger = $this->createMock(LoggerInterface::class);
        $logger->method('error')->willReturnCallback(function (string $message, array $context): void {
            $this->log[] = [$message, $context];
        });
        return new AccountDeletionListener(new AccountDeletionService(
            $polls, $voters, $votes, $service, $counting, $tokens, $access, $notifications, $this->createMock(ITimeFactory::class), $logger
        ));
    }

    private function user(): IUser {
        $user = $this->createMock(IUser::class);
        $user->method('getUID')->willReturn('gone');
        return $user;
    }

    private const AFTER = ['retire gone', 'access gone', 'list gone', 'close 3=5', 'ended 3', 'tell 3 alice why', 'close 4=5', 'tell 4 alice', 'owner gone'];

    public function testEverythingOfTheAccountEndsWithTheNumbersFromBefore(): void {
        $listener = $this->listener();
        $listener->handle(new BeforeUserDeletedEvent($this->user()));
        $this->assertSame(['keep 6=5'], $this->done, 'only a poll that is over already keeps its number');
        $this->eligible = 4; // the account no longer counts
        $listener->handle(new UserDeletedEvent($this->user()));
        $this->assertSame(['keep 6=5', ...self::AFTER], $this->done);
        $this->assertSame([], $this->log);
    }

    public function testADeletionThatFailsClosesNothing(): void {
        $this->listener()->handle(new BeforeUserDeletedEvent($this->user()));
        $this->assertSame(['keep 6=5'], $this->done);
    }

    public function testWhoNeverVotedLeavesNoEntryInTheConfig(): void {
        $this->voted = false;
        $this->listener()->handle(new UserDeletedEvent($this->user()));
        $this->assertNotContains('retire gone', $this->done);
        $this->assertContains('close 3=now', $this->done);
    }

    /** @return array<string, array{string, list<string>}> */
    public static function failures(): array {
        return [
            'token' => ['retire', ['retire gone']],
            'access list' => ['access', ['access gone']],
            'voter lists' => ['list', ['list gone']],
            'one poll' => ['close 3', ['close 3=5', 'ended 3', 'tell 3 alice why']],
            'notification' => ['tell 3', ['tell 3 alice why']],
            'ownership' => ['owner', ['owner gone']],
        ];
    }

    #[DataProvider('failures')]
    public function testAnErrorStopsNeitherTheOtherStepsNorTheDeletion(string $broken, array $missing): void {
        $listener = $this->listener();
        $listener->handle(new BeforeUserDeletedEvent($this->user()));
        $this->broken = $broken;
        $listener->handle(new UserDeletedEvent($this->user()));
        $this->assertSame(['keep 6=5', ...array_values(array_diff(self::AFTER, $missing))], $this->done);
        $this->assertCount(1, $this->log);
        $this->assertStringNotContainsString('gone', json_encode($this->log), 'neither the account nor the message of the error is logged');
        $this->assertStringNotContainsString('token', json_encode($this->log));
    }
}
