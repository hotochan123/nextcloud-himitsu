<?php

declare(strict_types=1);

namespace OCA\Himitsu\Notification;

use OCA\Himitsu\AppInfo\Application;
use OCP\IURLGenerator;
use OCP\L10N\IFactory;
use OCP\Notification\INotification;
use OCP\Notification\INotifier;
use OCP\Notification\UnknownNotificationException;

class Notifier implements INotifier {
    public function __construct(
        private IFactory $l10nFactory,
        private IURLGenerator $urlGenerator,
    ) {
    }

    public function getID(): string {
        return Application::APP_ID;
    }

    public function getName(): string {
        return 'Himitsu';
    }

    public function prepare(INotification $notification, string $languageCode): INotification {
        if ($notification->getApp() !== Application::APP_ID) {
            throw new UnknownNotificationException();
        }

        $l = $this->l10nFactory->get(Application::APP_ID, $languageCode);
        $params = $notification->getSubjectParameters();
        $title = (string)($params['title'] ?? '');

        // Alle Benachrichtigungen verlinken auf die Detailseite — außer denen
        // nach dem Löschen: die Abstimmung existiert dann nicht mehr.
        $linkToPoll = true;

        switch ($notification->getSubject()) {
            case 'new_poll':
                $notification->setParsedSubject($l->t('New poll: %s', [$title]));
                break;
            case 'closing_soon':
                $notification->setParsedSubject($l->t('Poll closes soon: %s', [$title]));
                break;
            case 'results_available':
                $notification->setParsedSubject($l->t('Poll ended – result available: %s', [$title]));
                break;
            case 'ended_with_account':
                $notification->setParsedSubject($l->t('Poll ended – result available: %s', [$title]));
                $notification->setParsedMessage($l->t('The poll ended early because the account of its creator was deleted.'));
                break;
            case 'results_distributed':
                $notification->setParsedSubject($l->t('Result (poll deleted): %s', [$title]));
                $messageParams = $notification->getMessageParameters();
                if (isset($messageParams['summary'])) {
                    $notification->setParsedMessage((string)$messageParams['summary']);
                }
                $linkToPoll = false;
                break;
            case 'deleted_before_end':
                $notification->setParsedSubject($l->t('Poll deleted before it ended: %s', [$title]));
                $notification->setParsedMessage($l->t('There is no result. Any votes already cast were deleted with it.'));
                $linkToPoll = false;
                break;
            default:
                throw new UnknownNotificationException();
        }

        // Link auf die SPA-Detailseite der Abstimmung (History-Mode-Route /poll/{id}).
        if ($linkToPoll) {
            $base = $this->urlGenerator->linkToRouteAbsolute('himitsu.page.index');
            $notification->setLink(rtrim($base, '/') . '/poll/' . $notification->getObjectId());
        }
        // The black symbol: Nextcloud inverts notification icons in dark mode.
        $notification->setIcon(
            $this->urlGenerator->getAbsoluteURL($this->urlGenerator->imagePath(Application::APP_ID, 'app-dark.svg'))
        );

        return $notification;
    }
}
