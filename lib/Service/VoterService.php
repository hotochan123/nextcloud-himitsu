<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\Voter;
use OCA\Himitsu\Db\VoterMapper;
use OCP\Collaboration\Collaborators\ISearch;
use OCP\IGroupManager;
use OCP\IL10N;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Share\IShare;

/**
 * Who may vote in a poll: whom a creator can pick, the voter list of a poll, and the accounts it stands for.
 */
class VoterService {
    /** page size and number of pages of the people search while the app is limited to some accounts */
    private const SEARCH_PAGE = 200;
    private const SEARCH_MAX_PAGES = 10;

    public function __construct(
        private VoterMapper $voterMapper,
        private IGroupManager $groupManager,
        private IUserSession $userSession,
        private IUserManager $userManager,
        private ISearch $search,
        private TeamService $teams,
        private AccessService $access,
        private IL10N $l,
    ) {
    }

    /**
     * The groups and (with the app "circles") the Circles the current user is a member of,
     * as possible sources of eligible voters.
     * Groups first, then Circles, each sorted by the name shown.
     */
    public function getEligibleSourcesForCurrentUser(): array {
        $user = $this->userSession->getUser();
        $groups = [];
        $circles = [];

        if ($user !== null) {
            foreach ($this->groupManager->getUserGroups($user) as $group) {
                $groups[] = [
                    'type' => Constants::SOURCE_GROUP,
                    'id' => $group->getGID(),
                    'label' => $group->getDisplayName(),
                ];
            }
        }

        if (class_exists(\OCA\Circles\CirclesManager::class) && $user !== null) {
            try {
                /** @var \OCA\Circles\CirclesManager $circlesManager */
                $circlesManager = \OCP\Server::get(\OCA\Circles\CirclesManager::class);
                $federatedUser = $circlesManager->getLocalFederatedUser($user->getUID());
                $circlesManager->startSession($federatedUser);
                foreach ($circlesManager->probeCircles() as $circle) {
                    $circles[] = [
                        'type' => Constants::SOURCE_CIRCLE,
                        'id' => $circle->getSingleId(),
                        'label' => $circle->getName(),
                    ];
                }
            } catch (\Throwable) {
                // Circles may not be set up: go on without it.
            }
        }

        return [...NameOrder::sort($groups), ...NameOrder::sort($circles)];
    }

    /**
     * The current user's own account as a single voter entry (the sharing search never finds
     * one's own account), or null without a session. Label = display name, never "Me".
     *
     * @return array{type: string, id: string, label: string}|null
     */
    public function ownVoterEntry(): ?array {
        $user = $this->userSession->getUser();
        if ($user === null || $user->getUID() === '') {
            return null;
        }
        $name = $user->getDisplayName();
        return ['type' => Constants::SOURCE_USER, 'id' => $user->getUID(), 'label' => $name !== '' ? $name : $user->getUID()];
    }

    /**
     * Accounts the current user may pick as single voters: Nextcloud's sharing search
     * (the admin's sharing settings apply: group-only sharing, enumeration limits), without
     * accounts that could not vote (disabled, or without access to Himitsu).
     *
     * @return list<array{type: string, id: string, label: string}>
     */
    public function searchPeople(string $term, int $limit = 25): array {
        $term = trim($term);
        if ($term === '') {
            return [];
        }
        // Accounts that could not vote are left out. With the app limited to some accounts the first hits may
        // all be such ones, so the search goes on in larger pages until it has enough or finds nobody new
        // (Nextcloud's "more results" flag does not tell).
        $restricted = $this->access->isRestricted();
        $pageSize = $restricted ? max($limit, self::SEARCH_PAGE) : $limit;
        $seen = [];
        $found = [];
        for ($page = 0; $page < ($restricted ? self::SEARCH_MAX_PAGES : 1); $page++) {
            [$result] = $this->search->search($term, [IShare::TYPE_USER], false, $pageSize, $page * $pageSize);
            $new = [];
            foreach (array_merge($result['exact']['users'] ?? [], $result['users'] ?? []) as $item) {
                $uid = $item['value']['shareWith'] ?? null;
                if (!is_string($uid) || $uid === '' || isset($seen[$uid])) {
                    continue;
                }
                $seen[$uid] = true;
                $new[$uid] = ['type' => Constants::SOURCE_USER, 'id' => $uid, 'label' => (string)($item['label'] ?? $uid)];
            }
            if ($new === []) {
                break;
            }
            foreach ($this->ableToVote(array_map('strval', array_keys($new))) as $uid) {
                $found[] = $new[$uid];
            }
            if (count($found) >= $limit) {
                break;
            }
        }
        return $restricted ? array_slice($found, 0, $limit) : $found;
    }

