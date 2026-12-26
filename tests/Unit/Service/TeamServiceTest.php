<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Circles\CirclesManager;
use OCA\Circles\Model\Circle;
use OCA\Circles\Model\Member;
use OCA\Himitsu\Service\TeamService;
use OCP\IUserManager;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

require_once __DIR__ . '/../../stubs/Circles.php';

class TeamServiceTest extends TestCase {
    private CirclesManager&MockObject $circles;
    private LoggerInterface&MockObject $logger;

    protected function setUp(): void {
        $this->circles = $this->createMock(CirclesManager::class);
        $this->logger = $this->createMock(LoggerInterface::class);
    }

    private function service(?CirclesManager $manager): TeamService {
        $users = $this->createMock(IUserManager::class);
        $users->method('userExists')->willReturnCallback(fn (string $uid) => $uid !== 'deleted');
        return new class($users, $this->logger, $manager) extends TeamService {
            public function __construct(IUserManager $users, LoggerInterface $logger, private ?CirclesManager $circles) {
                parent::__construct($users, $logger);
            }

            protected function manager(): ?CirclesManager {
                return $this->circles;
            }
        };
    }

    public function testOnlyAcceptedLocalAccountsAreMembers(): void {
        $circle = $this->createMock(Circle::class);
        $circle->method('getInheritedMembers')->willReturn([
            new Member('alice', Member::TYPE_USER, 9, true),
            new Member('bob', Member::TYPE_USER, 1, true),
            new Member('invited', Member::TYPE_USER, 0, true),
            new Member('remote', Member::TYPE_USER, 1, false),
            new Member('deleted', Member::TYPE_USER, 1, true),
            new Member('mail@example.test', 4, 1, true),
            new Member('contact', 8, 1, true),
            new Member('nested team', 16, 1, true),
            new Member('bob', Member::TYPE_USER, 4, true), // again, through a group
            new Member('4711', Member::TYPE_USER, 1, true),
        ]);
        $this->circles->expects($this->once())->method('startSuperSession');
        $this->circles->expects($this->once())->method('stopSession');
        $this->circles->method('getCircle')->with('c1')->willReturn($circle);
        $this->logger->expects($this->never())->method('warning');
        $this->assertSame(['alice', 'bob', '4711'], $this->service($this->circles)->memberUids('c1'));
    }

    public function testATeamThatCannotBeReadIsLoggedWithoutTheException(): void {
        $this->circles->method('getCircle')->willThrowException(new \RuntimeException('no such team'));
        $this->circles->expects($this->once())->method('stopSession');
        $this->logger->expects($this->once())->method('warning')->with(
            $this->anything(),
            ['app' => 'himitsu', 'team' => 'gone', 'error' => 'RuntimeException: no such team']
        );
        $this->assertSame([], $this->service($this->circles)->memberUids('gone'));
    }

    public function testWithoutTheCirclesAppThereAreNoMembersAndNoWarning(): void {
        $this->logger->expects($this->never())->method('warning');
        $this->assertSame([], $this->service(null)->memberUids('c1'));
    }
}
