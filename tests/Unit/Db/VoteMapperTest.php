<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Db;

use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Db\VoteMapper;
use OCP\DB\Exception;
use OCP\DB\IResult;
use OCP\DB\QueryBuilder\IExpressionBuilder;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../stubs/Doctrine.php';

/**
 * Votes reveal neither when nor in which order they were cast (job 701): random ids, no timestamp.
 */
class VoteMapperTest extends TestCase {
    private function mapper(array $methods): VoteMapper&MockObject {
        return $this->getMockBuilder(VoteMapper::class)
            ->setConstructorArgs([$this->createMock(IDBConnection::class)])
            ->onlyMethods($methods)
            ->getMock();
    }

    private function vote(): Vote {
        $v = new Vote();
        $v->setPollId(5);
        $v->setTokenHash(str_repeat('a', 64));
        $v->setPayload('{"optionId":1}');
        return $v;
    }

    public function testRandomIdsLieAboveSequentialIdsAndStayExactInJavaScript(): void {
        $ids = [];
        for ($i = 0; $i < 200; $i++) {
            $id = VoteMapper::randomId();
            $this->assertGreaterThanOrEqual(2 ** 32, $id);
            $this->assertLessThan(2 ** 53, $id);
            $ids[$id] = true;
        }
        $this->assertCount(200, $ids, 'random ids repeat');
    }

    public function testInsertSetsARandomIdOnTheVote(): void {
        $mapper = $this->mapper(['insertUnlessExists', 'hasVoted']);
        $seen = [];
        $mapper->method('insertUnlessExists')->willReturnCallback(function (int $id, int $poll, string $token, string $payload) use (&$seen): bool {
            $this->assertSame([5, str_repeat('a', 64), '{"optionId":1}'], [$poll, $token, $payload]);
            $seen[] = $id;
            return true;
        });
        $a = $this->vote();
        $b = $this->vote();
        $this->assertTrue($mapper->insertWithRandomId($a));
        $this->assertTrue($mapper->insertWithRandomId($b));
        $this->assertGreaterThanOrEqual(VoteMapper::ID_MIN, $a->getId());
        $this->assertNotSame($a->getId(), $b->getId());
        $this->assertSame([$a->getId(), $b->getId()], $seen);
    }

    public function testIdClashDrawsANewId(): void {
        $mapper = $this->mapper(['insertUnlessExists', 'hasVoted']);
        $mapper->method('hasVoted')->willReturn(false);
        $tried = [];
        $mapper->method('insertUnlessExists')->willReturnCallback(function (int $id) use (&$tried): bool {
            $tried[] = $id;
            return count($tried) > 1;
        });
        $vote = $this->vote();
        $this->assertTrue($mapper->insertWithRandomId($vote));
        $this->assertCount(2, $tried);
        $this->assertNotSame($tried[0], $tried[1]);
        $this->assertSame($tried[1], $vote->getId());
    }

    public function testSameVoterTwiceAtOnceIsReportedWithoutRetry(): void {
        $mapper = $this->mapper(['insertUnlessExists', 'hasVoted']);
        $mapper->method('hasVoted')->willReturn(true);
        $mapper->expects($this->once())->method('insertUnlessExists')->willReturn(false);
        $this->assertFalse($mapper->insertWithRandomId($this->vote()));
    }

    /** A vote that was never stored is an error, not a success (INSERT IGNORE hides more than clashes). */
    public function testEndlessClashesGiveUpAfterFiveAttempts(): void {
        $mapper = $this->mapper(['insertUnlessExists', 'hasVoted']);
        $mapper->method('hasVoted')->willReturn(false);
        $mapper->expects($this->exactly(5))->method('insertUnlessExists')->willReturn(false);
        try {
            $mapper->insertWithRandomId($this->vote());
            $this->fail('expected an error');
        } catch (Exception $e) {
            $this->assertStringNotContainsString('optionId', $e->getMessage());
            $this->assertStringNotContainsString(str_repeat('a', 64), $e->getMessage());
        }
    }

