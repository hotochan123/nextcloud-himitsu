<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\Voter;
use OCA\Himitsu\Db\VoterMapper;
use OCA\Himitsu\Service\VoterBackfillService;
use OCP\IGroup;
use OCP\IGroupManager;
use PHPUnit\Framework\TestCase;

/** The migration's backfill: every poll of before the voter list gets its one group or Circle as entry. */
class VoterBackfillServiceTest extends TestCase {
    /** @var Voter[] */
    private array $inserted = [];

    private function poll(int $id, string $type, string $source): Poll {
        $p = new Poll();
        $p->setId($id);
        $p->setSourceType($type);
        $p->setSourceId($source);
        return $p;
    }

    private function service(array $polls, array $withEntries): VoterBackfillService {
        $pollMapper = $this->createMock(PollMapper::class);
        $pollMapper->method('findAll')->willReturn($polls);
        $voterMapper = $this->createMock(VoterMapper::class);
        $voterMapper->method('findPollIdsWithEntries')->willReturnCallback(function () use ($withEntries): array {
            return array_merge($withEntries, array_map(fn (Voter $v) => $v->getPollId(), $this->inserted));
        });
        $voterMapper->method('insert')->willReturnCallback(function (Voter $v): Voter {
            $this->inserted[] = $v;
            return $v;
        });
        $groups = $this->createMock(IGroupManager::class);
        $groups->method('get')->willReturnCallback(function (string $gid): ?IGroup {
            if ($gid !== 'team') {
                return null;
            }
            $g = $this->createMock(IGroup::class);
            $g->method('getDisplayName')->willReturn('The Team');
            return $g;
        });
        return new VoterBackfillService($pollMapper, $voterMapper, $groups);
    }

    public function testOldPollsGetTheirSourceAsTheOneEntryAndASecondRunAddsNothing(): void {
        $polls = [
            $this->poll(1, Constants::SOURCE_GROUP, 'team'),
            $this->poll(2, Constants::SOURCE_CIRCLE, 'circle-single-id'),
            $this->poll(3, Constants::SOURCE_GROUP, 'gone'),
            $this->poll(4, Constants::SOURCE_MIXED, '-'),     // new poll: its list exists already
            $this->poll(5, Constants::SOURCE_GROUP, 'team'),  // already backfilled
        ];
        $service = $this->service($polls, [4, 5]);

        $this->assertSame(3, $service->run());
        $this->assertSame(
            [[1, 'group', 'team', 'The Team'], [2, 'circle', 'circle-single-id', 'circle-single-id'], [3, 'group', 'gone', 'gone']],
            array_map(fn (Voter $v) => [$v->getPollId(), $v->getType(), $v->getRefId(), $v->getLabel()], $this->inserted)
        );

        $this->assertSame(0, $service->run());
        $this->assertCount(3, $this->inserted);
    }
}
