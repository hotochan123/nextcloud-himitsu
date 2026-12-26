<?php

declare(strict_types=1);

namespace OCA\Himitsu\Controller;

use OCA\Himitsu\AppInfo\Application;
use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\PollMapper;
use OCA\Himitsu\Db\PollOptionMapper;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Service\AccessService;
use OCA\Himitsu\Service\ExportService;
use OCA\Himitsu\Service\NotificationService;
use OCA\Himitsu\Service\PollService;
use OCA\Himitsu\Service\ReaderDate;
use OCA\Himitsu\Service\ResultDistributionService;
use OCA\Himitsu\Service\VoterService;
use OCP\AppFramework\ApiController;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\DataResponse;
use OCP\IGroupManager;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IUserSession;

class PollApiController extends ApiController {
    public function __construct(
        IRequest $request,
        private PollService $pollService,
        private VoterService $voterService,
        private PollMapper $pollMapper,
        private PollOptionMapper $optionMapper,
        private IUserSession $userSession,
        private IGroupManager $groupManager,
        private AccessService $accessService,
        private NotificationService $notificationService,
        private ExportService $exportService,
        private ResultDistributionService $distribution,
        private IL10N $l,
        private ReaderDate $readerDate,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    private function uid(): string {
        return $this->userSession->getUser()?->getUID() ?? '';
    }

    /**
     * A 403 answer when the current user may not use the app, else null. Every endpoint method calls it first.
     * The header tells the client that access was withdrawn (src/access.js); every other 403 goes without it.
     */
    private function denyIfNoAccess(): ?DataResponse {
        if (!$this->accessService->isUserAllowed($this->userSession->getUser())) {
            return new DataResponse(['error' => $this->l->t('No access to Himitsu')], Http::STATUS_FORBIDDEN, ['X-Himitsu-Access' => 'none']);
        }
        return null;
    }

    #[NoAdminRequired]
    public function eligibleSources(): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        // the own account first, so the creator can list themselves (the people search never finds it)
        $sources = $this->voterService->getEligibleSourcesForCurrentUser();
        $own = $this->voterService->ownVoterEntry();
        if ($own !== null) {
            array_unshift($sources, $own + ['self' => true]);
        }
        return new DataResponse($sources);
    }

    #[NoAdminRequired]
    public function index(): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        $uid = $this->uid();
        $user = $this->userSession->getUser();
        $groupIds = $user !== null ? array_map(fn ($g) => $g->getGID(), $this->groupManager->getUserGroups($user)) : [];
        $circleIds = array_column(
            array_filter(
                $this->voterService->getEligibleSourcesForCurrentUser(),
                fn ($s) => $s['type'] === 'circle'
            ),
            'id'
        );

        $listedIds = $this->voterService->listedPollIds($groupIds, $circleIds, $uid);
        $polls = $this->pollMapper->findAllVisibleTo($groupIds, $circleIds, $uid, $listedIds);
        $listed = array_fill_keys($listedIds, true);

        $result = array_map(function ($poll) use ($uid, $listed) {
            $data = $poll->jsonSerialize();
            $data['isOwner'] = $poll->isOwnedBy($uid);
            // Whoever sees a poll without having created it is eligible; its creator only when listed. A poll of
            // before the voter list has no entries: there the full check decides.
            $data['isEligible'] = !$data['isOwner'] || isset($listed[$poll->getId()])
                || ($poll->getSourceType() !== Constants::SOURCE_MIXED && $this->voterService->isEligible($poll, $uid));
            $data['hasVoted'] = $this->pollService->hasCurrentUserVoted($poll->getId(), $uid);
            return $data;
        }, $polls);

