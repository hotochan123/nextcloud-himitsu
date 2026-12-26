<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\AppInfo\Application;
use OCP\IAppConfig;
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
 *
 * A user id can be given away again once its account is deleted. How often that happened to an account that had
 * voted is its generation, kept in the app config under a hash of the user id; it is part of the token, so the new
 * account's tokens match none of the old votes. Generation 0 (no entry) gives the token of before generations.
 */
class AnonymizationService {
    public function __construct(
        private ICrypto $crypto,
        private IAppConfig $appConfig,
    ) {
    }

    public function tokenFor(int $pollId, #[\SensitiveParameter] string $uid): string {
        // ICrypto::calculateHMAC nutzt intern das Nextcloud-Instanz-Secret aus config.php.
        // Achtung: calculateHMAC liefert auf neueren NC-Versionen ROHE Binaerdaten
        // (phpseclib Hash::hash()), nicht mehr Hex. Rohe NUL-Bytes lehnt PostgreSQL als
        // String-Parameter ab (SQLSTATE 22021). Daher hex-kodieren und auf 64 Zeichen
        // kuerzen, passend zur token_hash-Spalte (varchar 64).
        $generation = $this->generation($uid);
        // no user id holds a line break, so no other account can come to the same message
        return $this->hash($pollId . ':' . $uid . ($generation > 0 ? "\n" . $generation : ''));
    }

    /** From now on the user id stands for another person: its tokens differ from all given out before. */
    public function retire(#[\SensitiveParameter] string $uid): void {
        $this->appConfig->setValueInt(Application::APP_ID, $this->generationKey($uid), $this->generation($uid) + 1, lazy: true, sensitive: true);
    }

    private function generation(#[\SensitiveParameter] string $uid): int {
        return $this->appConfig->getValueInt(Application::APP_ID, $this->generationKey($uid), 0, lazy: true);
    }

    /** Never the user id itself: the entry outlives the account. */
    private function generationKey(#[\SensitiveParameter] string $uid): string {
        return 'generation_' . substr($this->hash('account:' . $uid), 0, 40);
    }

    private function hash(#[\SensitiveParameter] string $message): string {
        return substr(bin2hex($this->crypto->calculateHMAC($message)), 0, 64);
    }
}
