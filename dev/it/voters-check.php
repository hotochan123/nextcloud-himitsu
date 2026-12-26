<?php
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Voter-list check of the integration run, run inside the Nextcloud container from /var/www/html:
//   php -- <poll id> < voters-check.php
// Prints "VOTERS-CHECK <number of himitsu_voters rows of that poll>".
declare(strict_types=1);

require_once '/var/www/html/lib/base.php';

set_exception_handler(function (\Throwable $e): void {
    echo 'VOTERS-CHECK FAIL ' . get_class($e) . ': ' . $e->getMessage() . "\n";
    exit(1);
});

$pollId = (int)($argv[1] ?? 0);
$db = \OC::$server->get(\OCP\IDBConnection::class);
$qb = $db->getQueryBuilder();
$qb->select($qb->func()->count('*', 'c'))->from('himitsu_voters')
    ->where($qb->expr()->eq('poll_id', $qb->createNamedParameter($pollId, \OCP\DB\QueryBuilder\IQueryBuilder::PARAM_INT)));
$count = (int)$qb->executeQuery()->fetchOne();
echo "VOTERS-CHECK $count\n";
