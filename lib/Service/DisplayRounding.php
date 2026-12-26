<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

/**
 * Rounding for display only. Decisions are made on whole counts; the number shown next to a decision must not
 * contradict it, so it gets more decimals when the usual rounding would move it across (or onto) the limit:
 * 31 of 47 is shown as 65.96 %, not 66 %, next to "minimum turnout 66 % not reached".
 */
final class DisplayRounding {
    /** Ends every search for more decimals; a double holds no more of a percentage or an average. */
    public const MAX_DIGITS = 12;

    /**
     * Does num/den, rounded to $digits decimals, stand on the same side of limitNum/limitDen as the exact value
     * (below, equal, above)? Whole numbers, both denominators > 0.
     */
    public static function keepsSide(int $num, int $den, int $limitNum, int $limitDen, int $digits): bool {
        $exact = $num * $limitDen <=> $limitNum * $den;
        return (round($num / $den, $digits) <=> round($limitNum / $limitDen, $digits)) === $exact;
    }
}