    public function testOtherDatabaseErrorsAreNotRetried(): void {
        $mapper = $this->mapper(['insertUnlessExists', 'hasVoted']);
        $mapper->expects($this->once())->method('insertUnlessExists')->willThrowException(new Exception('gone'));
        $this->expectException(Exception::class);
        $mapper->insertWithRandomId($this->vote());
    }

    /**
     * A mapper on a fake database: the poll's rows as given, every INSERT recorded.
     *
     * @param array<int, array{id: int, token_hash: string, payload: string}> $rows
     * @param bool $migrated false = the schema before needs_shuffle: selecting it fails
     */
    private function shuffleDb(array $rows, array &$log, bool $failInsert = false, bool $migrated = true): IDBConnection {
        $db = $this->createMock(IDBConnection::class);
        $db->method('beginTransaction')->willReturnCallback(function () use (&$log) { $log[] = ['begin']; });
        $db->method('commit')->willReturnCallback(function () use (&$log) { $log[] = ['commit']; });
        $db->method('rollBack')->willReturnCallback(function () use (&$log) { $log[] = ['rollback']; });
        $db->method('insertIgnoreConflict')->willReturnCallback(function (string $table, array $values) use (&$log): int {
            $this->assertSame('*PREFIX*himitsu_votes', $table);
            $log[] = ['insert', $values];
            return 1;
        });
        $db->method('getQueryBuilder')->willReturnCallback(function () use ($rows, &$log, $failInsert, $migrated) {
            $qb = $this->createMock(IQueryBuilder::class);
            $expr = $this->createMock(IExpressionBuilder::class);
            $expr->method('eq')->willReturn('eq');
            $expr->method('in')->willReturnCallback(fn ($col, $param) => 'IN:' . json_encode($param));
            $qb->method('expr')->willReturn($expr);
            $qb->method('createNamedParameter')->willReturnCallback(fn ($v) => $v);
            foreach (['from', 'setMaxResults'] as $m) {
                $qb->method($m)->willReturnSelf();
            }
            $mode = null;
            $values = null;
            $qb->method('select')->willReturnCallback(function (...$cols) use ($qb, &$mode) {
                $mode = $cols === ['v.needs_shuffle'] ? 'probe' : 'select';
                return $qb;
            });
            $qb->method('delete')->willReturnCallback(function () use ($qb, &$mode) { $mode = 'delete'; return $qb; });
            $qb->method('insert')->willReturnCallback(function () use ($qb, &$mode) { $mode = 'insert'; return $qb; });
            $qb->method('where')->willReturnCallback(function ($w) use ($qb, &$values, &$mode) {
                if ($mode === 'delete') {
                    $values = json_decode(substr($w, 3), true);
                }
                return $qb;
            });
            $qb->method('values')->willReturnCallback(function (array $v) use ($qb, &$values) { $values = $v; return $qb; });
            $result = $this->createMock(IResult::class);
            $result->method('fetchAll')->willReturn($rows);
            $qb->method('executeQuery')->willReturnCallback(function () use ($result, &$mode, &$log, $migrated) {
                if ($mode === 'probe') {
                    $log[] = ['probe'];
                    if (!$migrated) {
                        throw new Exception('no such column: needs_shuffle');
                    }
                }
                return $result;
            });
            $qb->method('executeStatement')->willReturnCallback(function () use (&$mode, &$values, &$log, $failInsert) {
                if ($mode === 'insert' && $failInsert) {
                    throw new Exception('disk full');
                }
                $log[] = [$mode, $values];
                return 1;
            });
            return $qb;
        });
        return $db;
    }

    /** The database after the migration, and before it (app files newer than the schema). */
    public static function schemas(): array {
        return ['migrated' => [true, 'needs_shuffle'], 'not migrated yet' => [false, 'created_at']];
    }

