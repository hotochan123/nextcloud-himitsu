<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\PollOptionMapper;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Db\Voter;
use OCA\Himitsu\Db\VoterMapper;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\DB\Exception as DbException;
use OCP\IDBConnection;
use OCP\IL10N;

class PollService {
    public function __construct(
        private PollMapper $pollMapper,
        private PollOptionMapper $optionMapper,
        private VoteMapper $voteMapper,
        private IDBConnection $db,
        private AnonymizationService $anonymizer,
        private TallyService $tallyService,
        private IL10N $l,
        private VoterMapper $voterMapper,
        private VoterService $voterService,
        private BallotValidator $ballots = new BallotValidator(),
    ) {
    }

    /**
     * @param mixed[] $voters list of {type, id}: groups, Circles and single accounts
     * @param string[] $optionTexts
     * @param int|null $thresholdPercent highest allowed average resistance * 10; null = not given: the
     *     default (5) in a resistance poll, unused in every other method
     */
    public function createPoll(
        string $title,
        string $description,
        string $mode,
        array $voters,
        string $ownerUid,
        array $optionTexts,
        ?int $thresholdPercent = null,
        int $maxSelections = 0,
        int $quorumPercent = 0,
        ?int $closesAt = null,
    ): Poll {
        [$poll, $optionTexts, $entries] = $this->checkNewPoll(
            $title, $description, $mode, $voters, $ownerUid, $optionTexts, $thresholdPercent, $maxSelections, $quorumPercent, $closesAt
        );
        return $this->storeNewPoll($poll, $optionTexts, $entries);
    }

    /**
     * Checks and normalises everything a new poll is made of (the server is the authority) and stores nothing.
     * Throws InvalidArgumentException with a text for the user, for the first fault found.
     *
     * @param mixed[] $voters
     * @param string[] $optionTexts
     * @return array{Poll, list<string>, list<array{type: string, id: string, label: string}>} the poll to insert,
     *     the texts of its options and its voter list
     */
    private function checkNewPoll(
        string $title,
        string $description,
        string $mode,
        array $voters,
        string $ownerUid,
        array $optionTexts,
        ?int $thresholdPercent,
        int $maxSelections,
        int $quorumPercent,
        ?int $closesAt,
    ): array {
        if (!in_array($mode, Constants::ALL_MODES, true)) {
            throw new \InvalidArgumentException($this->l->t('Invalid voting method'));
        }

        $title = trim($title);
        if ($title === '') {
            throw new \InvalidArgumentException($this->l->t('The title must not be empty'));
        }
        if (mb_strlen($title) > 255) {
            throw new \InvalidArgumentException($this->l->t('The title is too long (max. 255 characters)'));
        }

        $description = trim($description);
        if (mb_strlen($description) > 2000) {
            throw new \InvalidArgumentException($this->l->t('The description is too long (max. 2000 characters)'));
        }

        $thresholdPercent ??= $mode === Constants::MODE_RESISTANCE ? Constants::DEFAULT_RESISTANCE_THRESHOLD : 0;
        if ($thresholdPercent < 0 || $thresholdPercent > 100) {
            throw new \InvalidArgumentException($this->l->t('The threshold must be between 0 and 100'));
        }
        if ($quorumPercent < 0 || $quorumPercent > 100) {
            throw new \InvalidArgumentException($this->l->t('The minimum turnout must be between 0 and 100'));
        }
        // Deadline (optional): 0/null = none, else it has to be in the future.
        if ($closesAt !== null && $closesAt <= 0) {
            $closesAt = null;
        }
        if ($closesAt !== null && $closesAt <= time()) {
            throw new \InvalidArgumentException($this->l->t('The deadline must be in the future'));
        }

        // Trim the options, drop empty ones, limit their number and length.
        $optionTexts = array_values(array_filter(
            array_map(fn ($t) => trim((string)$t), $optionTexts),
            fn ($t) => $t !== ''
        ));
        if (count($optionTexts) > 50) {
            throw new \InvalidArgumentException($this->l->t('Too many options (max. 50)'));
        }
        foreach ($optionTexts as $t) {
            if (mb_strlen($t) > 500) {
                throw new \InvalidArgumentException($this->l->t('An option is too long (max. 500 characters)'));
            }
        }
        if (count($optionTexts) < 2 && $mode !== Constants::MODE_CONSENT) {
            throw new \InvalidArgumentException($this->l->t('At least two options are required'));
        }
        if (count($optionTexts) < 1) {
            // consent works on a single proposal, but never on none
            throw new \InvalidArgumentException($this->l->t('At least one option is required'));
        }

        // Eligible voters: check the list, at least 3 people (else the vote is not secret).
        $entries = $this->voterService->normalizeVoters($voters);
        $eligible = $this->voterService->countEntries($entries);
        if ($eligible < Constants::MIN_ELIGIBLE_VOTERS) {
            throw new \InvalidArgumentException($this->l->t(
                'A poll needs at least 3 eligible voters so that the vote stays secret (now: %s)',
                [(string)$eligible]
            ));
        }

        // Multiple choice: how many options may be picked at once, clamped to 2 .. number of options.
        // Not given (<= 0) = all of them (no limit in effect).
        $storedMaxSelections = 0;
        if ($mode === Constants::MODE_MULTIPLE_CHOICE) {
            $optionCount = count($optionTexts);
            $storedMaxSelections = $maxSelections > 0 ? $maxSelections : $optionCount;
            $storedMaxSelections = max(2, min($storedMaxSelections, $optionCount));
        }

        $poll = new Poll();
        $poll->setTitle($title);
        $poll->setDescription($description);
        $poll->setMode($mode);
        $poll->setSourceType(Constants::SOURCE_MIXED);
        $poll->setSourceId('-');
        $poll->setOwnerUid($ownerUid);
        $poll->setStatus(Constants::STATUS_OPEN);
        $poll->setThresholdPercent($thresholdPercent);
        $poll->setMaxSelections($storedMaxSelections);
        $poll->setQuorumPercent($quorumPercent);
        $poll->setCreatedAt(time());
        $poll->setClosesAt($closesAt);

        return [$poll, $optionTexts, $entries];
    }

