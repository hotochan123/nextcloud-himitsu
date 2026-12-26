<?php

declare(strict_types=1);

namespace OCA\Himitsu\Db;

use OCP\AppFramework\Db\QBMapper;
use OCP\DB\Exception;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * @extends QBMapper<Vote>
 */
class VoteMapper extends QBMapper {
    public const ID_MIN = 4294967296;        // 2^32
    public const ID_MAX = 9007199254740991;  // 2^53 - 1
    private const MAX_ATTEMPTS = 5;

    /** Values of the shuffle mark (see markColumn()): waiting for the next shuffle, or done. */
    public const PENDING = 1;
    public const SHUFFLED = 0;

    private ?string $markColumn = null;

    public function __construct(IDBConnection $db) {
        parent::__construct($db, 'himitsu_votes', Vote::class);
    }

    /**
     * @return Vote[]
     */
    public function findByPoll(int $pollId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('id', 'poll_id', 'token_hash', 'payload')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)));

        return $this->findEntities($qb);
    }

    public function countByPoll(int $pollId): int {
        $qb = $this->db->getQueryBuilder();
        $qb->select($qb->func()->count('*', 'c'))
            ->from($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)));
        $result = $qb->executeQuery();
        $count = (int)$result->fetchOne();
        $result->closeCursor();
        return $count;
    }

    public function hasVoted(int $pollId, #[\SensitiveParameter] string $tokenHash): bool {
        $qb = $this->db->getQueryBuilder();
        $qb->select('id')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('token_hash', $qb->createNamedParameter($tokenHash)));
        $result = $qb->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();
        return $row !== false;
    }

    /**
     * @return int[] ids of all polls with at least one vote
     */
    public function findPollIdsWithVotes(): array {
        $qb = $this->db->getQueryBuilder();
        $result = $qb->selectDistinct('poll_id')->from($this->getTableName())->executeQuery();
        $ids = [];
        while (($id = $result->fetchOne()) !== false) {
            $ids[] = (int)$id;
        }
        $result->closeCursor();
        return $ids;
    }

    /**
     * Whether one of the votes carries its poll's token.
     *
     * @param array<int, string> $tokens token by poll id
     */
    public function holdsAnyOf(#[\SensitiveParameter] array $tokens): bool {
        foreach (array_chunk($tokens, 500, true) as $chunk) {
            $qb = $this->db->getQueryBuilder();
            // every token belongs to one poll only; the poll ids let the unique index (poll, token) serve the query
            $result = $qb->select('id')->from($this->getTableName())
                ->where($qb->expr()->in('poll_id', $qb->createNamedParameter(array_keys($chunk), IQueryBuilder::PARAM_INT_ARRAY)))
                ->andWhere($qb->expr()->in('token_hash', $qb->createNamedParameter(array_values($chunk), IQueryBuilder::PARAM_STR_ARRAY)))
                ->setMaxResults(1)
                ->executeQuery();
            $found = $result->fetchOne() !== false;
            $result->closeCursor();
            if ($found) {
                return true;
            }
        }
        return false;
    }

    /**
     * The column that says whether a vote still waits for the shuffle: needs_shuffle. App files newer
     * than the schema (the migration runs only with the next version) still find created_at, which holds
     * the same mark there, never a time. Asked of the table itself, once per instance, and never inside
     * a transaction: on PostgreSQL the failed query would abort it. The table alias is needed: SQLite
     * reads an unknown quoted name without one as a string, and the query would not fail.
     */
    private function markColumn(): string {
        if ($this->markColumn === null) {
            try {
                $qb = $this->db->getQueryBuilder();
                $qb->select('v.needs_shuffle')->from($this->getTableName(), 'v')->setMaxResults(1);
                $qb->executeQuery()->closeCursor();
                $this->markColumn = 'needs_shuffle';
            } catch (Exception) {
                $this->markColumn = 'created_at';
            }
        }
        return $this->markColumn;
    }

    /**
     * Stores a new vote, waiting for the shuffle, unless its id or its (poll, token) exists already. Such a
     * clash is no error here: Nextcloud's database layer can log every failed query itself, with its values
     * and the account of the request, before any code of the app could step in.
     *
     * @return bool whether the vote was stored
     * @throws Exception
     */
    protected function insertUnlessExists(int $id, int $pollId, #[\SensitiveParameter] string $tokenHash, #[\SensitiveParameter] string $payload): bool {
        return $this->db->insertIgnoreConflict('*PREFIX*' . $this->getTableName(), [
            'id' => $id,
            'poll_id' => $pollId,
            'token_hash' => $tokenHash,
            'payload' => $payload,
            $this->markColumn() => self::PENDING,
        ]) === 1;
    }

    /**
     * @throws Exception
     */
    protected function insertRow(int $id, int $pollId, #[\SensitiveParameter] string $tokenHash, #[\SensitiveParameter] string $payload, int $mark): void {
        $markColumn = $this->markColumn();
        $qb = $this->db->getQueryBuilder();
        $qb->insert($this->getTableName())->values([
            'id' => $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT),
            'poll_id' => $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT),
            'token_hash' => $qb->createNamedParameter($tokenHash),
            'payload' => $qb->createNamedParameter($payload),
            $markColumn => $qb->createNamedParameter($mark, IQueryBuilder::PARAM_INT),
        ]);
        $qb->executeStatement();
    }

    /**
     * Inserts a vote under a random id instead of the next sequential one, marked as
     * waiting for the next shuffle. On a clash with an existing id it draws again.
     *
     * @return bool false when this person's vote is stored already (voting twice at the same moment)
     * @throws Exception
     */
    public function insertWithRandomId(#[\SensitiveParameter] Vote $vote): bool {
        for ($attempt = 1; $attempt <= self::MAX_ATTEMPTS; $attempt++) {
            $vote->setId(self::randomId());
            if ($this->insertUnlessExists($vote->getId(), $vote->getPollId(), $vote->getTokenHash(), $vote->getPayload())) {
                return true;
            }
            if ($this->hasVoted($vote->getPollId(), $vote->getTokenHash())) {
                return false;
            }
        }
        throw new Exception('Himitsu: the vote could not be stored');
    }

    /**
     * Ids of polls with votes that still show something of their arrival: new votes and,
     * after an update, all votes stored before it.
     *
     * @return int[]
     */
    public function findPollsToShuffle(int $limit): array {
        $qb = $this->db->getQueryBuilder();
        $qb->selectDistinct('poll_id')
            ->from($this->getTableName())
            ->where($qb->expr()->neq($this->markColumn(), $qb->createNamedParameter(self::SHUFFLED, IQueryBuilder::PARAM_INT)))
            ->setMaxResults($limit);
        $result = $qb->executeQuery();
        $ids = [];
        while (($id = $result->fetchOne()) !== false) {
            $ids[] = (int)$id;
        }
        $result->closeCursor();
        return $ids;
    }

    /**
     * Rewrites all votes of a poll in random order, each under a new random id and
     * marked as shuffled, so neither the id nor the physical position of a row
     * (PostgreSQL keeps rows in the order they were written, also in pg_dump) shows when
     * or in which order the votes arrived. Token and payload of each row stay together;
     * the row count stays the same. One transaction: on any error nothing changes and the
     * next run tries again. Only the rows read here are deleted, so a vote arriving
     * meanwhile is kept (and shuffled next time). Returns the number of votes rewritten.
     *
     * @throws Exception
     */
    public function reshufflePoll(int $pollId): int {
        $this->markColumn(); // before the transaction, see there
        $this->db->beginTransaction();
        try {
            $qb = $this->db->getQueryBuilder();
            $qb->select('id', 'token_hash', 'payload')
                ->from($this->getTableName())
                ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)));
            $result = $qb->executeQuery();
            $rows = $result->fetchAll();
            $result->closeCursor();

            foreach (array_chunk(array_map(fn ($r) => (int)$r['id'], $rows), 500) as $chunk) {
                $del = $this->db->getQueryBuilder();
                $del->delete($this->getTableName())
                    ->where($del->expr()->in('id', $del->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)));
                $del->executeStatement();
            }

            self::shuffle($rows);
            $used = [];
            foreach ($rows as $row) {
                do {
                    $id = self::randomId();
                } while (isset($used[$id]));
                $used[$id] = true;
                $this->insertRow($id, $pollId, (string)$row['token_hash'], (string)$row['payload'], self::SHUFFLED);
            }
            $this->db->commit();
            return count($rows);
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /**
     * Fisher–Yates with random_int (PHP's shuffle() uses a non-cryptographic generator).
     */
    public static function shuffle(array &$items): void {
        for ($i = count($items) - 1; $i > 0; $i--) {
            $j = random_int(0, $i);
            [$items[$i], $items[$j]] = [$items[$j], $items[$i]];
        }
    }

    /**
     * A random vote id in [2^32, 2^53): far above any sequential id of older rows and
     * still exact in JavaScript.
     */
    public static function randomId(): int {
        return random_int(self::ID_MIN, self::ID_MAX);
    }

    /**
     * Löscht alle Stimmen einer Abstimmung (Cascade beim Poll-Löschen).
     */
    public function deleteByPoll(int $pollId): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }
}
