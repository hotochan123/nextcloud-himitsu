<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\Entity;

/**
 * WICHTIG: Diese Entity speichert absichtlich KEINE Nutzer-ID.
 * Die Zuordnung "wer darf abstimmen" läuft ausschließlich zur Abstimmzeit
 * über die Gruppen-/Circle-Mitgliedschaft (siehe PollService::isEligible()).
 * Der tokenHash verhindert Mehrfachabstimmung, lässt sich aber ohne das
 * serverseitige App-Secret nicht auf einen Nutzer zurückrechnen.
 *
 * @method int getPollId()
 * @method void setPollId(int $pollId)
 * @method string getTokenHash()
 * @method void setTokenHash(string $tokenHash)
 * @method string getPayload()
 * @method void setPayload(string $payload)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $createdAt)
 */
class Vote extends Entity implements \JsonSerializable {
    protected $pollId = 0;
    protected $tokenHash = '';
    protected $payload = '';   // JSON, Struktur abhängig vom Poll-Modus
    protected $createdAt = 0;

    public function __construct() {
        $this->addType('pollId', 'integer');
        $this->addType('createdAt', 'integer');
    }

    public function jsonSerialize(): array {
        return [
            'id' => $this->getId(),
            'pollId' => $this->getPollId(),
            'payload' => json_decode($this->getPayload(), true),
            'createdAt' => $this->getCreatedAt(),
        ];
    }
}
