<?php

declare(strict_types=1);

namespace OCA\Himitsu\BackgroundJob;

use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Service\NotificationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\VoterService;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;
use Psr\Log\LoggerInterface;

/**
 * Runs every 5 minutes:
 *  0) rewrites the votes of every poll that got votes since the last run (after an update also all existing
 *     ones) in random order (VoteMapper::reshufflePoll); without new votes that is one empty SELECT,
 *  1) reminds the eligible voters once of an open poll whose deadline is within the next 24 h,
 *  2) closes open polls whose deadline has passed.
 */
class CloseExpiredPollsJob extends TimedJob {
    private const REMINDER_WINDOW = 24 * 3600;
    private const SHUFFLE_POLLS = 200;

    public function __construct(
        ITimeFactory $time,
        private PollMapper $pollMapper,
        private PollService $pollService,
        private VoterService $voterService,
        private NotificationService $notificationService,
        private VoteMapper $voteMapper,
        private LoggerInterface $logger,
    ) {
        parent::__construct($time);
        $this->setInterval(5 * 60);
    }

    protected function run($argument): void {
        // 0) Blur when and in which order votes were cast. An error here must not keep the polls from being
        // closed; the next run tries again.
        $this->shuffleVotes();

        $now = $this->time->getTime();

        // 1) Reminders for polls that end soon (once per poll).
        foreach ($this->pollMapper->findClosingSoon($now, $now + self::REMINDER_WINDOW) as $poll) {
            $recipients = $this->voterService->getEligibleVoterUids($poll);
            $this->notificationService->notifyClosingSoon($poll, $recipients);
            $poll->setReminderSent(1);
            $this->pollMapper->update($poll);
        }

        // 2) Close expired polls and clean up their notifications.
        foreach ($this->pollMapper->findExpiredOpen($now) as $poll) {
            if (!$this->pollService->close($poll)) {
                // closed by hand in the meantime: that request has told everybody
                continue;
            }
            // First remove the "new poll" and "ends soon" notifications, then tell ALL eligible voters that it ended
            // (never only those who voted, or the recipients would show who took part) and the creator, who may read
            // the result without being a voter.
            $this->notificationService->clearForPoll($poll->getId());
            $this->notificationService->notifyResultsAvailable($poll, $this->voterService->getResultReaderUids($poll));
        }
    }

    private function shuffleVotes(): void {
        try {
            $polls = $this->voteMapper->findPollsToShuffle(self::SHUFFLE_POLLS);
        } catch (\Throwable $e) {
            $this->logShuffleError($e);
            return;
        }
        foreach ($polls as $pollId) {
            try {
                $this->voteMapper->reshufflePoll($pollId);
            } catch (\Throwable $e) {
                $this->logShuffleError($e);
            }
        }
    }

    private function logShuffleError(\Throwable $e): void {
        // Only the class of the error: no votes and no tokens in the log.
        $this->logger->warning('Himitsu: shuffling votes failed (' . get_class($e) . '), retrying with the next run', ['app' => 'himitsu']);
    }
}
