<?php

declare(strict_types=1);

namespace OCA\Himitsu\Controller;

use OCA\Himitsu\AppInfo\Application;
use OCA\Himitsu\Service\AccessService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\DataResponse;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IUserManager;

/**
 * Admin-API für die Zugriffsverwaltung.
 *
 * KEINE #[NoAdminRequired]-Attribute -> das App-Framework lässt diese Endpunkte
 * nur für Administratoren zu.
 */
class AdminApiController extends Controller {
    public function __construct(
        IRequest $request,
        private AccessService $accessService,
        private IGroupManager $groupManager,
        private IUserManager $userManager,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    public function getSettings(): DataResponse {
        return new DataResponse([
            'restricted' => $this->accessService->isRestricted(),
            'allowedGroups' => array_map([$this, 'groupLabel'], $this->accessService->getAllowedGroups()),
            'allowedUsers' => array_map([$this, 'userLabel'], $this->accessService->getAllowedUsers()),
            // Alle Gruppen zur Auswahl (Instanzen haben i.d.R. überschaubar viele).
            'groups' => array_values(array_map(
                fn ($g) => ['id' => $g->getGID(), 'label' => $g->getDisplayName()],
                $this->groupManager->search('')
            )),
        ]);
    }

    /**
     * @param string[] $groups
     * @param string[] $users
     */
    public function saveSettings(bool $restricted = false, array $groups = [], array $users = []): DataResponse {
        $this->accessService->setRestricted($restricted);
        $this->accessService->setAllowedGroups($groups);
        $this->accessService->setAllowedUsers($users);
        return new DataResponse(['success' => true]);
    }

    /**
     * Autocomplete für den Einzelbenutzer-Picker (nicht alle Nutzer dumpen).
     */
    public function searchUsers(string $search = ''): DataResponse {
        $users = $this->userManager->search($search, 25);
        return new DataResponse(array_values(array_map(
            fn ($u) => ['id' => $u->getUID(), 'label' => $u->getDisplayName()],
            $users
        )));
    }

    /** @return array{id: string, label: string} */
    private function groupLabel(string $gid): array {
        $group = $this->groupManager->get($gid);
        return ['id' => $gid, 'label' => $group !== null ? $group->getDisplayName() : $gid];
    }

    /** @return array{id: string, label: string} */
    private function userLabel(string $uid): array {
        $user = $this->userManager->get($uid);
        return ['id' => $uid, 'label' => $user !== null ? $user->getDisplayName() : $uid];
    }
}
