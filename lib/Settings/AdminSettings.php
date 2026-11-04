<?php

declare(strict_types=1);

namespace OCA\Himitsu\Settings;

use OCA\Himitsu\AppInfo\Application;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\Settings\ISettings;
use OCP\Util;

/**
 * Admin-Einstellungen von Himitsu — landet unter
 * Verwaltung -> Zusätzliche Einstellungen ("additional"-Section).
 */
class AdminSettings implements ISettings {
    public function getForm(): TemplateResponse {
        Util::addScript(Application::APP_ID, 'himitsu-admin');
        return new TemplateResponse(Application::APP_ID, 'admin-settings');
    }

    public function getSection(): string {
        return 'additional';
    }

    public function getPriority(): int {
        return 50;
    }
}
