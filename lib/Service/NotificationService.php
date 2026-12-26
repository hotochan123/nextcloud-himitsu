<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\AppInfo\Application;
use OCA\Himitsu\Db\Poll;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Notification\IManager;

class NotificationService {
    public function __construct(
        private IManager $notificationManager,
        private ITimeFactory $timeFactory,
    ) {
    }

    /**
     * @param string[] $recipientUids
     */
    public function notifyNewPoll(Poll $poll, array $recipientUids): void {
        $this->notifyAll($poll, $recipientUids, 'new_poll');
    }

    /**
     * @param string[] $recipientUids
     */
    public function notifyClosingSoon(Poll $poll, array $recipientUids): void {
        $this->notifyAll($poll, $recipientUids, 'closing_soon');
    }

    /**
     * Abstimmung ist beendet, das Ergebnis ist ab jetzt einsehbar.
     * Empfänger sind IMMER alle Wahlberechtigten, an der Frist auch die
     * Ersteller:in (nie nur die, die abgestimmt haben) — sonst ließe sich aus dem Empfängerkreis die Teilnahme ableiten.
     *
     * @param string[] $recipientUids
     * @param bool $endedWithAccount it ended early because the creator's account was deleted: the text says so
     */
    public function notifyResultsAvailable(Poll $poll, array $recipientUids, bool $endedWithAccount = false): void {
        $this->notifyAll($poll, $recipientUids, $endedWithAccount ? 'ended_with_account' : 'results_available');
    }

    /**
     * An open poll was deleted: there is no result, and nothing in here says whether anybody had voted.
     *
     * @param string[] $recipientUids all eligible voters, never only those who voted
     */
    public function notifyDeletedBeforeEnd(Poll $poll, array $recipientUids): void {
        $this->notifyAll($poll, $recipientUids, 'deleted_before_end');
    }

    /**
     * Bleibende Ergebnis-Benachrichtigung, gesendet BEVOR eine abgeschlossene
     * Abstimmung gelöscht wird. Trägt das Kurz-Ergebnis im Nachrichtentext als
     * Fallback für alle ohne E-Mail. An ALLE Wahlberechtigten (nie nur an die,
     * die abgestimmt haben). $summaryFor liefert die Kurzfassung je Empfänger:in
     * (in deren Sprache); sie wird beim Senden gespeichert.
     *
     * @param string[] $recipientUids
     * @param callable(string): string $summaryFor
     */
    public function notifyResultsDistributed(Poll $poll, array $recipientUids, callable $summaryFor): void {
        $now = $this->timeFactory->getDateTime();
        foreach (array_unique($recipientUids) as $uid) {
            $notification = $this->notificationManager->createNotification();
            $notification->setApp(Application::APP_ID)
                ->setUser($uid)
                ->setDateTime($now)
                ->setObject('poll', (string)$poll->getId())
                ->setSubject('results_distributed', ['title' => $poll->getTitle()])
                ->setMessage('summary', ['summary' => $summaryFor($uid)]);
            $this->notificationManager->notify($notification);
        }
    }

    /**
     * @param string[] $recipientUids
     */
    private function notifyAll(Poll $poll, array $recipientUids, string $subject): void {
        $now = $this->timeFactory->getDateTime();
        foreach (array_unique($recipientUids) as $uid) {
            $notification = $this->notificationManager->createNotification();
            $notification->setApp(Application::APP_ID)
                ->setUser($uid)
                ->setDateTime($now)
                ->setObject('poll', (string)$poll->getId())
                ->setSubject($subject, ['title' => $poll->getTitle()]);
            $this->notificationManager->notify($notification);
        }
    }

    /**
     * Entfernt alle offenen Benachrichtigungen zu einer Abstimmung
     * (z. B. nach Schließen oder Löschen).
     */
    public function clearForPoll(int $pollId): void {
        $notification = $this->notificationManager->createNotification();
        $notification->setApp(Application::APP_ID)
            ->setObject('poll', (string)$pollId);
        $this->notificationManager->markProcessed($notification);
    }
}
