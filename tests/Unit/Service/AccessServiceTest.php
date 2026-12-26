<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Service\AccessService;
use OCP\IConfig;
use OCP\IGroup;
use OCP\IGroupManager;
use OCP\IUser;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

class AccessServiceTest extends TestCase {
    /** @var array<string, string> app values of himitsu */
    private array $values = [];
    private IConfig&MockObject $config;
    private IGroupManager&MockObject $groups;
    private AccessService $access;

    protected function setUp(): void {
        $this->config = $this->createMock(IConfig::class);
        $this->config->method('getAppValue')->willReturnCallback(
            fn ($app, $key, $default = '') => $app === 'himitsu' ? ($this->values[$key] ?? $default) : $default
        );
        $this->config->method('setAppValue')->willReturnCallback(function ($app, $key, $value): void {
            $this->assertSame('himitsu', $app);
            $this->values[$key] = $value;
        });
        $this->groups = $this->createMock(IGroupManager::class);
        // admin is an admin, ldapadmin one that only a group backend names (not in the group); dave is in group "team"
        $this->groups->method('isAdmin')->willReturnCallback(fn ($uid) => in_array($uid, ['admin', 'ldapadmin'], true));
        $this->groups->method('isInGroup')->willReturnCallback(fn ($uid, $gid) => in_array($uid, ['dave', '4711'], true) && $gid === 'team');
        $this->groups->method('get')->willReturnCallback(function (string $gid): ?IGroup {
            $members = ['admin' => ['admin'], 'team' => ['dave', '4711']][$gid] ?? null;
            if ($members === null) {
                return null;
            }
            $group = $this->createMock(IGroup::class);
            $group->method('getUsers')->willReturn(array_map(fn (string $uid) => $this->user($uid), $members));
            return $group;
        });
        $this->access = new AccessService($this->config, $this->groups);
    }

    private function user(string $uid): IUser {
        $u = $this->createMock(IUser::class);
        $u->method('getUID')->willReturn($uid);
        return $u;
    }

    private function restrictTo(array $users, array $groups): void {
        $this->access->setRestricted(true);
        $this->access->setAllowedUsers($users);
        $this->access->setAllowedGroups($groups);
    }

    public function testUnrestrictedByDefaultEveryoneIsAllowed(): void {
        $this->assertFalse($this->access->isRestricted());
        $this->assertTrue($this->access->isUserAllowed($this->user('outsider')));
    }

    public function testNoUserIsNeverAllowed(): void {
        $this->assertFalse($this->access->isUserAllowed(null));
        $this->restrictTo(['alice'], ['team']);
        $this->assertFalse($this->access->isUserAllowed(null));
    }

    public function testRestrictedAdminIsAlwaysAllowed(): void {
        $this->restrictTo([], []);
        $this->assertTrue($this->access->isUserAllowed($this->user('admin')));
    }

    public function testRestrictedAllowedUser(): void {
        $this->restrictTo(['alice'], []);
        $this->assertTrue($this->access->isUserAllowed($this->user('alice')));
    }

    public function testRestrictedMemberOfAllowedGroup(): void {
        $this->restrictTo([], ['team']);
        $this->assertTrue($this->access->isUserAllowed($this->user('dave')));
    }

    public function testRestrictedOutsiderIsDenied(): void {
        $this->restrictTo(['alice'], ['team']);
        $this->assertFalse($this->access->isUserAllowed($this->user('outsider')));
        // a uid only similar to an allowed one does not count
        $this->assertFalse($this->access->isUserAllowed($this->user('Alice')));
    }

    public function testTheListFollowsTheSameRuleAsTheSingleAccount(): void {
        $uids = ['outsider', 'admin', '4711', 'alice', 'Alice', '815', 'dave', 'ldapadmin'];
        $one = fn () => array_values(array_filter($uids, fn (string $uid) => $this->access->isUserAllowed($this->user($uid))));
        $this->assertSame($uids, $this->access->filterAllowed($uids));
        foreach ([
            [['alice', '815'], ['team', 'gone'], ['admin', '4711', 'alice', '815', 'dave', 'ldapadmin']],
            [['alice'], [], ['admin', 'alice', 'ldapadmin']],
            [[], ['team'], ['admin', '4711', 'dave', 'ldapadmin']],
            [[], [], ['admin', 'ldapadmin']],
        ] as [$users, $groups, $expected]) {
            $this->restrictTo($users, $groups);
            $this->assertSame($expected, $this->access->filterAllowed($uids));
            $this->assertSame($expected, $one());
        }
        $this->assertSame([], $this->access->filterAllowed([]));
    }

    public function testRestrictionCanBeLiftedAgain(): void {
        $this->restrictTo([], []);
        $this->assertFalse($this->access->isUserAllowed($this->user('outsider')));
        $this->access->setRestricted(false);
        $this->assertSame('0', $this->values['access_restricted']);
        $this->assertTrue($this->access->isUserAllowed($this->user('outsider')));
    }

    public function testSettersStoreCleanedLists(): void {
        $this->access->setAllowedUsers(['alice', 'alice', 3, null, 'bob', ['x']]);
        $this->access->setAllowedGroups(['team', 'team']);
        $this->assertSame('["alice","bob"]', $this->values['allowed_users']);
        $this->assertSame(['alice', 'bob'], $this->access->getAllowedUsers());
        $this->assertSame(['team'], $this->access->getAllowedGroups());
    }

    public function testBrokenStoredListReadsAsEmpty(): void {
        $this->values['allowed_users'] = '{not json';
        $this->values['allowed_groups'] = '"team"';
        $this->assertSame([], $this->access->getAllowedUsers());
        $this->assertSame([], $this->access->getAllowedGroups());
        $this->values['access_restricted'] = '1';
        $this->assertFalse($this->access->isUserAllowed($this->user('dave')));
    }

    public function testADeletedAccountLeavesTheAllowedAccounts(): void {
        $this->restrictTo(['alice', '4711', 'bob'], []);
        $this->access->removeUser('4711');
        $this->assertSame(['alice', 'bob'], $this->access->getAllowedUsers());
        $before = $this->values;
        $this->access->removeUser('nobody');
        $this->assertSame($before, $this->values);
    }
}
