<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\Entity;

/**
 * @method string getTitle()
 * @method void setTitle(string $title)
 * @method string getDescription()
 * @method void setDescription(string $description)
 * @method string getMode()
 * @method void setMode(string $mode)
 * @method string getSourceType()
 * @method void setSourceType(string $sourceType)
 * @method string getSourceId()
 * @method void setSourceId(string $sourceId)
 * @method string getOwnerUid()
 * @method void setOwnerUid(string $ownerUid)
 * @method string getStatus()
 * @method void setStatus(string $status)
 * @method int getThresholdPercent()
 * @method void setThresholdPercent(int $thresholdPercent)
 * @method int getMaxSelections()
 * @method void setMaxSelections(int $maxSelections)
 * @method int getQuorumPercent()
 * @method void setQuorumPercent(int $quorumPercent)
 * @method int getReminderSent()
 * @method void setReminderSent(int $reminderSent)
 * @method int getHideResults()
 * @method void setHideResults(int $hideResults)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $createdAt)
 * @method int|null getClosesAt()
 * @method void setClosesAt(?int $closesAt)
 */
class Poll extends Entity implements \JsonSerializable {
    protected $title = '';
    protected $description = '';
    protected $mode = '';
    protected $sourceType = '';   // 'group' | 'circle'
    protected $sourceId = '';     // Gruppen-ID oder Circle-ID
    protected $ownerUid = '';
    protected $status = 'open';
    protected $thresholdPercent = 0; // z.B. max. erlaubter mittlerer Widerstand, o.ä. (modusabhängig)
    protected $maxSelections = 0;    // Mehrfachauswahl: max. gleichzeitig wählbare Optionen (0 = kein Limit)
    protected $quorumPercent = 0;    // Mindestbeteiligung in % (0 = keine)
    protected $reminderSent = 0;     // "läuft bald ab"-Erinnerung schon versendet? (0/1)
    protected $hideResults = 0;      // Ergebnisse bis zum Ende der Abstimmung verbergen? (0/1)
    protected $createdAt = 0;
    protected $closesAt = null;

    public function __construct() {
        $this->addType('thresholdPercent', 'integer');
        $this->addType('maxSelections', 'integer');
        $this->addType('quorumPercent', 'integer');
        $this->addType('reminderSent', 'integer');
        $this->addType('hideResults', 'integer');
        $this->addType('createdAt', 'integer');
        $this->addType('closesAt', 'integer');
    }

    public function jsonSerialize(): array {
        return [
            'id' => $this->getId(),
            'title' => $this->getTitle(),
            'description' => $this->getDescription(),
            'mode' => $this->getMode(),
            'sourceType' => $this->getSourceType(),
            'sourceId' => $this->getSourceId(),
            'status' => $this->getStatus(),
            'thresholdPercent' => $this->getThresholdPercent(),
            'maxSelections' => $this->getMaxSelections(),
            'quorumPercent' => $this->getQuorumPercent(),
            'hideResults' => $this->getHideResults() === 1,
            'createdAt' => $this->getCreatedAt(),
            'closesAt' => $this->getClosesAt(),
        ];
    }
}
