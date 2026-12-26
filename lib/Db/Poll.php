<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCA\Himitsu\Constants;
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
 * @method int|null getClosedAt()
 * @method void setClosedAt(?int $closedAt)
 * @method int|null getEligibleAtClose()
 * @method void setEligibleAtClose(?int $eligibleAtClose)
 */
class Poll extends Entity implements \JsonSerializable {
    /** owner_uid once the creator's account is deleted. */
    public const NO_OWNER = '';
    /**
     * The same, and the deletion ended the poll before its time, which its voters are told. A value of owner_uid, so
     * it needs no column and goes with the poll; Nextcloud allows no colon in a user id.
     */
    public const NO_OWNER_ENDED = ':ended-with-account';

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
    protected $hideResults = 0;      // ungenutzt (Ergebnisse gibt es immer erst nach dem Ende); bleibt, solange die Tabelle die Spalte hat
    protected $createdAt = 0;
    protected $closesAt = null;        // planned deadline
    protected $closedAt = null;        // when it closed; null = open, or closed before this was stored
    protected $eligibleAtClose = null; // eligible voters when it closed; null = not known

    public function __construct() {
        $this->addType('thresholdPercent', 'integer');
        $this->addType('maxSelections', 'integer');
        $this->addType('quorumPercent', 'integer');
        $this->addType('reminderSent', 'integer');
        $this->addType('hideResults', 'integer');
        $this->addType('createdAt', 'integer');
        $this->addType('closesAt', 'integer');
        $this->addType('closedAt', 'integer');
        $this->addType('eligibleAtClose', 'integer');
    }

    /**
     * Closed by hand or by the background job, or past its deadline: the deadline holds from its first
     * second on, however late the job runs. The one rule for whether a poll takes votes and shows its results.
     */
    public function isClosed(): bool {
        return $this->getStatus() === Constants::STATUS_CLOSED || $this->isPastDeadline();
    }

    /** Whether the account created this poll. Nobody did once the creator's account is deleted. */
    public function isOwnedBy(string $uid): bool {
        return !$this->hasLostOwner() && $this->getOwnerUid() === $uid;
    }

    /** Whether the creator's account was deleted and Himitsu took note of it. */
    public function hasLostOwner(): bool {
        return in_array($this->getOwnerUid(), [self::NO_OWNER, self::NO_OWNER_ENDED], true);
    }

    /** When it closed, the deadline while the background job has not recorded it yet; null = open, or not known. */
    public function closingTime(): ?int {
        return $this->getStatus() === Constants::STATUS_CLOSED
            ? $this->getClosedAt()
            : ($this->isPastDeadline() ? $this->getClosesAt() : null);
    }

    private function isPastDeadline(): bool {
        $deadline = $this->getClosesAt();
        return $deadline !== null && $deadline > 0 && $deadline <= time();
    }

    public function jsonSerialize(): array {
        return [
            'id' => $this->getId(),
            'title' => $this->getTitle(),
            'description' => $this->getDescription(),
            'mode' => $this->getMode(),
            'sourceType' => $this->getSourceType(),
            'sourceId' => $this->getSourceId(),
            'status' => $this->isClosed() ? Constants::STATUS_CLOSED : $this->getStatus(),
            'thresholdPercent' => $this->getThresholdPercent(),
            'maxSelections' => $this->getMaxSelections(),
            'quorumPercent' => $this->getQuorumPercent(),
            'createdAt' => $this->getCreatedAt(),
            'closesAt' => $this->getClosesAt(),
            'closedAt' => $this->closingTime(),
            'endedWithAccount' => $this->getOwnerUid() === self::NO_OWNER_ENDED,
        ];
    }
}