        return new DataResponse($result);
    }

    #[NoAdminRequired]
    #[UserRateLimit(limit: 30, period: 3600)]
    public function create(
        string $title,
        string $description,
        string $mode,
        array $options,
        array $voters = [],
        string $sourceType = '',
        string $sourceId = '',
        ?int $thresholdPercent = null,
        int $maxSelections = 0,
        int $quorumPercent = 0,
        int $closesAt = 0,
    ): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        // Older clients send one group or Circle as sourceType/sourceId.
        if ($voters === [] && $sourceType !== '') {
            $voters = [['type' => $sourceType, 'id' => $sourceId]];
        }
        try {
            $poll = $this->pollService->createPoll(
                $title,
                $description,
                $mode,
                $voters,
                $this->uid(),
                $options,
                $thresholdPercent,
                $maxSelections,
                $quorumPercent,
                $closesAt > 0 ? $closesAt : null
            );
            // Tell the eligible voters (except the creator) about the new poll.
            $recipients = array_values(array_filter(
                $this->voterService->getEligibleVoterUids($poll),
                fn ($recipientUid) => $recipientUid !== $this->uid()
            ));
            $this->notificationService->notifyNewPoll($poll, $recipients);
            return new DataResponse($poll->jsonSerialize(), Http::STATUS_CREATED);
        } catch (\InvalidArgumentException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }
    }

    /**
     * People search of the create wizard: Nextcloud's sharing search for accounts, so the
     * admin's sharing settings apply.
     */
    #[NoAdminRequired]
    #[UserRateLimit(limit: 300, period: 3600)]
    public function searchPeople(string $search = ''): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        return new DataResponse($this->voterService->searchPeople($search));
    }

    /**
     * Number of distinct eligible voters of a voter list, checked as on create (without
     * the minimum), so the wizard can say whether the vote would stay secret, and how many of the
     * picked accounts do not count.
     */
    #[NoAdminRequired]
    #[UserRateLimit(limit: 300, period: 3600)]
    public function countVoters(array $voters = []): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $entries = $this->voterService->normalizeVoters($voters);
            return new DataResponse($this->voterService->countVoters($entries));
        } catch (\InvalidArgumentException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }
    }

    #[NoAdminRequired]
    public function show(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        $uid = $this->uid();
        try {
            $poll = $this->pollService->findFor($id, $uid);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
        // whoever is part of the poll without having created it is eligible (findFor)
        $isEligible = !$poll->isOwnedBy($uid) || $this->voterService->isEligible($poll, $uid);

        $data = $poll->jsonSerialize();
        $data['options'] = $this->optionMapper->findByPoll($id);
        // Who the poll is for (groups, Circles, single people) – never who voted.
        $data['voters'] = $this->voterService->getVoterEntries($poll);
        $data['isOwner'] = $poll->isOwnedBy($uid);
        $data['isEligible'] = $isEligible;
        $data['hasVoted'] = $this->pollService->hasCurrentUserVoted($id, $uid);
        // The creator may always delete. A recorded result goes to all eligible voters before that; the flag
        // controls the warning about it in the confirm dialog.
        $data['canDelete'] = $data['isOwner'];
        $data['deleteDistributesResult'] = $data['isOwner'] && $this->pollService->hasRecordedResult($poll);

        return new DataResponse($data);
    }

    #[NoAdminRequired]
    #[UserRateLimit(limit: 60, period: 3600)]
    public function vote(int $id, #[\SensitiveParameter] array $payload): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $this->pollService->castVote($id, $this->uid(), $payload);
            return new DataResponse(['success' => true]);
        } catch (\InvalidArgumentException $e) {
            // a ballot that does not fit the poll; the message names the kind of fault, never the ballot
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        } catch (\RuntimeException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_FORBIDDEN);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
    }

    /**
     * The one gate to the results (view and export) for those who are part of the poll (findFor): only once the
     * poll is closed (or its deadline has passed). An interim result would give away single votes: whoever reads it
     * before and after a vote sees that vote in the difference.
     */
    private function denyOpenResults(Poll $poll): ?DataResponse {
        if (!$poll->isClosed()) {
            return new DataResponse(
                ['error' => $this->l->t('Results are visible only after the poll has ended')],
                Http::STATUS_FORBIDDEN
            );
        }
        return null;
    }

    #[NoAdminRequired]
    public function results(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->findFor($id, $this->uid());
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
        if ($deny = $this->denyOpenResults($poll)) {
            return $deny;
        }

        return new DataResponse($this->pollService->getResults($id));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function exportResults(int $id): DataResponse|DataDownloadResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->findFor($id, $this->uid());
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
        if ($deny = $this->denyOpenResults($poll)) {
            return $deny;
        }

        $closedOn = $this->readerDate->day($poll->closingTime(), $this->uid(), $this->l->getLanguageCode());
        $region = $this->readerDate->region($this->uid(), $this->l->getLanguageCode());
        $csv = $this->exportService->toCsv($poll, $this->pollService->getResults($id), $this->l, $closedOn, $region);
        return new DataDownloadResponse($csv, $this->l->t('poll-%s.csv', [(string)$id]), 'text/csv; charset=UTF-8');
    }

    #[NoAdminRequired]
    public function close(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            [$poll, $closedNow] = $this->pollService->closePoll($id, $this->uid());
            // Closed before (another tab, the background job): everybody has been told.
            if ($closedNow) {
                $this->notificationService->clearForPoll($id);
                $this->notificationService->notifyResultsAvailable($poll, $this->voterService->getEligibleVoterUids($poll));
            }
            return new DataResponse($poll->jsonSerialize());
        } catch (\RuntimeException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_FORBIDDEN);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
    }

    /**
     * The number of votes that deleting the poll destroys, for the creator's delete dialog and for nobody else: the
     * one count of votes there is before a poll ends. On its own and limited, so it is no live view of who votes when;
     * the dialog works without it.
     */
    #[NoAdminRequired]
    #[UserRateLimit(limit: 20, period: 3600)]
    public function votesToLose(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->findFor($id, $this->uid());
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
        if (!$poll->isOwnedBy($this->uid())) {
            return new DataResponse(['error' => $this->l->t('Not allowed')], Http::STATUS_FORBIDDEN);
        }
        return new DataResponse(['votes' => $this->pollService->countVotes($poll)]);
    }

    #[NoAdminRequired]
    public function destroy(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->findFor($id, $this->uid());
            // Check for the creator FIRST, before anything is sent, so nobody else can make a DELETE send the
            // result.
            if (!$poll->isOwnedBy($this->uid())) {
                return new DataResponse(['error' => $this->l->t('Not allowed')], Http::STATUS_FORBIDDEN);
            }
            $recipients = $this->distribution->beforeDeleting($poll, $this->uid());
            $this->pollService->deletePoll($id, $this->uid());
            $this->distribution->afterDeleting($poll, $recipients);
            return new DataResponse(['success' => true]);
        } catch (\RuntimeException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_FORBIDDEN);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
    }
}