    /**
     * Stores a checked poll with its options and its voter list, all or nothing.
     *
     * @param list<string> $optionTexts
     * @param list<array{type: string, id: string, label: string}> $entries
     */
    private function storeNewPoll(Poll $poll, array $optionTexts, array $entries): Poll {
        $this->db->beginTransaction();
        try {
            $poll = $this->pollMapper->insert($poll);

            foreach ($optionTexts as $i => $text) {
                $option = new PollOption();
                $option->setPollId($poll->getId());
                $option->setText($text);
                $option->setPosition($i);
                $this->optionMapper->insert($option);
            }

            foreach ($entries as $e) {
                $voter = new Voter();
                $voter->setPollId($poll->getId());
                $voter->setType($e['type']);
                $voter->setRefId($e['id']);
                $voter->setLabel(mb_substr($e['label'], 0, 255));
                $this->voterMapper->insert($voter);
            }
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        return $poll;
    }

    /**
     * Takes a vote. Throws when the account may not vote or has voted already. No error raised in here carries
     * argument values (see TraceArguments): the log must never show who voted together with the ballot or its token.
     */
    public function castVote(int $pollId, #[\SensitiveParameter] string $uid, #[\SensitiveParameter] array $payload): void {
        TraceArguments::without(fn () => $this->storeVote($pollId, $uid, $payload));
    }

    private function storeVote(int $pollId, #[\SensitiveParameter] string $uid, #[\SensitiveParameter] array $payload): void {
        $poll = $this->findFor($pollId, $uid);

        if ($poll->isClosed()) {
            throw new \RuntimeException($this->l->t('The poll is already closed'));
        }
        // whoever is part of the poll without having created it is eligible (findFor)
        if ($poll->isOwnedBy($uid) && !$this->voterService->isEligible($poll, $uid)) {
            throw new \RuntimeException($this->l->t('Not eligible to vote in this poll'));
        }

        $tokenHash = $this->anonymizer->tokenFor($pollId, $uid);
        if ($this->voteMapper->hasVoted($pollId, $tokenHash)) {
            throw new \RuntimeException($this->l->t('A vote has already been cast'));
        }

        // The server is the authority on the ballot: only a complete, well-formed ballot of this poll's
        // options is taken, and stored in its one canonical form (BallotValidator). The message names
        // the kind of fault, never the ballot.
        $optionIds = array_map(fn (PollOption $o) => $o->getId(), $this->optionMapper->findByPoll($pollId));
        try {
            $payload = $this->ballots->normalize($poll->getMode(), $optionIds, $poll->getMaxSelections(), $payload);
        } catch (InvalidBallotException $e) {
            throw new \InvalidArgumentException(match ($e->reason) {
                InvalidBallotException::NONE_PICKED => $this->l->t('Please pick at least one option'),
                InvalidBallotException::TOO_MANY => $this->l->t('Too many options picked (at most %s)', [$e->max]),
                default => $this->l->t('This ballot does not fit this poll'),
            });
        }

        $vote = new Vote();
        $vote->setPollId($pollId);
        $vote->setTokenHash($tokenHash);
        $vote->setPayload(json_encode($payload, JSON_THROW_ON_ERROR));
        // No timestamp and a random id (the background job then shuffles the poll's rows): otherwise
        // the time or order of a vote could tie it to a person through any log with time and user.
        if (!$this->voteMapper->insertWithRandomId($vote)) {
            // Two simultaneous votes of the same person: the unique index (poll, token) holds.
            throw new \RuntimeException($this->l->t('A vote has already been cast'));
        }
    }

    public function hasCurrentUserVoted(int $pollId, #[\SensitiveParameter] string $uid): bool {
        // the token next to the account of the request would lead to the vote in the database
        return TraceArguments::without(
            fn () => $this->voteMapper->hasVoted($pollId, $this->anonymizer->tokenFor($pollId, $uid))
        );
    }

    /**
     * Turnout for display: one decimal, or as many more as it takes not to contradict the minimum turnout
     * (31 of 47 with a minimum of 66 %: 65.96, not 66).
     */
    private function turnoutPercent(int $voted, int $eligible, int $quorum): float {
        if ($eligible <= 0) {
            return 0.0;
        }
        $digits = 1;
        while ($quorum > 0 && $digits < DisplayRounding::MAX_DIGITS
            && !DisplayRounding::keepsSide($voted * 100, $eligible, $quorum, 1, $digits)) {
            $digits++;
        }
        return round($voted * 100 / $eligible, $digits);
    }

    public function getResults(int $pollId): array {
        $poll = $this->pollMapper->find($pollId);
        $options = $this->optionMapper->findByPoll($pollId);
        $votes = $this->voteMapper->findByPoll($pollId);
        // A closed poll counts against the eligible voters it had when it closed (null: open, or closed
        // before that was stored), whoever joined or left the groups since.
        $known = $poll->getEligibleAtClose() ?? $this->voterService->countForClosing($poll);
        // Whoever voted was eligible, even if they left the group or lost access before the poll closed. When
        // nobody could be found out at all, the number is not made up from the votes.
        $eligibleCount = $known ?? $this->voterService->getEligibleVoterCount($poll);
        if ($known !== null || $eligibleCount > 0) {
            $eligibleCount = max($eligibleCount, count($votes));
        }
        if ($known !== null && $poll->getEligibleAtClose() === null && $poll->getStatus() === Constants::STATUS_OPEN && $poll->isClosed()) {
            // Past the deadline, before the background job: the number of the first result shown is the one
            // that stays, or the verdict could change when somebody joins or leaves until the job runs.
            try {
                $this->pollMapper->keepEligible($pollId, $known);
            } catch (DbException) {
                // app files newer than the schema (see PollMapper::markClosed): shown without being kept
            }
        }

        $result = $this->tallyService->tally(
            $poll->getMode(),
            $options,
            $votes,
            $eligibleCount,
            $poll->getThresholdPercent(),
            $poll->getMaxSelections(),
            $poll->getId()
        );

        // Add the turnout (one vote row per person, only ballots that fit the poll) and the optional minimum turnout.
        $votedCount = $result['countedBallots'];
        unset($result['countedBallots']);
        $quorum = $poll->getQuorumPercent();
        $result['turnout'] = [
            'eligible' => $eligibleCount,
            'voted' => $votedCount,
            'percent' => $this->turnoutPercent($votedCount, $eligibleCount, $quorum),
            // stored ballots that do not fit the poll and were not counted (shown, never silently dropped)
            'invalid' => count($votes) - $votedCount,
        ];
        if ($quorum > 0) {
            $result['quorum'] = [
                'percent' => $quorum,
                // decided on whole counts, never on the rounded percentage
                'reached' => $eligibleCount > 0 && $votedCount * 100 >= $quorum * $eligibleCount,
            ];
            if (!$result['quorum']['reached']) {
                $result = $this->tallyService->withoutDecision($result, $poll->isClosed()
                    ? TallyService::OUTCOME_NOT_VALID
                    : TallyService::OUTCOME_TURNOUT_PENDING);
            }
        }

        return $result;
    }

    /**
     * @return array{Poll, bool} the closed poll, and whether this call closed it (else it was closed before)
     */
    public function closePoll(int $pollId, string $requestUid): array {
        $poll = $this->findFor($pollId, $requestUid);
        if (!$poll->isOwnedBy($requestUid)) {
            throw new \RuntimeException($this->l->t('Only the creator may close the poll'));
        }
        $closedNow = $this->close($poll);
        return [$this->pollMapper->find($pollId), $closedNow];
    }

    /**
     * Closes an open poll (by hand or by the background job) and keeps when it closed and how many
     * eligible voters it had (the number a result shown since the deadline has kept already, see getResults).
     * A deadline that has passed is the time of closing, however late the job runs.
     *
     * @param int|null $eligible the number of eligible voters when it was counted before (the creator's account is
     *     deleted by now and no longer counts)
     * @return bool false when the poll was closed already; nothing changes then
     */
    public function close(Poll $poll, ?int $eligible = null): bool {
        $now = time();
        $deadline = $poll->getClosesAt();
        $closedAt = $deadline !== null && $deadline > 0 ? min($now, $deadline) : $now;
        return $this->pollMapper->markClosed((int)$poll->getId(), $closedAt, $poll->getEligibleAtClose() ?? $eligible ?? $this->voterService->countForClosing($poll));
    }

    /**
     * A poll has a recorded result once it is closed AND at least one vote was cast. Whoever deletes such a poll
     * sends the result to everybody involved first (ResultDistributionService).
     */
    public function hasRecordedResult(Poll $poll): bool {
        return $poll->isClosed()
            && $this->voteMapper->countByPoll($poll->getId()) > 0;
    }

    /** How many votes are lost when the poll is deleted; nothing about what they say or whose they are. */
    public function countVotes(Poll $poll): int {
        return $this->voteMapper->countByPoll((int)$poll->getId());
    }

    /**
     * Deletes a poll with its options and votes. Only the creator may do so. The result of a closed poll goes to all
     * eligible voters BEFORE that (controller and ResultDistributionService), so the record is kept and a result
     * does not block the deletion here.
     *
     * @throws DoesNotExistException when the poll does not exist or $requestUid is not part of it
     * @throws \RuntimeException when the account is not the creator
     */
    public function deletePoll(int $pollId, string $requestUid): void {
        $poll = $this->findFor($pollId, $requestUid);
        if (!$poll->isOwnedBy($requestUid)) {
            throw new \RuntimeException($this->l->t('Only the creator may delete the poll'));
        }
        $this->removePoll($poll);
    }

    /** Deletes a poll with its votes, options and voter list; whether the caller may do so is checked before. */
    public function removePoll(Poll $poll): void {
        $pollId = (int)$poll->getId();
        // The dependent rows first (votes, options, voter list), then the poll itself, in one transaction, so
        // nothing is ever left half deleted.
        $this->db->beginTransaction();
        try {
            $this->voteMapper->deleteByPoll($pollId);
            $this->optionMapper->deleteByPoll($pollId);
            $this->voterMapper->deleteByPoll($pollId);
            $this->pollMapper->delete($poll);
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /**
     * The poll for an account that is part of it (its creator or an eligible voter). For everybody else it
     * does not exist: every request about one poll goes through here before anything else is checked, so no
     * answer tells an outsider that the poll exists or whether it is open.
     *
     * @throws DoesNotExistException
     */
    public function findFor(int $pollId, #[\SensitiveParameter] string $uid): Poll {
        $poll = $this->pollMapper->find($pollId);
        if (!$poll->isOwnedBy($uid) && !$this->voterService->isEligible($poll, $uid)) {
            throw new DoesNotExistException('Poll not found');
        }
        return $poll;
    }
}
