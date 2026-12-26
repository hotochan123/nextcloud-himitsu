<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

/**
 * A ballot that does not fit its poll. Carries only the kind of fault, never the ballot itself,
 * so no message or log can repeat what someone voted.
 */
class InvalidBallotException extends \InvalidArgumentException {
    public const NONE_PICKED = 'none_picked';
    public const TOO_MANY = 'too_many';
    public const UNFIT = 'unfit';

    public function __construct(
        public readonly string $reason,
        public readonly int $max = 0,
    ) {
        parent::__construct('Invalid ballot: ' . $reason);
    }
}
