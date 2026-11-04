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
