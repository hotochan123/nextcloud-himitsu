<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\Voter;
use OCA\Himitsu\Db\VoterMapper;
use OCP\IGroupManager;

/**
 * Gives every poll of before the voter list (one group or one Circle in
 * source_type/source_id) its one entry in himitsu_voters. Idempotent: polls that already
 * have entries are left alone. Run by the migration Version000000Date20261104000000.
 */
class VoterBackfillService {
    public function __construct(
        private PollMapper $pollMapper,
        private VoterMapper $voterMapper,
        private IGroupManager $groupManager,
    ) {
    }

    /** @return int number of polls that got an entry */
    public function run(): int {
        $done = array_flip($this->voterMapper->findPollIdsWithEntries());
        $count = 0;
        foreach ($this->pollMapper->findAll() as $poll) {
            $type = $poll->getSourceType();
            if (isset($done[(int)$poll->getId()])
                || ($type !== Constants::SOURCE_GROUP && $type !== Constants::SOURCE_CIRCLE)
                || $poll->getSourceId() === '') {
                continue;
            }
            $voter = new Voter();
            $voter->setPollId((int)$poll->getId());
            $voter->setType($type);
            $voter->setRefId($poll->getSourceId());
            $voter->setLabel(mb_substr($this->label($type, $poll->getSourceId()), 0, 255));
            $this->voterMapper->insert($voter);
            $count++;
        }
        return $count;
    }

    private function label(string $type, string $id): string {
        if ($type === Constants::SOURCE_GROUP) {
            return $this->groupManager->get($id)?->getDisplayName() ?? $id;
        }
        if (class_exists(\OCA\Circles\CirclesManager::class)) {
            try {
                /** @var \OCA\Circles\CirclesManager $circlesManager */
                $circlesManager = \OCP\Server::get(\OCA\Circles\CirclesManager::class);
                $circlesManager->startSuperSession();
                return $circlesManager->getCircle($id)->getDisplayName();
            } catch (\Throwable) {
                // Circle gone or Circles not set up: the id is the label
            }
        }
        return $id;
    }
}
