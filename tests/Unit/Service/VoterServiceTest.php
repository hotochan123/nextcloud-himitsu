<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Db\Poll;

class VoterServiceTest extends PollTestCase {
    public function testGroupMemberIsEligibleOutsiderIsNot(): void {
        $poll = $this->poll();
        $this->assertTrue($this->voterService->isEligible($poll, 'alice'));
        $this->assertFalse($this->voterService->isEligible($poll, 'mallory'));
        // the creator is not a voter unless in the group
        $this->assertFalse($this->voterService->isEligible($poll, 'olga'));
        $this->assertSame(2, $this->voterService->getEligibleVoterCount($poll));
    }

    public function testUnknownGroupOrSourceMakesNobodyEligible(): void {
        $poll = $this->poll();
        $poll->setSourceId('gone');
        $this->assertFalse($this->voterService->isEligible($poll, 'alice'));
        $poll->setSourceType('nonsense');
        $poll->setSourceId('team');
        $this->assertFalse($this->voterService->isEligible($poll, 'alice'));
        $this->assertSame(0, $this->voterService->getEligibleVoterCount($poll));
    }

    public function testMixedListCountsEveryAccountOnce(): void {
        // team {alice, bob} + board {bob, carol} + dave + alice again as a person
        $poll = $this->listPoll([['group', 'team'], ['group', 'board'], ['user', 'dave'], ['user', 'alice']]);
        $uids = $this->voterService->getEligibleVoterUids($poll);
        sort($uids);
        $this->assertSame(['alice', 'bob', 'carol', 'dave'], $uids);
        $this->assertSame(4, $this->voterService->getEligibleVoterCount($poll));
        $this->assertTrue($this->voterService->isEligible($poll, 'dave'));
        $this->assertFalse($this->voterService->isEligible($poll, 'erin'));
        // the creator votes only when listed
        $this->assertFalse($this->voterService->isEligible($poll, 'olga'));
    }

    public function testDeletedAccountInTheListIsNoVoter(): void {
        $poll = $this->listPoll([['group', 'big'], ['user', 'ghost']]);
        $this->assertSame(3, $this->voterService->getEligibleVoterCount($poll));
    }

    public function testCreatorListsThemselvesThoughTheSearchDoesNotFindThem(): void {
        // the sharing search never returns olga (the creator); the session vouches for her own account
        $this->assertSame([], array_filter($this->voterService->searchPeople('olga'), fn ($p) => $p['id'] === 'olga'));
        $this->assertSame([['type' => 'user', 'id' => 'olga', 'label' => 'Olga O.']], $this->voterService->normalizeVoters([['type' => 'user', 'id' => 'olga']]));
        $this->assertSame(['type' => 'user', 'id' => 'olga', 'label' => 'Olga O.'], $this->voterService->ownVoterEntry());
        // another account the search does not find stays refused
        $this->expectException(\InvalidArgumentException::class);
        $this->voterService->normalizeVoters([['type' => 'user', 'id' => 'mallory']]);
    }

    public function testPeopleSearchGivesAccountsExactFirstWithoutDuplicates(): void {
        $this->assertSame([], $this->voterService->searchPeople('  '));
        $found = $this->voterService->searchPeople('a');
        $this->assertContains(['type' => 'user', 'id' => 'alice', 'label' => 'Alice A.'], $found);
        $this->assertSame('alice', $this->voterService->searchPeople('alice')[0]['id']);
        $ids = array_column($found, 'id');
        $this->assertSame(array_values(array_unique($ids)), $ids);
    }

    public function testLegacyPollWithoutListFallsBackToItsGroup(): void {
        $poll = $this->poll();
        $this->assertSame([['type' => 'group', 'id' => 'team', 'label' => 'Team']], $this->voterService->getVoterEntries($poll));
    }

    public function testGroupsToPickFromAreSortedByTheNameShown(): void {
        $this->assertSame([
            ['type' => 'group', 'id' => 'big', 'label' => 'Big'],
            ['type' => 'group', 'id' => 'board', 'label' => 'Board'],
            ['type' => 'group', 'id' => 'empty', 'label' => 'Empty'],
            ['type' => 'group', 'id' => 'team', 'label' => 'Team'],
        ], $this->voterService->getEligibleSourcesForCurrentUser());
    }

    public function testTheCreatorReadsTheResultToo(): void {
        $poll = $this->listPoll([['group', 'team']]);
        $readers = function (string $owner) use ($poll): array {
            $poll->setOwnerUid($owner);
            $uids = $this->voterService->getResultReaderUids($poll);
            sort($uids);
            return $uids;
        };
        $this->assertSame(['alice', 'bob', 'erin'], $readers('erin'));
        $this->assertSame(['alice', 'bob'], $readers('bob'), 'a creator who votes is there once');
        $this->assertSame(['alice', 'bob'], $readers(Poll::NO_OWNER));
        $this->assertSame(['alice', 'bob'], $readers(Poll::NO_OWNER_ENDED));
        $this->disabled = ['erin'];
        $this->assertSame(['alice', 'bob'], $readers('erin'), 'disabled');
        $this->disabled = [];
        $this->allowed = ['alice', 'bob'];
        $this->assertSame(['alice', 'bob'], $readers('erin'), 'may not use Himitsu');
    }

    public function testPeopleSearchOffersOnlyAccountsThatCanVote(): void {
        $this->allowed = ['bob', 'dave', 'erin'];
        $this->disabled = ['dave'];
        $this->assertSame(['bob', 'erin'], array_column($this->voterService->searchPeople('.'), 'id'));
        // hundreds of accounts without access come first
        $this->crowd = array_map(fn (int $i) => 'x' . $i, range(1, 450));
        $this->assertSame(['bob', 'erin'], array_column($this->voterService->searchPeople('.'), 'id'));
        // never more than asked for
        $this->allowed = [...$this->crowd, 'bob'];
        $this->assertCount(25, $this->voterService->searchPeople('.'));
        // a hand-made request with a person without access
        $this->allowed = ['bob', 'olga'];
        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Person nicht gefunden');
        $this->voterService->normalizeVoters([['type' => 'user', 'id' => 'erin']]);
    }
}
