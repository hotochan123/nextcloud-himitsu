<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * @extends QBMapper<PollOption>
 */
class PollOptionMapper extends QBMapper {
    public function __construct(IDBConnection $db) {
        parent::__construct($db, 'himitsu_options', PollOption::class);
    }

    /**
     * @return PollOption[]
     */
    public function findByPoll(int $pollId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)))
            ->orderBy('position', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Löscht alle Optionen einer Abstimmung (Cascade beim Poll-Löschen).
     */
    public function deleteByPoll(int $pollId): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }
}
