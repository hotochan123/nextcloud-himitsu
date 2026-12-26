<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Controller;

use OCA\Himitsu\Controller\AdminApiController;
use OCA\Himitsu\Service\AccessService;
use OCA\Himitsu\Service\OrphanService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\IGroup;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserManager;
use PHPUnit\Framework\TestCase;

/** dev/unit/run.sh runs it in a PHP without intl and in one with it: the order is the same. */
class AdminApiControllerTest extends TestCase {
    /** @param array<string, string> $names user id => display name, as Nextcloud returns them (by user id) */
    private function search(array $names): array {
        $users = [];
        foreach ($names as $uid => $name) {
            $user = $this->createMock(IUser::class);
            $user->method('getUID')->willReturn((string)$uid);
            $user->method('getDisplayName')->willReturn($name);
            $users[$uid] = $user;
        }
        $manager = $this->createMock(IUserManager::class);
        $manager->expects($this->once())->method('search')->with('me', 25)->willReturn($users);
        $controller = new AdminApiController(
            $this->createMock(IRequest::class),
            $this->createMock(AccessService::class),
            $this->createMock(IGroupManager::class),
            $manager,
            $this->createMock(OrphanService::class),
            FakeL10n::english(),
        );
        return $controller->searchUsers('me')->getData();
    }

    public function testPeopleAreSortedByTheNameShown(): void {
        $found = $this->search(['1' => 'Zoe', '2' => 'Öztürk', '3' => 'olm', '4' => 'Bach', '5' => 'Ärger', '6' => 'Arzt', '7' => 'Übel', '8' => 'Unger', '9' => 'Adler']);
        $this->assertSame(['Adler', 'Ärger', 'Arzt', 'Bach', 'olm', 'Öztürk', 'Übel', 'Unger', 'Zoe'], array_column($found, 'label'));
        $this->assertSame(['id' => '9', 'label' => 'Adler'], $found[0]);
    }

    public function testTheSameNameIsSortedByAccount(): void {
        $this->assertSame(['a', 'b', 'c'], array_column($this->search(['c' => 'Meyer', 'a' => 'Meyer', 'b' => 'meyer']), 'id'));
    }

    /**
     * @param array<string, string> $names group id => display name, as Nextcloud returns them (by group id)
     * @param string[] $allowed group ids in the order they were picked
     */
    private function settings(array $names, array $allowed = []): array {
        $groups = [];
        foreach ($names as $gid => $name) {
            $group = $this->createMock(IGroup::class);
            $group->method('getGID')->willReturn((string)$gid);
            $group->method('getDisplayName')->willReturn($name);
            $groups[$gid] = $group;
        }
        $manager = $this->createMock(IGroupManager::class);
        $manager->method('search')->with('')->willReturn($groups);
        $manager->method('get')->willReturnCallback(fn (string $gid) => $groups[$gid] ?? null);
        $access = $this->createMock(AccessService::class);
        $access->method('getAllowedGroups')->willReturn($allowed);
        $controller = new AdminApiController(
            $this->createMock(IRequest::class),
            $access,
            $manager,
            $this->createMock(IUserManager::class),
            $this->createMock(OrphanService::class),
            FakeL10n::english(),
        );
        return $controller->getSettings()->getData();
    }

    public function testGroupsAreSortedByTheNameShownAndPickedOnesKeepTheirOrder(): void {
        $data = $this->settings(
            ['1' => 'Vorstand', '2' => 'Öffentlichkeit', '3' => 'Betriebsrat', '4' => 'Ärzte', 'admin' => 'admin', 'ncf-users' => 'ncf-users'],
            ['1', 'admin'],
        );
        $this->assertSame(['admin', 'Ärzte', 'Betriebsrat', 'ncf-users', 'Öffentlichkeit', 'Vorstand'], array_column($data['groups'], 'label'));
        $this->assertSame(range(0, 5), array_keys($data['groups']));
        $this->assertSame(['id' => '4', 'label' => 'Ärzte'], $data['groups'][1]);
        $this->assertSame(['Vorstand', 'admin'], array_column($data['allowedGroups'], 'label'));
    }

    public function testGroupsWithTheSameNameAreSortedById(): void {
        $this->assertSame(['a', 'b', 'c'], array_column($this->settings(['c' => 'Team', 'a' => 'team', 'b' => 'Team'])['groups'], 'id'));
    }

    public function testNobodyFound(): void {
        $this->assertSame([], $this->search([]));
    }
}
