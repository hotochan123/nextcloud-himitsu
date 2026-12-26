<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\Entity;

/**
 * One entry of a poll's list of eligible voters: a group, a Circle or a single account.
 * Groups and Circles are resolved to their members live; a single account is fixed.
 * This table says who MAY vote, never who voted (see Vote.php).
 *
 * @method int getPollId()
 * @method void setPollId(int $pollId)
 * @method string getType()
 * @method void setType(string $type)
 * @method string getRefId()
 * @method void setRefId(string $refId)
 * @method string getLabel()
 * @method void setLabel(string $label)
 */
class Voter extends Entity implements \JsonSerializable {
    protected $pollId = 0;
    protected $type = '';    // 'group' | 'circle' | 'user'
    protected $refId = '';   // group id, Circle single id or uid
    protected $label = '';   // display name when the poll was created

    public function __construct() {
        $this->addType('pollId', 'integer');
    }

    public function jsonSerialize(): array {
        return [
            'type' => $this->getType(),
            'id' => $this->getRefId(),
            'label' => $this->getLabel(),
        ];
    }
}