    /**
     * @return string[] uids of the members of the source (group, Circle or a single account)
     */
    private function resolveMemberUids(string $sourceType, string $sourceId): array {
        if ($sourceType === Constants::SOURCE_GROUP) {
            $group = $this->groupManager->get($sourceId);
            if ($group === null) {
                return [];
            }
            return array_map(fn ($u) => $u->getUID(), $group->getUsers());
        }

        if ($sourceType === Constants::SOURCE_CIRCLE) {
            return $this->teams->memberUids($sourceId);
        }

        if ($sourceType === Constants::SOURCE_USER) {
            return $this->userManager->userExists($sourceId) ? [$sourceId] : [];
        }

        return [];
    }

    /**
     * The voter list of a poll: its rows in himitsu_voters; a poll of before the list
     * (no rows yet) falls back to its source_type/source_id.
     *
     * @return list<array{type: string, id: string, label: string}>
     */
    public function getVoterEntries(Poll $poll): array {
        $rows = $this->voterMapper->findByPoll((int)$poll->getId());
        if ($rows !== []) {
            return array_map(fn (Voter $v) => $v->jsonSerialize(), $rows);
        }
        $type = $poll->getSourceType();
        if ($type !== Constants::SOURCE_GROUP && $type !== Constants::SOURCE_CIRCLE) {
            return [];
        }
        $label = $poll->getSourceId();
        if ($type === Constants::SOURCE_GROUP) {
            $label = $this->groupManager->get($label)?->getDisplayName() ?? $label;
        }
        return [['type' => $type, 'id' => $poll->getSourceId(), 'label' => $label]];
    }

    /**
     * Ids of the polls whose voter list names the account, one of its groups or Circles.
     *
     * @param string[] $groupIds
     * @param string[] $circleIds
     * @return int[]
     */
    public function listedPollIds(array $groupIds, array $circleIds, string $uid): array {
        return $this->voterMapper->findPollIdsFor($groupIds, $circleIds, $uid);
    }

    /**
     * Distinct uids of all entries, whether they can vote or not: one account counts once, however many
     * entries name it.
     *
     * @param array<array{type: string, id: string}> $entries
     * @return string[]
     */
    private function listedUids(array $entries): array {
        $uids = [];
        foreach ($entries as $e) {
            foreach ($this->resolveMemberUids($e['type'], $e['id']) as $uid) {
                if (is_string($uid) && $uid !== '') {
                    $uids[$uid] = true;
                }
            }
        }
        return array_map('strval', array_keys($uids));
    }

    /**
     * Those of the accounts that can cast a vote: enabled and allowed to use Himitsu. Whoever cannot must not
     * count as an eligible voter, or a poll that only one person can vote in would look like a secret one.
     *
     * @param string[] $uids
     * @return string[]
     */
    private function ableToVote(array $uids): array {
        return array_values(array_filter(
            $this->access->filterAllowed($uids),
            fn (string $uid) => $this->userManager->get($uid)?->isEnabled() === true
        ));
    }

    /**
     * The eligible voters: every account of the entries that can vote, once.
     *
     * @param array<array{type: string, id: string}> $entries
     * @return string[]
     */
    private function resolveEntries(array $entries): array {
        return $this->ableToVote($this->listedUids($entries));
    }

    public function isEligible(Poll $poll, string $uid): bool {
        return in_array($uid, $this->listedUids($this->getVoterEntries($poll)), true)
            && $this->ableToVote([$uid]) !== [];
    }

    public function getEligibleVoterCount(Poll $poll): int {
        return count($this->getEligibleVoterUids($poll));
    }

    /**
     * The number of eligible voters to keep when the poll closes, or null when it cannot be found
     * out: nobody listed at all, or a Circle without a single member (every Circle has at least its owner,
     * so it could not be read). Keeping a number that is too small would falsify the result for good.
     * 0 = the listed accounts are known, but none of them can vote any more.
     */
    public function countForClosing(Poll $poll): ?int {
        $entries = $this->getVoterEntries($poll);
        foreach ($entries as $e) {
            if ($e['type'] === Constants::SOURCE_CIRCLE && $this->resolveMemberUids($e['type'], $e['id']) === []) {
                return null;
            }
        }
        $listed = $this->listedUids($entries);
        return $listed === [] ? null : count($this->ableToVote($listed));
    }

