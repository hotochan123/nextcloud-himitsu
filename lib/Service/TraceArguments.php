<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

/**
 * Runs code whose errors must not carry any argument values. Nextcloud logs an exception with the arguments
 * of every call on the way, next to the account of the request: for a vote that would be the voter together
 * with the ballot, also in the calls of Nextcloud, Doctrine and PDO, which #[\SensitiveParameter] on our own
 * methods cannot cover. PHP collects the arguments when an exception is created, so whatever is created
 * in here never has them, wherever it is caught or logged later. Class, message, file and line stay.
 */
final class TraceArguments {
    private const SETTING = 'zend.exception_ignore_args';

    /**
     * @template T
     * @param callable(): T $run
     * @return T
     */
    public static function without(callable $run): mixed {
        $before = ini_set(self::SETTING, '1');
        try {
            return $run();
        } finally {
            if ($before !== false) {
                ini_set(self::SETTING, $before);
            }
        }
    }
}
