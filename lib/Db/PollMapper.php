<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCA\Himitsu\Constants;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Db\MultipleObjectsReturnedException;
use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * @extends QBMapper<Poll>
 */
class PollMapper extends QBMapper {
    public function __construct(IDBConnection $db) {
        parent::__construct($db, 'himitsu_polls', Poll::class);
    }

    /**
     * @throws DoesNotExistException
     * @throws MultipleObjectsReturnedException
     */
    public function find(int $id): Poll {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));

        return $this->findEntity($qb);
    }

    /**
     * @return Poll[]
     */
    public function findAllVisibleTo(array $groupIds, array $circleIds, string $uid): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from($this->getTableName());

        $orX = $qb->expr()->orX();
        $orX->add($qb->expr()->eq('owner_uid', $qb->createNamedParameter($uid)));

        if (!empty($groupIds)) {
            $orX->add($qb->expr()->andX(
                $qb->expr()->eq('source_type', $qb->createNamedParameter('group')),
                $qb->expr()->in('source_id', $qb->createNamedParameter($groupIds, IQueryBuilder::PARAM_STR_ARRAY))
            ));
        }
        if (!empty($circleIds)) {
            $orX->add($qb->expr()->andX(
                $qb->expr()->eq('source_type', $qb->createNamedParameter('circle')),
                $qb->expr()->in('source_id', $qb->createNamedParameter($circleIds, IQueryBuilder::PARAM_STR_ARRAY))
            ));
        }

        $qb->andWhere($orX)->orderBy('created_at', 'DESC');

        return $this->findEntities($qb);
    }

    /**
     * Offene Abstimmungen mit erreichter Frist (closes_at <= $now).
     * @return Poll[]
     */
    public function findExpiredOpen(int $now): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from($this->getTableName())
            ->where($qb->expr()->eq('status', $qb->createNamedParameter(Constants::STATUS_OPEN)))
            ->andWhere($qb->expr()->isNotNull('closes_at'))
            ->andWhere($qb->expr()->lte('closes_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT)));

        return $this->findEntities($qb);
    }

    /**
     * Offene Abstimmungen, deren Frist zwischen jetzt und $until liegt und für
     * die noch keine Erinnerung versendet wurde.
     * @return Poll[]
     */
    public function findClosingSoon(int $now, int $until): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from($this->getTableName())
            ->where($qb->expr()->eq('status', $qb->createNamedParameter(Constants::STATUS_OPEN)))
            ->andWhere($qb->expr()->isNotNull('closes_at'))
            ->andWhere($qb->expr()->gt('closes_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->lte('closes_at', $qb->createNamedParameter($until, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('reminder_sent', $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT)));

        return $this->findEntities($qb);
    }
}
