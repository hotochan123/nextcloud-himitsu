<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\VoteMapper;
use OCA\Himitsu\Db\VoterMapper;
use OCP\AppFramework\Utility\ITimeFactory;
use Psr\Log\LoggerInterface;

/**
 * What happens to an account's traces in Himitsu when Nextcloud deletes it: a later account with the same user id
 * is another person and inherits nothing, and no open poll is left that nobody can close.
 *
 * The two methods run in the same request, one before and one after the account is gone.
 */
class AccountDeletionService {
    /** @var array<int, int|null> eligible voters of the account's open polls while it still counted, by poll id */
    private array $eligible = [];

    public function __construct(
        private PollMapper $pollMapper,
        private VoterMapper $voterMapper,
        private VoteMapper $voteMapper,
        private PollService $pollService,
        private VoterService $voterService,
        private AnonymizationService $anonymizer,
        private AccessService $access,
        private NotificationService $notifications,
        private ITimeFactory $time,
        private LoggerInterface $logger,
    ) {
    }

    /**
     * The account still exists, and deleting it can still fail: nothing is changed here that would matter then.
     */
    public function beforeDeletion(#[\SensitiveParameter] string $uid): void {
        $this->eligible = [];
        $this->step('counting voters', function () use ($uid): void {
            foreach ($this->pollMapper->findOpenByOwner($uid) as $poll) {
                $this->eligible[(int)$poll->getId()] = $this->voterService->countForClosing($poll);
            }
        });
        // Past their deadline, but not recorded as closed by the background job yet: their number is final
        $this->step('keeping numbers', function (): void {
            foreach ($this->pollMapper->findExpiredOpen($this->time->getTime()) as $poll) {
                $count = $poll->getEligibleAtClose() === null ? $this->voterService->countForClosing($poll) : null;
                if ($count !== null) {
                    $this->pollMapper->keepEligible((int)$poll->getId(), $count);
                }
            }
        });
    }

    /**
     * Each step on its own: an error in one must stop neither the others nor Nextcloud, which is in the middle of
     * deleting the account.
     */
    public function afterDeletion(#[\SensitiveParameter] string $uid): void {
        $this->step('voting status', fn () => $this->retireTokens($uid));
        $this->step('access list', fn () => $this->access->removeUser($uid));
        $this->step('voter lists', fn () => $this->voterMapper->deleteAccount($uid));
        $this->step('open polls', function () use ($uid): void {
            foreach ($this->pollMapper->findOpenByOwner($uid) as $poll) {
                $this->step('closing a poll', function () use ($poll): void {
                    $id = (int)$poll->getId();
                    $early = !$poll->isClosed(); // else its deadline ended it, only the background job has not run yet
                    if ($this->pollService->close($poll, $this->eligible[$id] ?? null)) {
                        if ($early) {
                            $this->pollMapper->markEndedWithAccount($id);
                        }
                        $this->notifications->clearForPoll($id);
                        $this->notifications->notifyResultsAvailable($poll, $this->voterService->getEligibleVoterUids($poll), $early);
                    }
                });
            }
        });
        $this->step('ownership', fn () => $this->pollMapper->clearOwner($uid));
        $this->eligible = [];
    }

    /**
     * The votes themselves stay untouched: a token changed now would stand out between two database backups
     * and show which vote was this person's. Only the tokens of a later account with this user id differ.
     */
    private function retireTokens(#[\SensitiveParameter] string $uid): void {
        $tokens = [];
        foreach ($this->voteMapper->findPollIdsWithVotes() as $pollId) {
            $tokens[$pollId] = $this->anonymizer->tokenFor($pollId, $uid);
        }
        if ($this->voteMapper->holdsAnyOf($tokens)) {
            $this->anonymizer->retire($uid);
        }
    }

    private function step(string $what, \Closure $do): void {
        try {
            $do();
        } catch (\Throwable $e) {
            // Only the kind of error: message and trace could hold the account next to a token.
            $this->logger->error('Himitsu: "{step}" failed while an account was deleted ({error})', [
                'app' => 'himitsu',
                'step' => $what,
                'error' => $e::class,
            ]);
        }
    }
}
