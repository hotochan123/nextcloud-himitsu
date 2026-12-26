<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\PollOptionMapper;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Db\Voter;
use OCA\Himitsu\Db\VoterMapper;
use OCA\Himitsu\Service\AccessService;
use OCA\Himitsu\Service\AnonymizationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\TallyService;
use OCA\Himitsu\Service\TeamService;
use OCA\Himitsu\Service\VoterService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\Collaboration\Collaborators\ISearch;
use OCP\IAppConfig;
use OCP\IDBConnection;
use OCP\IGroup;
use OCP\IGroupManager;
use OCP\IL10N;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Security\ICrypto;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../stubs/Doctrine.php';

/**
 * PollService and VoterService over the same mappers, groups and accounts, for PollServiceTest and VoterServiceTest.
 */
abstract class PollTestCase extends TestCase {
    protected PollMapper&MockObject $polls;
    protected PollOptionMapper&MockObject $options;
    protected VoteMapper&MockObject $votes;
    protected IDBConnection&MockObject $db;
    protected IGroupManager&MockObject $groups;
    protected VoterMapper&MockObject $voters;
    protected PollService $service;
    protected VoterService $voterService;

    /** @var Voter[] voter entries handed to VoterMapper::insert */
    protected array $insertedVoters = [];
    /** @var array<int, Voter[]> voter list per poll id, as VoterMapper::findByPoll gives it */
    protected array $voterRows = [];
    /** accounts the sharing search finds for the creator: uid => display name */
    protected const PEOPLE = ['alice' => 'Alice A.', 'bob' => 'Bob B.', 'carol' => 'Carol C.', 'dave' => 'Dave D.', 'erin' => 'Erin E.'];

    /** @var Poll[] polls handed to PollMapper::insert */
    protected array $insertedPolls = [];
    /** @var PollOption[] options handed to PollOptionMapper::insert */
    protected array $insertedOptions = [];
    /** @var Vote[] votes handed to VoteMapper::insert */
    protected array $insertedVotes = [];
    /** @var array<int, array{int, int, ?int}> what PollMapper::markClosed was given: poll id, time, eligible voters */
    protected array $closed = [];
    /** @var string[]|null accounts that may use Himitsu; null = not limited */
    protected ?array $allowed = null;
    /** @var string[] disabled accounts */
    protected array $disabled = [];
    /** @var string[] accounts the sharing search finds before those of PEOPLE, for every term */
    protected array $crowd = [];
    /** @var string[] tokens that already voted */
    protected array $votedTokens = [];

    protected function setUp(): void {
        $this->polls = $this->createMock(PollMapper::class);
        $this->options = $this->createMock(PollOptionMapper::class);
        $this->votes = $this->createMock(VoteMapper::class);
        $this->db = $this->createMock(IDBConnection::class);
        $this->groups = $this->createMock(IGroupManager::class);
        $this->voters = $this->createMock(VoterMapper::class);
        $this->voters->method('insert')->willReturnCallback(function (Voter $v): Voter {
            $this->insertedVoters[] = $v;
            return $v;
        });
        $this->voters->method('findByPoll')->willReturnCallback(fn (int $id) => $this->voterRows[$id] ?? []);

        $this->polls->method('insert')->willReturnCallback(function (Poll $p): Poll {
            $p->setId(100 + count($this->insertedPolls));
            $this->insertedPolls[] = $p;
            return $p;
        });
        // closes an open poll once, as the UPDATE … WHERE status = 'open' does
        $this->polls->method('markClosed')->willReturnCallback(function (int $id, int $at, ?int $eligible): bool {
            $p = $this->polls->find($id);
            if ($p->getStatus() !== Constants::STATUS_OPEN) {
                return false;
            }
            $this->closed[] = [$id, $at, $eligible];
            $p->setStatus(Constants::STATUS_CLOSED);
            $p->setClosedAt($at);
            $p->setEligibleAtClose($eligible);
            return true;
        });
        $this->polls->method('keepEligible')->willReturnCallback(function (int $id, int $eligible): void {
            $this->polls->find($id)->setEligibleAtClose($eligible);
        });
        $this->options->method('insert')->willReturnCallback(function (PollOption $o): PollOption {
            $this->insertedOptions[] = $o;
            return $o;
        });
        $this->votes->method('insertWithRandomId')->willReturnCallback(function (Vote $v): bool {
            $this->insertedVotes[] = $v;
            return true;
        });
        // every poll of these tests has the options 1, 2 and 3
        $this->options->method('findByPoll')->willReturnCallback(fn () => array_map(function (int $id): PollOption {
            $o = new PollOption();
            $o->setId($id);
            $o->setText('Option ' . $id);
            return $o;
        }, [1, 2, 3]));
        $this->votes->method('hasVoted')->willReturnCallback(
            fn (int $pollId, string $token) => in_array($token, $this->votedTokens, true)
        );

        // group "team" = alice, bob; "board" = bob, carol; "big" = alice, bob, carol;
        // "empty" has nobody; "foreign" = dave, erin (the creator olga is not in it); "mine" = alice, bob, olga; others do not exist
        $members = ['team' => ['alice', 'bob'], 'board' => ['bob', 'carol'], 'big' => ['alice', 'bob', 'carol'], 'empty' => [], 'foreign' => ['dave', 'erin'], 'mine' => ['alice', 'bob', 'olga']];
        $this->groups->method('get')->willReturnCallback(function (string $gid) use ($members): ?IGroup {
            // "g47" = a group of 47 accounts, any number, for the turnout
            if (preg_match('/^g(\d+)$/', $gid, $m)) {
                return $this->group($gid, $m[1] > 0 ? array_map(fn (int $i) => 'u' . $i, range(1, (int)$m[1])) : []);
            }
            return isset($members[$gid]) ? $this->group($gid, $members[$gid]) : null;
        });
        // olga, the creator, is in team, board, big and empty
        $this->groups->method('getUserGroups')->willReturnCallback(
            fn () => array_map(fn ($gid) => $this->group($gid, $members[$gid]), ['team', 'board', 'big', 'empty'])
        );

        // German, as the messages below are asserted in German; testMessagesInEnglish covers the source texts
        $this->service = $this->service(FakeL10n::german());
    }

