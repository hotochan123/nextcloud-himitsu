<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\Entity;

/**
 * @method int getPollId()
 * @method void setPollId(int $pollId)
 * @method string getText()
 * @method void setText(string $text)
 * @method int getPosition()
 * @method void setPosition(int $position)
 */
class PollOption extends Entity implements \JsonSerializable {
    protected $pollId = 0;
    protected $text = '';
    protected $position = 0;

    public function __construct() {
        $this->addType('pollId', 'integer');
        $this->addType('position', 'integer');
    }

    public function jsonSerialize(): array {
        return [
            'id' => $this->getId(),
            'pollId' => $this->getPollId(),
            'text' => $this->getText(),
            'position' => $this->getPosition(),
        ];
    }
}
