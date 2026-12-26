<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCP\IConfig;
use OCP\IDateTimeZone;
use OCP\L10N\IFactory;

/**
 * A day as the page shows it to an account (shortDate() in src/format.js): numbers only, in the account's
 * region and time zone. For texts that go to other people than the one logged in; IL10N::l() keeps the
 * region of whoever asked first for a language.
 */
class ReaderDate {
    public function __construct(
        private IDateTimeZone $timeZone,
        private IConfig $config,
        private IFactory $l10nFactory,
    ) {
    }

    /** @param string $language of the text around the date; empty for a time that is not known */
    public function day(?int $timestamp, string $uid, string $language): string {
        if ($timestamp === null) {
            return '';
        }
        $day = (new \DateTimeImmutable('@' . $timestamp))->setTimezone($this->timeZone->getTimeZone($timestamp, $uid));
        if (class_exists(\IntlDatePatternGenerator::class)) {
            $locale = $this->region($uid, $language);
            $pattern = (new \IntlDatePatternGenerator($locale))->getBestPattern('yMd');
            $text = \IntlDateFormatter::formatObject($day, $pattern, $locale);
            if (is_string($text)) {
                return $text;
            }
        }
        // PHP's intl is only recommended by Nextcloud
        return $day->format(str_starts_with($language, 'de') ? 'j.n.Y' : 'n/j/Y');
    }

    /** The region Nextcloud gives the account's pages (IFactory::findLocale() does so only for the current account). */
    public function region(string $uid, string $language): string {
        foreach ([
            $this->config->getSystemValue('force_locale', ''),
            $this->config->getUserValue($uid, 'core', 'locale', ''),
            $this->config->getSystemValue('default_locale', ''),
            $language,
        ] as $locale) {
            if (is_string($locale) && $locale !== '' && $this->l10nFactory->localeExists($locale)) {
                return $locale;
            }
        }
        return 'en_US';
    }
}
