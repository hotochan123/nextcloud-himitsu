<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

/**
 * The one order of names in lists to pick from: by the name shown, small and capital letters alike, Ä, Ö, Ü as A, O, U.
 */
final class NameOrder {
    /**
     * Entries with the same name are sorted by id, so that the order is the same every time.
     *
     * @template T of array{id: string, label: string}
     * @param array<T> $entries
     * @return list<T>
     */
    public static function sort(array $entries): array {
        $byName = self::comparison();
        usort($entries, fn (array $a, array $b) => $byName($a['label'], $b['label']) ?: strcmp($a['id'], $b['id']));
        return $entries;
    }

    /** @return callable(string, string): int */
    private static function comparison(): callable {
        if (class_exists(\Collator::class)) {
            $collator = new \Collator('de');
            $collator->setStrength(\Collator::PRIMARY); // else Meyer and meyer would never be equal
            return fn (string $a, string $b): int => (int)$collator->compare($a, $b);
        }
        // Nextcloud only recommends the PHP module intl
        $plain = fn (string $name): string => strtr(mb_strtolower($name), ['ä' => 'a', 'ö' => 'o', 'ü' => 'u', 'ß' => 'ss']);
        return fn (string $a, string $b): int => strcmp($plain($a), $plain($b));
    }
}
