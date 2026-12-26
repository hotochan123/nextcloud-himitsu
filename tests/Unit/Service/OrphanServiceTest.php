<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Service\OrphanService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\ResultDistributionService;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IUserManager;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../stubs/Doctrine.php';

/**
 * Poll 5 has the creator olga, 6 none, 7 one that was deleted while Himitsu did not notice.
 */
class OrphanServiceTest extends TestCase {
    /** @var array<int, Poll> */
    private array $polls = [];
    /** @var list<string> */
    private array $done = [];
    private OrphanService $service;

    protected function setUp(): void {
        foreach ([[5, 'olga', 10], [6, '', 30], [7, '4711', 20]] as [$id, $owner, $at]) {
            $p = new Poll();
            $p->setId($id);
            $p->setOwnerUid($owner);
            $p->setCreatedAt($at);
            $p->setTitle('Secret title');
            $p->setStatus($id === 7 ? Constants::STATUS_OPEN : Constants::STATUS_CLOSED);
            $this->polls[$id] = $p;
        }
        $mapper = $this->createMock(PollMapper::class);
        $mapper->method('findOwners')->willReturn(['olga', '', '4711']);
        $mapper->method('findByOwners')->willReturnCallback(fn (array $uids) => array_values(array_filter($this->polls, fn (Poll $p) => in_array($p->getOwnerUid(), $uids, true))));
        $mapper->method('find')->willReturnCallback(fn (int $id) => $this->polls[$id] ?? throw new DoesNotExistException('no'));
        $pollService = $this->createMock(PollService::class);
        $pollService->method('close')->willReturnCallback(function (Poll $p): bool {
            if ($p->getStatus() === Constants::STATUS_CLOSED) {
                return false;
            }
            $this->done[] = 'close ' . $p->getId();
            $closed = clone $p;
            $closed->setStatus(Constants::STATUS_CLOSED);
            $this->polls[$p->getId()] = $closed;
            return true;
        });
        $pollService->method('removePoll')->willReturnCallback(function (Poll $p): void {
            $this->done[] = 'remove ' . $p->getId();
        });
        $distribution = $this->createMock(ResultDistributionService::class);
        $distribution->method('beforeDeleting')->willReturnCallback(function (Poll $p, string $by = '', bool $wasOpen = false): array {
            $this->done[] = "send {$p->getId()} {$p->getStatus()}" . ($wasOpen ? ' was open' : '');
            return $wasOpen ? ['alice'] : [];
        });
        $distribution->method('afterDeleting')->willReturnCallback(function (Poll $p, array $to): void {
            $this->done[] = "tell {$p->getId()} " . implode(',', $to);
        });
        $users = $this->createMock(IUserManager::class);
        $users->method('userExists')->willReturnCallback(fn (string $uid) => $uid === 'olga');
        $this->service = new OrphanService($mapper, $pollService, $distribution, $users);
    }

    public function testListsOnlyNumberAndDayOldestFirst(): void {
        $this->assertSame([['id' => 7, 'createdAt' => 20], ['id' => 6, 'createdAt' => 30]], $this->service->list());
    }

    public function testDeletesAfterTheResultWentOutAndClosesAnOpenOneBefore(): void {
        $this->service->delete(6);
        $this->service->delete(7);
        $this->assertSame(['send 6 closed', 'remove 6', 'tell 6 ', 'close 7', 'send 7 closed was open', 'remove 7', 'tell 7 alice'], $this->done);
    }

    public function testAPollThatEndedWithItsAccountIsWithoutACreator(): void {
        $this->polls[6]->setOwnerUid(Poll::NO_OWNER_ENDED);
        $this->assertFalse($this->polls[6]->isOwnedBy(Poll::NO_OWNER_ENDED));
        $this->assertTrue($this->polls[6]->jsonSerialize()['endedWithAccount']);
        $this->assertFalse($this->polls[7]->jsonSerialize()['endedWithAccount']);
        $this->service->delete(6);
        $this->assertSame(['send 6 closed', 'remove 6', 'tell 6 '], $this->done);
    }

    public function testAPollWithACreatorAnswersLikeAMissingOne(): void {
        foreach ([5, 99] as $id) {
            try {
                $this->service->delete($id);
                $this->fail("poll $id was deleted");
            } catch (DoesNotExistException) {
                $this->assertSame([], $this->done);
            }
        }
    }
}
