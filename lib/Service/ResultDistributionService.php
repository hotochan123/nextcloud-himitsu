<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Db\Poll;

/**
 * What everybody involved still gets when a poll is deleted, whoever deletes it.
 */
class ResultDistributionService {
    public function __construct(
        private PollService $pollService,
        private VoterService $voterService,
        private ResultMailService $resultMailService,
        private NotificationService $notificationService,
    ) {
    }

    /**
     * With a result it goes out now. A poll deleted before it ended has none: its eligible voters are to hear so once
     * it is gone (afterDeleting()), so nobody reads it of a poll that could not be deleted after all.
     *
     * @param string $deletedBy the account that deletes the poll and needs no notification of it
     * @param bool $wasOpen the poll was closed only to be deleted
     * @return string[] the accounts to hand to afterDeleting(): all eligible voters, whether there are votes or not,
     *     or the notification would tell that somebody has voted
     */
    public function beforeDeleting(Poll $poll, string $deletedBy = '', bool $wasOpen = false): array {
        $id = (int)$poll->getId();
        $open = !$poll->isClosed(); // asked once: the deadline can pass at any moment
        if ($open || !$this->pollService->hasRecordedResult($poll)) {
            $recipients = $open || $wasOpen ? $this->voterService->getEligibleVoterUids($poll) : [];
            $this->notificationService->clearForPoll($id);
            return array_values(array_filter($recipients, fn (string $uid) => $uid !== $deletedBy));
        }
        // Closed with votes: BEFORE the poll is deleted, send the result to all eligible voters (e-mail with CSV and
        // overview), remove the old notifications, then send the one with the result, which stays.
        $recipients = $this->voterService->getEligibleVoterUids($poll);
        $results = $this->pollService->getResults($id);
        $mailed = array_flip($this->resultMailService->broadcast($poll, $results, $recipients));
        $this->notificationService->clearForPoll($id);
        $this->notificationService->notifyResultsDistributed(
            $poll,
            $recipients,
            fn (string $uid): string => $this->resultMailService->summaryFor($uid, $poll, $results, isset($mailed[$uid]))
        );
        return [];
    }

    /**
     * @param string[] $recipients what beforeDeleting() returned
     */
    public function afterDeleting(Poll $poll, array $recipients): void {
        $this->notificationService->notifyDeletedBeforeEnd($poll, $recipients);
    }
}
