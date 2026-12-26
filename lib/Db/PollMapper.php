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
     * Polls the account created or may vote in: own polls, the polls whose voter list names
     * the account, one of its groups or Circles ($listedPollIds, from VoterMapper), and polls
     * of before the voter list (source_type/source_id) as a fallback.
     *
     * @param int[] $listedPollIds
     * @return Poll[]
     */
    public function findAllVisibleTo(array $groupIds, array $circleIds, string $uid, array $listedPollIds = []): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from($this->getTableName());

        $orX = $qb->expr()->orX();
        $orX->add($qb->expr()->eq('owner_uid', $qb->createNamedParameter($uid)));

        foreach (array_chunk(array_values(array_unique($listedPollIds)), 500) as $chunk) {
            $orX->add($qb->expr()->in('id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)));
        }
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
     * @return Poll[]
     */
    public function findAll(): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from($this->getTableName())->orderBy('id', 'ASC');
        return $this->findEntities($qb);
    }

    /**
     * Closes an open poll and stores with it, in the same statement, when it closed and how many
     * eligible voters it had. A poll that is closed already keeps what it has.
     *
     * @param int|null $eligible null = the number could not be found out
     * @return bool whether this call closed the poll
     */
    public function markClosed(int $id, int $closedAt, ?int $eligible): bool {
        // App files newer than the schema (the migration runs only with the next version): the poll still
        // closes, and shows like one closed before the two columns existed. Read from the row, because
        // Nextcloud does not name a missing column as such an error on SQLite.
        $qb = $this->db->getQueryBuilder();
        $result = $qb->select('*')->from($this->getTableName())
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
            ->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();
        $facts = is_array($row) && array_key_exists('closed_at', $row)
            ? ['closed_at' => $closedAt, 'eligible_at_close' => $eligible]
            : [];

        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('status', $qb->createNamedParameter(Constants::STATUS_CLOSED))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('status', $qb->createNamedParameter(Constants::STATUS_OPEN)));
        foreach ($facts as $column => $value) {
            $qb->set($column, $qb->createNamedParameter($value, $value === null ? IQueryBuilder::PARAM_NULL : IQueryBuilder::PARAM_INT));
        }
        return $qb->executeStatement() > 0;
    }

    /**
     * Keeps the number of eligible voters of a poll whose deadline has passed but that the background job has
     * not closed yet. The first number stays.
     */
    public function keepEligible(int $id, int $eligible): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('eligible_at_close', $qb->createNamedParameter($eligible, IQueryBuilder::PARAM_INT))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->isNull('eligible_at_close'))
            ->executeStatement();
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
     * Polls of the account that are not recorded as closed (also those past their deadline).
     * @return Poll[]
     */
    public function findOpenByOwner(string $uid): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from($this->getTableName())
            ->where($qb->expr()->eq('owner_uid', $qb->createNamedParameter($uid)))
            ->andWhere($qb->expr()->eq('status', $qb->createNamedParameter(Constants::STATUS_OPEN)));

        return $this->findEntities($qb);
    }

    /** The poll has no creator any more, and ended because of that (see Poll::NO_OWNER_ENDED). */
    public function markEndedWithAccount(int $id): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('owner_uid', $qb->createNamedParameter(Poll::NO_OWNER_ENDED))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
            ->executeStatement();
    }

    /** The polls of a deleted account have no creator any more: an empty owner_uid, which no account can have. */
    public function clearOwner(string $uid): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('owner_uid', $qb->createNamedParameter(Poll::NO_OWNER))
            ->where($qb->expr()->eq('owner_uid', $qb->createNamedParameter($uid)))
            ->executeStatement();
    }

    /**
     * @return string[] every distinct owner_uid, with the values for polls without a creator (Poll::NO_OWNER…)
     */
    public function findOwners(): array {
        $qb = $this->db->getQueryBuilder();
        $result = $qb->selectDistinct('owner_uid')->from($this->getTableName())->executeQuery();
        $owners = [];
        while (($row = $result->fetch()) !== false) {
            $owners[] = (string)$row['owner_uid'];
        }
        $result->closeCursor();
        return $owners;
    }

    /**
     * @param string[] $uids
     * @return Poll[]
     */
    public function findByOwners(array $uids): array {
        $polls = [];
        foreach (array_chunk($uids, 500) as $chunk) {
            $qb = $this->db->getQueryBuilder();
            $qb->select('*')->from($this->getTableName())
                ->where($qb->expr()->in('owner_uid', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_STR_ARRAY)));
            array_push($polls, ...$this->findEntities($qb));
        }
        return $polls;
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
