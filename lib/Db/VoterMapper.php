<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * @extends QBMapper<Voter>
 */
class VoterMapper extends QBMapper {
    public function __construct(IDBConnection $db) {
        parent::__construct($db, 'himitsu_voters', Voter::class);
    }

    /**
     * @return Voter[]
     */
    public function findByPoll(int $pollId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)))
            ->orderBy('id', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Ids of the polls whose list names one of the groups, one of the Circles or the account.
     *
     * @param string[] $groupIds
     * @param string[] $circleIds
     * @return int[]
     */
    public function findPollIdsFor(array $groupIds, array $circleIds, string $uid): array {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('poll_id')->from($this->getTableName());

        $orX = $qb->expr()->orX();
        $orX->add($qb->expr()->andX(
            $qb->expr()->eq('type', $qb->createNamedParameter('user')),
            $qb->expr()->eq('ref_id', $qb->createNamedParameter($uid))
        ));
        foreach (array_chunk($groupIds, 500) as $chunk) {
            $orX->add($qb->expr()->andX(
                $qb->expr()->eq('type', $qb->createNamedParameter('group')),
                $qb->expr()->in('ref_id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_STR_ARRAY))
            ));
        }
        foreach (array_chunk($circleIds, 500) as $chunk) {
            $orX->add($qb->expr()->andX(
                $qb->expr()->eq('type', $qb->createNamedParameter('circle')),
                $qb->expr()->in('ref_id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_STR_ARRAY))
            ));
        }
        $qb->where($orX);

        $result = $qb->executeQuery();
        $ids = [];
        while (($row = $result->fetch()) !== false) {
            $ids[] = (int)$row['poll_id'];
        }
        $result->closeCursor();
        return $ids;
    }

    /**
     * Ids of all polls that have at least one entry.
     *
     * @return int[]
     */
    public function findPollIdsWithEntries(): array {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('poll_id')->from($this->getTableName());
        $result = $qb->executeQuery();
        $ids = [];
        while (($row = $result->fetch()) !== false) {
            $ids[] = (int)$row['poll_id'];
        }
        $result->closeCursor();
        return $ids;
    }

    /** Takes a single account out of every voter list (groups and Circles lose their members by themselves). */
    public function deleteAccount(string $uid): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('type', $qb->createNamedParameter('user')))
            ->andWhere($qb->expr()->eq('ref_id', $qb->createNamedParameter($uid)))
            ->executeStatement();
    }

    public function deleteByPoll(int $pollId): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }
}
