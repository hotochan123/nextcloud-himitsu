<?php
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ballot secrecy check of the integration run, run inside the Nextcloud container from /var/www/html:
//   php -- <expected vote rows> <user id or mail>... < votes-check.php
// Prints "VOTES-CHECK ok" or "VOTES-CHECK FAIL <reason>".
declare(strict_types=1);

require_once '/var/www/html/lib/base.php';

// Nextcloud's error handler logs uncaught errors and exits quietly: report them on stdout instead.
set_exception_handler(function (\Throwable $e): void {
    echo 'VOTES-CHECK FAIL ' . get_class($e) . ': ' . $e->getMessage() . "\n";
    exit(1);
});

$args = array_slice($argv, 1);
$expected = (int)array_shift($args);
$needles = array_values(array_filter($args, fn ($s) => $s !== ''));

$conn = \OC::$server->get(\OC\DB\Connection::class);
$table = \OC::$server->get(\OCP\IConfig::class)->getSystemValueString('dbtableprefix', 'oc_') . 'himitsu_votes';
$columns = array_map('strtolower', array_keys($conn->createSchemaManager()->listTableColumns($table)));
sort($columns);
$want = ['created_at', 'id', 'payload', 'poll_id', 'token_hash'];
if ($columns !== $want) {
    echo 'VOTES-CHECK FAIL columns ' . implode(',', $columns) . "\n";
    exit(1);
}

$db = \OC::$server->get(\OCP\IDBConnection::class);
$qb = $db->getQueryBuilder();
$rows = $qb->select('*')->from('himitsu_votes')->executeQuery()->fetchAll();
if (count($rows) !== $expected) {
    echo 'VOTES-CHECK FAIL rows ' . count($rows) . ' expected ' . $expected . "\n";
    exit(1);
}
foreach ($rows as $row) {
    foreach ($row as $col => $value) {
        foreach ($needles as $needle) {
            if (stripos((string)$value, $needle) !== false) {
                echo "VOTES-CHECK FAIL column $col of vote {$row['id']} contains a user id\n";
                exit(1);
            }
        }
    }
}
echo "VOTES-CHECK ok\n";