    protected function service(IL10N $l): PollService {
        $crypto = $this->createMock(ICrypto::class);
        $crypto->method('calculateHMAC')->willReturnCallback(fn (string $m) => hash_hmac('sha256', $m, 'secret', true));

        $session = $this->createMock(IUserSession::class);
        $session->method('getUser')->willReturn($this->user('olga'));

        // sharing search: finds the accounts of PEOPLE whose uid or name contains the term
        $search = $this->createMock(ISearch::class);
        $search->method('search')->willReturnCallback(function (string $term, array $types, bool $lookup, int $limit, int $offset): array {
            $exact = [];
            $other = [];
            foreach (self::PEOPLE as $uid => $name) {
                $item = ['label' => $name, 'value' => ['shareType' => 0, 'shareWith' => $uid]];
                if ($uid === $term) {
                    $exact[] = $item;
                } elseif (stripos($uid . ' ' . $name, $term) !== false) {
                    $other[] = $item;
                }
            }
            $crowd = array_map(fn (string $uid) => ['label' => $uid, 'value' => ['shareType' => 0, 'shareWith' => $uid]], $this->crowd);
            // like Nextcloud: exact matches on every page, the others page by page
            return [['exact' => ['users' => $exact], 'users' => array_slice([...$crowd, ...$other], $offset, $limit)], false];
        });
        $users = $this->createMock(IUserManager::class);
        $users->method('userExists')->willReturnCallback(fn (string $uid) => isset(self::PEOPLE[$uid]) || $uid === 'olga');
        $users->method('get')->willReturnCallback(fn (string $uid) => $this->user($uid));
        $access = $this->createMock(AccessService::class);
        $access->method('isRestricted')->willReturnCallback(fn () => $this->allowed !== null);
        $access->method('filterAllowed')->willReturnCallback(
            fn (array $uids) => $this->allowed === null ? $uids : array_values(array_intersect($uids, $this->allowed))
        );

        // Circle "crew" = bob, carol, dave; every other one cannot be read
        $teams = $this->createMock(TeamService::class);
        $teams->method('memberUids')->willReturnCallback(fn (string $id) => $id === 'crew' ? ['bob', 'carol', 'dave'] : []);

        $this->voterService = new VoterService($this->voters, $this->groups, $session, $users, $search, $teams, $access, $l);
        return new PollService(
            $this->polls,
            $this->options,
            $this->votes,
            $this->db,
            new AnonymizationService($crypto, $this->createMock(IAppConfig::class)),
            new TallyService(),
            $l,
            $this->voters,
            $this->voterService,
        );
    }

    protected function group(string $gid, array $members): IGroup {
        $group = $this->createMock(IGroup::class);
        $group->method('getGID')->willReturn($gid);
        $group->method('getDisplayName')->willReturn(ucfirst($gid));
        $group->method('getUsers')->willReturn(array_map(fn ($uid) => $this->user($uid), $members));
        return $group;
    }

    protected function user(string $uid): IUser {
        $u = $this->createMock(IUser::class);
        $u->method('getUID')->willReturn($uid);
        $u->method('isEnabled')->willReturnCallback(fn () => !in_array($uid, $this->disabled, true));
        $u->method('getDisplayName')->willReturn(self::PEOPLE[$uid] ?? ucfirst($uid) . ' O.');
        return $u;
    }

    protected function poll(string $mode = Constants::MODE_SIMPLE_MAJORITY, string $status = Constants::STATUS_OPEN, int $maxSelections = 0): Poll {
        $p = new Poll();
        $p->setId(5);
        $p->setMode($mode);
        $p->setStatus($status);
        $p->setSourceType(Constants::SOURCE_GROUP);
        $p->setSourceId('team');
        $p->setOwnerUid('olga');
        $p->setMaxSelections($maxSelections);
        $this->polls->method('find')->with(5)->willReturn($p);
        return $p;
    }

    protected function listPoll(array $entries): Poll {
        $poll = $this->poll();
        $poll->setSourceType(Constants::SOURCE_MIXED);
        $poll->setSourceId('-');
        $this->voterRows[5] = array_map(function (array $e): Voter {
            $v = new Voter();
            $v->setPollId(5);
            $v->setType($e[0]);
            $v->setRefId($e[1]);
            $v->setLabel($e[2] ?? $e[1]);
            return $v;
        }, $entries);
        return $poll;
    }
}
