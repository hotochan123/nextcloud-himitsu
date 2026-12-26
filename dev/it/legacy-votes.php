<?php
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Votes as older Himitsu versions stored them, run inside the Nextcloud container from /var/www/html:
//   php -- seed <poll id>   inserts 40 votes one after the other under small sequential ids, prints "LEGACY seeded 40"
//   php -- check            prints "LEGACY ok" when all 40 are still there with their payloads, marked as
//                           shuffled, an id >= 2^32, and neither the ids nor the order a plain SELECT returns
//                           (the physical order, the order of pg_dump) follow the order of arrival any more
//   php -- old              the whole table as a version before 0.7.0 left it: created_at (BIGINT, NOT NULL, no
//                           default) instead of needs_shuffle, holding real times of casting, sequential ids, rows
//                           in the order of arrival, the migration not recorded as run; prints "LEGACY old <rows>"
//   php -- state            prints "LEGACY state <columns> unique=<index holds> rows=<n> zero=<n> one=<n> other=<n>
//                           digest=<hash>": how often the mark is 0, 1 or anything else (a time), and a hash over
//                           poll, token and payload of all votes that does not depend on their order
declare(strict_types=1);

require_once '/var/www/html/lib/base.php';

use OCP\DB\QueryBuilder\IQueryBuilder;

set_exception_handler(function (\Throwable $e): void {
    echo 'LEGACY FAIL ' . get_class($e) . ': ' . $e->getMessage() . "\n";
    exit(1);
});

const COUNT = 40;
function token(int $i): string {
    return hash('sha256', 'legacy-' . $i);
}
function payload(int $i): string {
    return '{"optionId":-1,"legacy":' . $i . '}';
}

$db = \OC::$server->get(\OCP\IDBConnection::class);
$conn = \OC::$server->get(\OC\DB\Connection::class);
$insert = function (array $row) use ($db): void {
    $qb = $db->getQueryBuilder();
    $qb->insert('himitsu_votes')->values(array_map(
        fn ($v) => $qb->createNamedParameter($v, is_int($v) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR),
        $row,
    ))->executeStatement();
};
// no ORDER BY on purpose: the order the database hands the rows out in
$all = fn (): array => $db->getQueryBuilder()->select('*')->from('himitsu_votes')->executeQuery()->fetchAll();
$tokens = [];
for ($i = 1; $i <= COUNT; $i++) {
    $tokens[token($i)] = $i;
}

$mode = $argv[1] ?? '';
if ($mode === 'seed') {
    $poll = (int)($argv[2] ?? 0);
    for ($i = 1; $i <= COUNT; $i++) {
        $insert(['id' => 1000000 + $i, 'poll_id' => $poll, 'token_hash' => token($i), 'payload' => payload($i)]);
    }
    echo 'LEGACY seeded ' . COUNT . "\n";
    exit(0);
}
if ($mode === 'check') {
    $seen = [];
    $idOrder = [];
    foreach ($all() as $r) {
        if (!isset($tokens[$r['token_hash']])) {
            continue;
        }
        $i = $tokens[$r['token_hash']];
        $mark = (int)($r['needs_shuffle'] ?? $r['created_at']);
        if ($mark !== 0 || (int)$r['id'] < 4294967296 || $r['payload'] !== payload($i)) {
            echo "LEGACY FAIL vote $i: id {$r['id']} mark $mark payload " . ($r['payload'] === payload($i) ? 'same' : 'changed') . "\n";
            exit(1);
        }
        $seen[] = $i;
        $idOrder[(int)$r['id']] = $i;
    }
    if (count($seen) !== COUNT) {
        echo 'LEGACY FAIL ' . count($seen) . ' of ' . COUNT . " votes left\n";
        exit(1);
    }
    ksort($idOrder);
    $arrival = range(1, COUNT);
    if ($seen === $arrival || array_values($idOrder) === $arrival) {
        echo 'LEGACY FAIL rows still in the order of arrival (' . ($seen === $arrival ? 'physical' : 'ids') . ")\n";
        exit(1);
    }
    echo "LEGACY ok\n";
    exit(0);
}
if ($mode === 'old') {
    $rows = $all();
    // the 40 in their order of arrival, then the others
    usort($rows, fn ($a, $b) => ($tokens[$a['token_hash']] ?? COUNT + 1) <=> ($tokens[$b['token_hash']] ?? COUNT + 1));
    $db->getQueryBuilder()->delete('himitsu_votes')->executeStatement();
    $schema = new \OC\DB\SchemaWrapper($conn);
    $table = $schema->getTable('himitsu_votes');
    if ($table->hasColumn('needs_shuffle')) {
        $table->dropColumn('needs_shuffle');
        $table->addColumn('created_at', 'bigint', ['notnull' => true]);
        $conn->migrateToSchema($schema->getWrappedSchema());
    }
    foreach ($rows as $i => $r) {
        $insert(['id' => $i + 1, 'poll_id' => (int)$r['poll_id'], 'token_hash' => $r['token_hash'], 'payload' => $r['payload'],
            'created_at' => time() - 86400 + $i * 60]);
    }
    $db->executeStatement('DELETE FROM *PREFIX*migrations WHERE app = ? AND version = ?', ['himitsu', '000000Date20261222120000']);
    echo 'LEGACY old ' . count($rows) . "\n";
    exit(0);
}
if ($mode === 'state') {
    $table = (new \OC\DB\SchemaWrapper($conn))->getTable('himitsu_votes');
    $columns = array_map(fn ($c) => strtolower($c->getName()), array_values($table->getColumns()));
    sort($columns);
    $unique = $table->hasIndex('sv_votes_unique_idx') && $table->getIndex('sv_votes_unique_idx')->isUnique() && $table->getPrimaryKey() !== null;
    $marks = ['zero' => 0, 'one' => 0, 'other' => 0];
    $contents = [];
    foreach ($all() as $r) {
        $mark = (int)($r['needs_shuffle'] ?? $r['created_at']);
        $marks[[0 => 'zero', 1 => 'one'][$mark] ?? 'other']++;
        $contents[] = $r['poll_id'] . '|' . $r['token_hash'] . '|' . $r['payload'];
    }
    sort($contents);
    echo 'LEGACY state ' . implode(',', $columns) . ' unique=' . ($unique ? 'yes' : 'no') . ' rows=' . count($contents)
        . " zero={$marks['zero']} one={$marks['one']} other={$marks['other']} digest=" . hash('sha256', implode("\n", $contents)) . "\n";
    exit(0);
}
echo "LEGACY FAIL unknown mode\n";
exit(1);
