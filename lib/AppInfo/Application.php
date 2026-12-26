<?php

declare(strict_types=1);

namespace OCA\Himitsu\AppInfo;

use OCA\Himitsu\Listener\AccountDeletionListener;
use OCA\Himitsu\Notification\Notifier;
use OCA\Himitsu\Service\AccessService;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\INavigationManager;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\User\Events\BeforeUserDeletedEvent;
use OCP\User\Events\UserDeletedEvent;

class Application extends App implements IBootstrap {
    public const APP_ID = 'himitsu';

    public function __construct(array $urlParams = []) {
        parent::__construct(self::APP_ID, $urlParams);
    }

    public function register(IRegistrationContext $context): void {
        $context->registerNotifierService(Notifier::class);
        $context->registerEventListener(BeforeUserDeletedEvent::class, AccountDeletionListener::class);
        $context->registerEventListener(UserDeletedEvent::class, AccountDeletionListener::class);
    }

    public function boot(IBootContext $context): void {
        // Navigationseintrag dynamisch registrieren, damit er nur erscheint,
        // wenn der aktuelle Nutzer laut Admin-Einstellungen Zugriff hat.
        $context->injectFn(\Closure::fromCallable([$this, 'registerNavigation']));
    }

    private function registerNavigation(
        INavigationManager $navigationManager,
        IUserSession $userSession,
        AccessService $accessService,
        IURLGenerator $urlGenerator,
    ): void {
        $user = $userSession->getUser();
        if ($user === null || !$accessService->isUserAllowed($user)) {
            return;
        }
        $navigationManager->add(static function () use ($urlGenerator) {
            return [
                'id' => self::APP_ID,
                'order' => 10,
                'href' => $urlGenerator->linkToRoute('himitsu.page.index'),
                'icon' => $urlGenerator->imagePath(self::APP_ID, 'app.svg'),
                'name' => 'Himitsu',
            ];
        });
    }
}
