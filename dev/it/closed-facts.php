<?php
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Job 709, run inside the throwaway Nextcloud container from /var/www/html:
//   php -- forget <poll id>  the poll was closed before the app kept the time and the number of eligible voters
//   php -- drop              the database as before the migration that adds the two columns (not recorded as run either)
// Prints "CLOSED-FACTS ok" or "CLOSED-FACTS FAIL <reason>".
declare(strict_types=1);

require_once '/var/www/html/lib/base.php';

set_exception_handler(function (\Throwable $e): void {
    echo 'CLOSED-FACTS FAIL ' . get_class($e) . ': ' . $e->getMessage() . "\n";
    exit(1);
});

$db = \OC::$server->get(\OCP\IDBConnection::class);
if ($argv[1] === 'forget') {
    $n = $db->executeStatement('UPDATE *PREFIX*himitsu_polls SET closed_at = NULL, eligible_at_close = NULL WHERE id = ?', [(int)$argv[2]]);
    echo $n === 1 ? "CLOSED-FACTS ok\n" : "CLOSED-FACTS FAIL $n rows\n";
    exit($n === 1 ? 0 : 1);
}
$db->executeStatement('ALTER TABLE *PREFIX*himitsu_polls DROP COLUMN closed_at');
$db->executeStatement('ALTER TABLE *PREFIX*himitsu_polls DROP COLUMN eligible_at_close');
$n = $db->executeStatement('DELETE FROM *PREFIX*migrations WHERE app = ? AND version = ?', ['himitsu', '000000Date20261222000000']);
echo $n === 1 ? "CLOSED-FACTS ok\n" : "CLOSED-FACTS FAIL $n migration rows\n";
