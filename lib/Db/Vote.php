<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\Entity;

/**
 * IMPORTANT: this entity holds NO user id, on purpose.
 * Who may vote is decided only at the time of voting, from the voter list of the poll
 * (see VoterService::isEligible()).
 * The tokenHash prevents voting twice, but cannot be traced back to a user without the
 * secret of the server.
 *
 * Nor does a vote tell when or in which order it was cast: it has no time, its id is random,
 * and the background job rewrites the votes of every poll in random order
 * (VoteMapper::reshufflePoll), so the physical place of the rows tells nothing either.
 *
 * @method int getPollId()
 * @method void setPollId(int $pollId)
 * @method string getTokenHash()
 * @method void setTokenHash(string $tokenHash)
 * @method string getPayload()
 * @method void setPayload(string $payload)
 */
class Vote extends Entity implements \JsonSerializable {
    protected $pollId = 0;
    protected $tokenHash = '';
    protected $payload = '';   // JSON, its structure depends on the voting method

    public function __construct() {
        $this->addType('pollId', 'integer');
    }

    public function jsonSerialize(): array {
        return [
            'pollId' => $this->getPollId(),
            'payload' => json_decode($this->getPayload(), true),
        ];
    }
}
