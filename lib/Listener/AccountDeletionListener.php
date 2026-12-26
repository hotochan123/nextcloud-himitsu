<?php

declare(strict_types=1);

namespace OCA\Himitsu\Listener;

use OCA\Himitsu\Service\AccountDeletionService;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\User\Events\BeforeUserDeletedEvent;
use OCP\User\Events\UserDeletedEvent;

/**
 * @template-implements IEventListener<BeforeUserDeletedEvent|UserDeletedEvent>
 */
class AccountDeletionListener implements IEventListener {
    public function __construct(
        private AccountDeletionService $accounts,
    ) {
    }

    public function handle(Event $event): void {
        if ($event instanceof BeforeUserDeletedEvent) {
            $this->accounts->beforeDeletion($event->getUser()->getUID());
        } elseif ($event instanceof UserDeletedEvent) {
            $this->accounts->afterDeletion($event->getUser()->getUID());
        }
    }
}
