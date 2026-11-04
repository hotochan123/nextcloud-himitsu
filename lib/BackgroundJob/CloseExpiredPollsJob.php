<?php

declare(strict_types=1);

namespace OCA\Himitsu\BackgroundJob;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Service\NotificationService;
use OCA\Himitsu\Service\PollService;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;

/**
 * Läuft alle 5 Minuten:
 *  1) sendet für offene Abstimmungen, deren Frist innerhalb der nächsten 24 h
 *     liegt, eine einmalige "läuft bald ab"-Erinnerung an die Wahlberechtigten,
 *  2) schließt offene Abstimmungen, deren Frist erreicht ist.
 */
class CloseExpiredPollsJob extends TimedJob {
    private const REMINDER_WINDOW = 24 * 3600;

    public function __construct(
        ITimeFactory $time,
        private PollMapper $pollMapper,
        private PollService $pollService,
        private NotificationService $notificationService,
    ) {
        parent::__construct($time);
        $this->setInterval(5 * 60);
    }

    protected function run($argument): void {
        $now = $this->time->getTime();

        // 1) Erinnerungen für bald ablaufende Abstimmungen (einmalig je Poll).
        foreach ($this->pollMapper->findClosingSoon($now, $now + self::REMINDER_WINDOW) as $poll) {
            $recipients = $this->pollService->getEligibleVoterUids($poll);
            $this->notificationService->notifyClosingSoon($poll, $recipients);
            $poll->setReminderSent(1);
            $this->pollMapper->update($poll);
        }

        // 2) Abgelaufene Abstimmungen schließen + offene Benachrichtigungen aufräumen.
        foreach ($this->pollMapper->findExpiredOpen($now) as $poll) {
            $poll->setStatus(Constants::STATUS_CLOSED);
            $this->pollMapper->update($poll);
            // Erst offene "neue Abstimmung"/"läuft ab"-Hinweise entfernen, dann das
            // Ende an ALLE Wahlberechtigten melden (nie nur an Abgestimmte → sonst
            // ließe der Empfängerkreis auf die Teilnahme schließen).
            $this->notificationService->clearForPoll($poll->getId());
            $this->notificationService->notifyResultsAvailable($poll, $this->pollService->getEligibleVoterUids($poll));
        }
    }
}
