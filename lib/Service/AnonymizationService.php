<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCP\Security\ICrypto;

/**
 * Erzeugt einen deterministischen, aber nicht umkehrbaren Token pro (Poll, Nutzer).
 *
 * Deterministisch = derselbe Nutzer bekommt für denselben Poll immer denselben
 * Hash -> darüber lässt sich Mehrfachabstimmung per DB-Unique-Constraint verhindern.
 *
 * Nicht umkehrbar = ohne das serverseitige Nextcloud-Secret (ICrypto-Schlüssel)
 * kann aus dem Hash nicht auf die Nutzer-ID zurückgerechnet werden. Das Secret
 * wird nirgends zusammen mit den Stimmen gespeichert.
 */
class AnonymizationService {
    public function __construct(
        private ICrypto $crypto,
    ) {
    }

    public function tokenFor(int $pollId, string $uid): string {
        // ICrypto::calculateHMAC nutzt intern das Nextcloud-Instanz-Secret aus config.php.
        // Achtung: calculateHMAC liefert auf neueren NC-Versionen ROHE Binaerdaten
        // (phpseclib Hash::hash()), nicht mehr Hex. Rohe NUL-Bytes lehnt PostgreSQL als
        // String-Parameter ab (SQLSTATE 22021). Daher hex-kodieren und auf 64 Zeichen
        // kuerzen, passend zur token_hash-Spalte (varchar 64).
        return substr(bin2hex($this->crypto->calculateHMAC($pollId . ':' . $uid)), 0, 64);
    }
}