    #[DataProvider('schemas')]
    public function testNewVoteIsMarkedAsWaitingInBothSchemas(bool $migrated, string $column): void {
        $log = [];
        $mapper = new VoteMapper($this->shuffleDb([], $log, false, $migrated));
        $mapper->insertWithRandomId($this->vote());
        $mapper->insertWithRandomId($this->vote());
        $this->assertSame(['probe', 'insert', 'insert'], array_column($log, 0), 'the column is looked up once');
        $values = $log[1][1];
        $this->assertSame(['id', 'poll_id', 'token_hash', 'payload', $column], array_keys($values));
        $this->assertSame(1, $values[$column], 'a mark, never a time');
    }

    #[DataProvider('schemas')]
    public function testReshuffleRewritesEveryVoteOnceInOneTransaction(bool $migrated, string $column): void {
        $rows = [];
        for ($i = 1; $i <= 30; $i++) {
            $rows[] = ['id' => $i, 'token_hash' => sprintf('%064d', $i), 'payload' => '{"optionId":' . $i . '}'];
        }
        $log = [];
        $mapper = new VoteMapper($this->shuffleDb($rows, $log, false, $migrated));
        $this->assertSame(30, $mapper->reshufflePoll(5));

        // PostgreSQL aborts a transaction in which a query failed
        $this->assertSame([['probe'], ['begin']], array_slice($log, 0, 2), 'the column is looked up before the transaction');
        $this->assertSame(['commit'], end($log));
        $deletes = array_values(array_filter($log, fn ($e) => $e[0] === 'delete'));
        $this->assertSame(range(1, 30), array_merge(...array_map(fn ($e) => $e[1], $deletes)), 'deletes exactly the rows read');
        $inserts = array_values(array_map(fn ($e) => $e[1], array_filter($log, fn ($e) => $e[0] === 'insert')));
        $this->assertCount(30, $inserts);
        $pairs = array_map(fn ($v) => $v['token_hash'] . '|' . $v['payload'], $inserts);
        $want = array_map(fn ($r) => $r['token_hash'] . '|' . $r['payload'], $rows);
        $this->assertNotSame($want, $pairs, 'written in arrival order (chance 1/30!)');
        sort($pairs);
        sort($want);
        $this->assertSame($want, $pairs, 'token and payload of each vote stay together');
        $ids = array_map(fn ($v) => $v['id'], $inserts);
        $this->assertCount(30, array_unique($ids));
        foreach ($inserts as $v) {
            $this->assertGreaterThanOrEqual(VoteMapper::ID_MIN, $v['id']);
            $this->assertSame(['id', 'poll_id', 'token_hash', 'payload', $column], array_keys($v));
            $this->assertSame(0, $v[$column]);
            $this->assertSame(5, $v['poll_id']);
        }
    }

    public function testReshuffleRollsBackOnError(): void {
        $log = [];
        $mapper = new VoteMapper($this->shuffleDb([['id' => 1, 'token_hash' => 'a', 'payload' => '{}']], $log, true));
        try {
            $mapper->reshufflePoll(5);
            $this->fail('expected the database error');
        } catch (Exception $e) {
            $this->assertSame(['rollback'], end($log));
            $this->assertNotContains(['commit'], $log);
        }
    }

    public function testShuffleGivesEveryOrder(): void {
        $seen = [];
        for ($i = 0; $i < 600; $i++) {
            $a = [1, 2, 3];
            VoteMapper::shuffle($a);
            $seen[implode('', $a)] = ($seen[implode('', $a)] ?? 0) + 1;
        }
        $this->assertCount(6, $seen, 'all six orders of three votes occur');
        foreach ($seen as $n) {
            $this->assertGreaterThan(40, $n);
        }
    }

    public function testJsonOfAVoteCarriesNeitherIdNorTime(): void {
        $v = $this->vote();
        $v->setId(VoteMapper::ID_MIN + 7);
        $json = $v->jsonSerialize();
        $this->assertArrayNotHasKey('id', $json);
        $this->assertArrayNotHasKey('createdAt', $json);
        $this->assertSame(['pollId' => 5, 'payload' => ['optionId' => 1]], $json);
    }
}
