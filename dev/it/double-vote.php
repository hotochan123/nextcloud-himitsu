<?php
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Forces what no HTTP client can time: faults at the very moment a vote is stored. Run inside the Nextcloud
// container from /var/www/html:
//   php -- hold <poll id> <uid> <option id> <seconds>   the person's first vote, inserted in a transaction that
//             stays open: a request arriving meanwhile does not see it, inserts too and runs into the unique
//             index. Prints "DOUBLE held" once inserted, "DOUBLE committed" after the seconds
//   php -- trigger <poll id> <uid> <option id> | untrigger   the same for SQLite, whose single writer makes the
//             request wait before it looks for a vote: a trigger inserts the first vote right before the next
//             insert into that poll. Prints "DOUBLE ok"
//   php -- token <poll id> <uid>                        prints "DOUBLE token <hash>"
//   php -- break | mend                                 renames the column payload away and back, so that storing
//             any vote fails with a database error; prints "DOUBLE ok"
declare(strict_types=1);

require_once '/var/www/html/lib/base.php';

set_exception_handler(function (\Throwable $e): void {
    echo 'DOUBLE FAIL ' . get_class($e) . ': ' . $e->getMessage() . "\n";
    exit(1);
});
\OC_App::loadApp('himitsu');

$mode = $argv[1] ?? '';
$db = \OCP\Server::get(\OCP\IDBConnection::class);

if ($mode === 'break' || $mode === 'mend') {
    [$from, $to] = $mode === 'break' ? ['payload', 'payload_away'] : ['payload_away', 'payload'];
    $db->executeStatement("ALTER TABLE *PREFIX*himitsu_votes RENAME COLUMN $from TO $to");
    echo "DOUBLE ok\n";
    exit(0);
}

if ($mode === 'untrigger') {
    $db->executeStatement('DROP TRIGGER himitsu_it_double');
    echo "DOUBLE ok\n";
    exit(0);
}

$poll = (int)$argv[2];
$token = \OCP\Server::get(\OCA\Himitsu\Service\AnonymizationService::class)->tokenFor($poll, $argv[3]);
if ($mode === 'token') {
    echo "DOUBLE token $token\n";
    exit(0);
}

if ($mode === 'trigger') {
    $option = (int)$argv[4];
    $db->executeStatement("CREATE TRIGGER himitsu_it_double BEFORE INSERT ON *PREFIX*himitsu_votes WHEN NEW.poll_id = $poll BEGIN "
        . 'INSERT INTO *PREFIX*himitsu_votes (id, poll_id, token_hash, payload, needs_shuffle) '
        . "VALUES (NEW.id + 1, $poll, '$token', '{\"optionId\":$option}', 1); END");
    echo "DOUBLE ok\n";
    exit(0);
}

$vote = new \OCA\Himitsu\Db\Vote();
$vote->setPollId($poll);
$vote->setTokenHash($token);
$vote->setPayload(json_encode(['optionId' => (int)$argv[4]]));
$votes = \OCP\Server::get(\OCA\Himitsu\Db\VoteMapper::class);
$votes->findPollsToShuffle(1); // looks up the mark column before the transaction, see VoteMapper::markColumn()
$db->beginTransaction();
$votes->insertWithRandomId($vote);
echo "DOUBLE held\n";
flush();
sleep((int)$argv[5]);
$db->commit();
echo "DOUBLE committed\n";
