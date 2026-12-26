<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Circles\CirclesManager;
use OCA\Circles\Model\Member;
use OCP\IUserManager;
use Psr\Log\LoggerInterface;

/**
 * The accounts of a Nextcloud team (Circle). The Circles app is optional: without it no team has members.
 */
class TeamService {
    public function __construct(
        private IUserManager $userManager,
        private LoggerInterface $logger,
    ) {
    }

    /**
     * The local accounts that are accepted members of the team, directly or through a group or a team inside
     * it: the same accounts that see the team in their own list of teams. Invited and requesting accounts,
     * mail addresses, contacts and accounts of other servers are no voters.
     *
     * Read in a super session: the background job has no user, and any member's request needs the whole team.
     *
     * @return string[]
     */
    public function memberUids(string $singleId): array {
        $manager = null;
        try {
            $manager = $this->manager();
            if ($manager === null) {
                return [];
            }
            $manager->startSuperSession();
            $uids = [];
            foreach ($manager->getCircle($singleId)->getInheritedMembers() as $member) {
                $uid = $member->getUserId();
                if ($member->getUserType() === Member::TYPE_USER
                    && $member->getLevel() >= Member::LEVEL_MEMBER
                    && $member->isLocal()
                    && $this->userManager->userExists($uid)) {
                    $uids[$uid] = true;
                }
            }
            return array_map('strval', array_keys($uids));
        } catch (\Throwable $e) {
            // Never the exception itself: its trace would carry the arguments of a vote (account and ballot).
            $this->logger->warning('Himitsu could not read the members of team {team}: {error}', [
                'app' => 'himitsu',
                'team' => $singleId,
                'error' => $e::class . ': ' . $e->getMessage(),
            ]);
            return [];
        } finally {
            $manager?->stopSession();
        }
    }

    /** Null when the Circles app is missing or disabled. */
    protected function manager(): ?CirclesManager {
        return class_exists(CirclesManager::class) ? \OCP\Server::get(CirclesManager::class) : null;
    }
}
