<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit;

use OCP\IL10N;

/**
 * IL10N without a server: English (no table), German (the table of l10n/de.json, "Deutsch (Du)") or formal
 * German (l10n/de_DE.json, "Deutsch (Förmlich: Sie)"), replacing
 * placeholders the way Nextcloud's L10NString does (%n first, then vsprintf).
 */
class FakeL10n implements IL10N {
    /** @param array<string, string|string[]> $table */
    public function __construct(
        private array $table = [],
        private string $language = 'en',
    ) {
    }

    public static function english(): self {
        return new self();
    }

    public static function german(): self {
        return self::fromFile('de');
    }

    public static function germanFormal(): self {
        return self::fromFile('de_DE');
    }

    private static function fromFile(string $language): self {
        $bundle = json_decode((string)file_get_contents(__DIR__ . '/../../l10n/' . $language . '.json'), true, 512, JSON_THROW_ON_ERROR);
        return new self($bundle['translations'], $language);
    }

    public function t(string $text, $parameters = []): string {
        $translated = $this->table[$text] ?? $text;
        return $this->format(is_string($translated) ? $translated : $text, (array)$parameters, null);
    }

    public function n(string $text_singular, string $text_plural, int $count, array $parameters = []): string {
        $forms = $this->table['_' . $text_singular . '_::_' . $text_plural . '_'] ?? [$text_singular, $text_plural];
        return $this->format($count === 1 ? $forms[0] : $forms[1], $parameters, $count);
    }

    private function format(string $text, array $parameters, ?int $count): string {
        if ($count !== null) {
            $text = str_replace('%n', (string)$count, $text);
        }
        return vsprintf($text, $parameters);
    }

    public function l(string $type, $data, array $options = []) {
        return (string)$data;
    }

    public function getLanguageCode(): string {
        return $this->language;
    }

    public function getLocaleCode(): string {
        return $this->language;
    }
}
