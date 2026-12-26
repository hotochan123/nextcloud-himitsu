<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\AppInfo\Application;
use OCP\IConfig;
use OCP\IGroupManager;
use OCP\IUser;

/**
 * Regelt, welche Nutzer:innen Himitsu verwenden dürfen.
 *
 * Ist die Einschränkung deaktiviert (Standard), steht die App allen zur Verfügung –
 * dadurch bleibt das bisherige Verhalten erhalten. Bei aktiver Einschränkung haben
 * nur explizit erlaubte Gruppen/Benutzer Zugriff; Administratoren immer (Aussperr-Schutz).
 */
class AccessService {
    private const KEY_RESTRICTED = 'access_restricted';
    private const KEY_GROUPS = 'allowed_groups';
    private const KEY_USERS = 'allowed_users';
    /** the group of the administrators; a group backend can name more of them (LDAP admin group) */
    private const ADMIN_GROUP = 'admin';

    public function __construct(
        private IConfig $config,
        private IGroupManager $groupManager,
    ) {
    }

    public function isRestricted(): bool {
        return $this->config->getAppValue(Application::APP_ID, self::KEY_RESTRICTED, '0') === '1';
    }

    /** @return string[] */
    public function getAllowedGroups(): array {
        return $this->decodeList(self::KEY_GROUPS);
    }

    /** @return string[] */
    public function getAllowedUsers(): array {
        return $this->decodeList(self::KEY_USERS);
    }

    public function setRestricted(bool $restricted): void {
        $this->config->setAppValue(Application::APP_ID, self::KEY_RESTRICTED, $restricted ? '1' : '0');
    }

    /** @param string[] $groups */
    public function setAllowedGroups(array $groups): void {
        $this->config->setAppValue(Application::APP_ID, self::KEY_GROUPS, json_encode($this->clean($groups)));
    }

    /** @param string[] $users */
    public function setAllowedUsers(array $users): void {
        $this->config->setAppValue(Application::APP_ID, self::KEY_USERS, json_encode($this->clean($users)));
    }

    /** Takes an account out of the single accounts (a later one with the same user id is another person). */
    public function removeUser(string $uid): void {
        $users = $this->getAllowedUsers();
        if (in_array($uid, $users, true)) {
            $this->setAllowedUsers(array_diff($users, [$uid]));
        }
    }

    public function isUserAllowed(?IUser $user): bool {
        if ($user === null) {
            return false;
        }
        if (!$this->isRestricted()) {
            return true;
        }
        $uid = $user->getUID();
        // Administratoren immer erlauben, damit man sich nicht selbst aussperrt.
        if ($this->groupManager->isAdmin($uid)) {
            return true;
        }
        if (in_array($uid, $this->getAllowedUsers(), true)) {
            return true;
        }
        foreach ($this->getAllowedGroups() as $gid) {
            if ($this->groupManager->isInGroup($uid, $gid)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Those of the accounts that may use Himitsu: the rule of isUserAllowed for a whole list. Asks once
     * per allowed group instead of once per account, as a poll's groups can be large.
     *
     * @param string[] $uids
     * @return string[] in the given order
     */
    public function filterAllowed(array $uids): array {
        if (!$this->isRestricted()) {
            return array_values($uids);
        }
        // array keys: a uid of digits only becomes an int there, on both sides of the lookup
        $allowed = array_fill_keys($this->getAllowedUsers(), true);
        foreach ([self::ADMIN_GROUP, ...$this->getAllowedGroups()] as $gid) {
            foreach ($this->groupManager->get($gid)?->getUsers() ?? [] as $user) {
                $allowed[$user->getUID()] = true;
            }
        }
        // isAdmin also knows the administrators a group backend names. The group above is still needed: for the
        // current account isAdmin depends on the address the request comes from.
        return array_values(array_filter($uids, fn (string $uid) => isset($allowed[$uid]) || $this->groupManager->isAdmin($uid)));
    }

    /** @return string[] */
    private function decodeList(string $key): array {
        $decoded = json_decode($this->config->getAppValue(Application::APP_ID, $key, '[]'), true);
        return is_array($decoded) ? $this->clean($decoded) : [];
    }

    /**
     * @param mixed[] $list
     * @return string[]
     */
    private function clean(array $list): array {
        return array_values(array_unique(array_filter($list, 'is_string')));
    }
}
