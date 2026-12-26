<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IUserManager;

/**
 * Polls whose creator is gone, for the administrators: they may delete them, but learn no more than a number and a day.
 */
class OrphanService {
    public function __construct(
        private PollMapper $pollMapper,
        private PollService $pollService,
        private ResultDistributionService $distribution,
        private IUserManager $userManager,
    ) {
    }

    /**
     * @return list<array{id: int, createdAt: int}> oldest first
     */
    public function list(): array {
        $gone = array_values(array_filter($this->pollMapper->findOwners(), fn (string $uid) => $this->isGone($uid)));
        $polls = $this->pollMapper->findByOwners($gone);
        usort($polls, fn (Poll $a, Poll $b) => [$a->getCreatedAt(), $a->getId()] <=> [$b->getCreatedAt(), $b->getId()]);
        return array_map(fn (Poll $p) => ['id' => (int)$p->getId(), 'createdAt' => $p->getCreatedAt()], $polls);
    }

    /**
     * Deletes the poll as its creator would have: with votes, the result goes to all eligible voters first. A poll
     * still open (its creator was deleted while Himitsu was off or before it closed such polls) closes before that;
     * without votes its eligible voters hear that it was deleted.
     *
     * @throws DoesNotExistException also when the poll has a creator: the answer must not tell that it exists
     */
    public function delete(int $id): void {
        $poll = $this->pollMapper->find($id);
        if (!$this->isGone($poll->getOwnerUid())) {
            throw new DoesNotExistException('Poll not found');
        }
        $wasOpen = !$poll->isClosed();
        if ($this->pollService->close($poll)) {
            $poll = $this->pollMapper->find($id);
        }
        $recipients = $this->distribution->beforeDeleting($poll, wasOpen: $wasOpen);
        $this->pollService->removePoll($poll);
        $this->distribution->afterDeleting($poll, $recipients);
    }

    private function isGone(string $ownerUid): bool {
        return in_array($ownerUid, [Poll::NO_OWNER, Poll::NO_OWNER_ENDED], true) || !$this->userManager->userExists($ownerUid);
    }
}