    /**
     * @return string[] uids of all eligible voters of the poll
     */
    public function getEligibleVoterUids(Poll $poll): array {
        return $this->resolveEntries($this->getVoterEntries($poll));
    }

    /**
     * The accounts that can read the result: the eligible voters and the creator, who need not be one of them,
     * as long as that account can open Himitsu at all; each once.
     *
     * @return string[]
     */
    public function getResultReaderUids(Poll $poll): array {
        $uids = $this->getEligibleVoterUids($poll);
        $owner = $poll->getOwnerUid();
        return !$poll->isOwnedBy($owner) || in_array($owner, $uids, true) ? $uids : [...$uids, ...$this->ableToVote([$owner])];
    }

    /**
     * Checks a voter list from the client (never trusted) for the creator: groups and
     * Circles only of the creator's own, accounts only those the sharing search finds.
     * Duplicates are merged. Throws InvalidArgumentException with a text for the user.
     *
     * @param mixed[] $raw list of {type, id}
     * @return list<array{type: string, id: string, label: string}>
     */
    public function normalizeVoters(array $raw): array {
        if ($raw === []) {
            throw new \InvalidArgumentException($this->l->t('Pick at least one group, team or person'));
        }
        if (count($raw) > Constants::MAX_VOTER_ENTRIES) {
            throw new \InvalidArgumentException($this->l->t('Too many entries in the list of eligible voters (max. %s)', [(string)Constants::MAX_VOTER_ENTRIES]));
        }
        $sources = null;
        $entries = [];
        foreach ($raw as $item) {
            $type = is_array($item) ? ($item['type'] ?? null) : null;
            $id = is_array($item) ? ($item['id'] ?? null) : null;
            if (!is_string($type) || !is_string($id) || $id === '' || mb_strlen($id) > 255) {
                throw new \InvalidArgumentException($this->l->t('Invalid entry in the list of eligible voters'));
            }
            $key = $type . "\n" . $id;
            if (isset($entries[$key])) {
                continue;
            }
            if ($type === Constants::SOURCE_GROUP || $type === Constants::SOURCE_CIRCLE) {
                $sources ??= $this->getEligibleSourcesForCurrentUser();
                $match = null;
                foreach ($sources as $s) {
                    if ($s['type'] === $type && $s['id'] === $id) {
                        $match = $s;
                        break;
                    }
                }
                if ($match === null) {
                    throw new \InvalidArgumentException($this->l->t('Unknown group or team'));
                }
                $entries[$key] = ['type' => $type, 'id' => $id, 'label' => (string)$match['label']];
            } elseif ($type === Constants::SOURCE_USER) {
                // the creator's own account: the sharing search never finds it, the session vouches for it
                $own = $this->ownVoterEntry();
                if ($own !== null && $own['id'] === $id) {
                    $entries[$key] = $own;
                    continue;
                }
                $match = null;
                foreach ($this->searchPeople($id) as $p) {
                    if ($p['id'] === $id) {
                        $match = $p;
                        break;
                    }
                }
                if ($match === null) {
                    throw new \InvalidArgumentException($this->l->t('Person not found'));
                }
                $entries[$key] = $match;
            } else {
                throw new \InvalidArgumentException($this->l->t('Invalid entry in the list of eligible voters'));
            }
        }
        return array_values($entries);
    }

    /**
     * Number of distinct eligible voters of a checked voter list, and of the accounts in it that do not
     * count because they are disabled or may not use Himitsu (a number only, never who).
     *
     * @param array<array{type: string, id: string}> $entries
     * @return array{count: int, excluded: int}
     */
    public function countVoters(array $entries): array {
        $listed = $this->listedUids($entries);
        $count = count($this->ableToVote($listed));
        return ['count' => $count, 'excluded' => count($listed) - $count];
    }

    /**
     * Number of distinct eligible voters of a checked voter list.
     *
     * @param array<array{type: string, id: string}> $entries
     */
    public function countEntries(array $entries): int {
        return count($this->resolveEntries($entries));
    }
}
