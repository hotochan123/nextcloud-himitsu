<?php

declare(strict_types=1);

namespace OCA\Himitsu\Controller;

use OCA\Himitsu\AppInfo\Application;
use OCA\Himitsu\Service\AccessService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IUserSession;

class PageController extends Controller {
    public function __construct(
        IRequest $request,
        private IUserSession $userSession,
        private AccessService $accessService,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    /**
     * @NoAdminRequired
     * @NoCSRFRequired
     */
    public function index(): TemplateResponse {
        if (!$this->accessService->isUserAllowed($this->userSession->getUser())) {
            return new TemplateResponse(
                Application::APP_ID,
                'noaccess',
                [],
                TemplateResponse::RENDER_AS_USER
            );
        }

        $response = new TemplateResponse(Application::APP_ID, 'index');
        // Die Standard-CSP von Nextcloud genügt — die App kommuniziert nur
        // same-origin (eigene API). Kein Wildcard-connect-src nötig.
        $response->setContentSecurityPolicy(new ContentSecurityPolicy());
        return $response;
    }
}
