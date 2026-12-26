<?php
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Job 730, run inside the throwaway Nextcloud container from /var/www/html:
//   php -- orphan <poll id>   the poll belongs to an account that was deleted while Himitsu was off
//   php -- tables             prints "ORPHANS <table>=<rows> …" for the tables that exist
//   php -- sql <statement>    runs one statement of docs/ADMIN.md (its tables have the prefix oc_)
// Prints one line "ORPHANS …", with FAIL when it did not work.
declare(strict_types=1);

require_once '/var/www/html/lib/base.php';

set_exception_handler(function (\Throwable $e): void {
    echo 'ORPHANS FAIL ' . get_class($e) . ': ' . $e->getMessage() . "\n";
    exit(1);
});

$db = \OC::$server->get(\OCP\IDBConnection::class);
switch ($argv[1]) {
    case 'orphan':
        $n = $db->executeStatement('UPDATE *PREFIX*himitsu_polls SET owner_uid = ? WHERE id = ?', ['nobody-any-more', (int)$argv[2]]);
        echo $n === 1 ? "ORPHANS ok\n" : "ORPHANS FAIL $n rows\n";
        break;
    case 'tables':
        $found = [];
        foreach (['options', 'polls', 'voters', 'votes'] as $t) {
            if ($db->tableExists("himitsu_$t")) {
                $found[] = "$t=" . $db->executeQuery("SELECT COUNT(*) FROM *PREFIX*himitsu_$t")->fetchOne();
            }
        }
        echo 'ORPHANS ' . implode(' ', $found) . "\n";
        break;
    case 'sql':
        $db->executeStatement($argv[2]);
        echo "ORPHANS ok\n";
}
