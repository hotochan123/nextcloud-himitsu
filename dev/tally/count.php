<?php

// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Counts the cases of dev/tally with Himitsu's own code: the real PollService::getResults() (tally, ballot check,
 * minimum turnout), only the three mappers are stand-ins.
 *
 *   php count.php <lib folder> <cases.ndjson >results.ndjson
 */

declare(strict_types=1);

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\PollOptionMapper;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\TallyService;

ini_set('memory_limit', '1G');
error_reporting(E_ALL);
// a warning (an undefined key, say) is a wrong count, not a line in a log
set_error_handler(function (int $no, string $message, string $file, int $line): never {
    throw new ErrorException($message, 0, $no, $file, $line);
});

$lib = $argv[1];
require __DIR__ . '/../../vendor/autoload.php';
spl_autoload_register(function (string $class) use ($lib): void {
    if (str_starts_with($class, 'OCA\\Himitsu\\')) {
        $file = $lib . '/' . str_replace('\\', '/', substr($class, strlen('OCA\\Himitsu\\'))) . '.php';
        if (is_file($file)) {
            require $file;
        }
    }
}, true, true);

$polls = new class extends PollMapper {
    public Poll $poll;
    public function __construct() {
    }
    public function find(int $id): Poll {
        return $this->poll;
    }
};
$options = new class extends PollOptionMapper {
    public array $list = [];
    public function __construct() {
    }
    public function findByPoll(int $pollId): array {
        return $this->list;
    }
};
$votes = new class extends VoteMapper {
    public array $list = [];
    public function __construct() {
    }
    public function findByPoll(int $pollId): array {
        return $this->list;
    }
};

$class = new ReflectionClass(PollService::class);
$service = $class->newInstanceWithoutConstructor();
foreach (['pollMapper' => $polls, 'optionMapper' => $options, 'voteMapper' => $votes, 'tallyService' => new TallyService()] as $name => $value) {
    $class->getProperty($name)->setValue($service, $value);
}

while (($line = fgets(STDIN)) !== false) {
    $case = json_decode($line, true, 512, JSON_THROW_ON_ERROR);

    $poll = new Poll();
    $poll->setId($case['pollId']);
    $poll->setMode($case['mode']);
    $poll->setStatus($case['closed'] ? Constants::STATUS_CLOSED : Constants::STATUS_OPEN);
    $poll->setThresholdPercent($case['threshold']);
    $poll->setMaxSelections($case['maxSelections']);
    $poll->setQuorumPercent($case['quorum']);
    // known in open polls too, so that nothing looks for groups
    $poll->setEligibleAtClose($case['eligible']);
    $polls->poll = $poll;

    $options->list = [];
    foreach ($case['options'] as $position => $id) {
        $option = new PollOption();
        $option->setId($id);
        $option->setText('Option ' . $id);
        $option->setPosition($position);
        $options->list[] = $option;
    }

    $votes->list = [];
    foreach ($case['ballots'] as [$times, $payload]) {
        $vote = new Vote();
        $vote->setPayload($payload);
        for ($i = 0; $i < $times; $i++) {
            $votes->list[] = $vote;
        }
    }

    try {
        $result = $service->getResults($case['pollId']);
    } catch (Throwable $e) {
        $result = ['error' => get_class($e) . ': ' . $e->getMessage()];
    }
    echo json_encode($result, JSON_THROW_ON_ERROR), "\n";
}
