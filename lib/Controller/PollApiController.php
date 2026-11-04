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
use OCA\Himitsu\Service\ResultMailService;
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
        private PollMapper $pollMapper,
        private PollOptionMapper $optionMapper,
        private IUserSession $userSession,
        private IGroupManager $groupManager,
        private AccessService $accessService,
        private NotificationService $notificationService,
        private ExportService $exportService,
        private ResultMailService $resultMailService,
        private IL10N $l,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    private function uid(): string {
        return $this->userSession->getUser()?->getUID() ?? '';
    }

    /**
     * Liefert eine 403-Antwort, wenn die App für den aktuellen Nutzer gesperrt ist,
     * sonst null. Aufruf am Anfang jeder Endpunkt-Methode.
     */
    private function denyIfNoAccess(): ?DataResponse {
        if (!$this->accessService->isUserAllowed($this->userSession->getUser())) {
            return new DataResponse(['error' => $this->l->t('No access to Himitsu')], Http::STATUS_FORBIDDEN);
        }
        return null;
    }

    #[NoAdminRequired]
    public function eligibleSources(): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        return new DataResponse($this->pollService->getEligibleSourcesForCurrentUser());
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
                $this->pollService->getEligibleSourcesForCurrentUser(),
                fn ($s) => $s['type'] === 'circle'
            ),
            'id'
        );

        $polls = $this->pollMapper->findAllVisibleTo($groupIds, $circleIds, $uid);

        $result = array_map(function ($poll) use ($uid) {
            $data = $poll->jsonSerialize();
            $data['isOwner'] = $poll->getOwnerUid() === $uid;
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
        string $sourceType,
        string $sourceId,
        array $options,
        int $thresholdPercent = 0,
        int $maxSelections = 0,
        int $quorumPercent = 0,
        int $closesAt = 0,
        bool $hideResults = false,
    ): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->createPoll(
                $title,
                $description,
                $mode,
                $sourceType,
                $sourceId,
                $this->uid(),
                $options,
                $thresholdPercent,
                $maxSelections,
                $quorumPercent,
                $closesAt > 0 ? $closesAt : null,
                $hideResults
            );
            // Wahlberechtigte (außer Ersteller:in) über die neue Abstimmung informieren.
            $recipients = array_values(array_filter(
                $this->pollService->getEligibleVoterUids($poll),
                fn ($recipientUid) => $recipientUid !== $this->uid()
            ));
            $this->notificationService->notifyNewPoll($poll, $recipients);
            return new DataResponse($poll->jsonSerialize(), Http::STATUS_CREATED);
        } catch (\InvalidArgumentException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }
    }

    #[NoAdminRequired]
    public function show(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->find($id);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }

        $uid = $this->uid();
        $isEligible = $this->pollService->isEligible($poll, $uid);
        // Sichtbarkeit wie in index()/results(): nur Beteiligte (Wahlberechtigte
        // oder Ersteller:in) dürfen Poll-Inhalte sehen. 404 statt 403, damit
        // Fremde die Existenz einer Abstimmung nicht per ID-Enumeration bestätigen.
        if ($poll->getOwnerUid() !== $uid && !$isEligible) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }

        $data = $poll->jsonSerialize();
        $data['options'] = $this->optionMapper->findByPoll($id);
        $data['isOwner'] = $poll->getOwnerUid() === $uid;
        $data['isEligible'] = $isEligible;
        $data['hasVoted'] = $this->pollService->hasCurrentUserVoted($id, $uid);
        // Löschen darf die Ersteller:in immer. Liegt ein abgeschlossenes Ergebnis
        // vor, wird es beim Löschen zuvor an alle Wahlberechtigten verteilt — das
        // Flag steuert die entsprechende Warnung im Bestätigungsdialog.
        $data['canDelete'] = $data['isOwner'];
        $data['deleteDistributesResult'] = $data['isOwner'] && $this->pollService->hasRecordedResult($poll);

        return new DataResponse($data);
    }

    #[NoAdminRequired]
    #[UserRateLimit(limit: 60, period: 3600)]
    public function vote(int $id, array $payload): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $this->pollService->castVote($id, $this->uid(), $payload);
            return new DataResponse(['success' => true]);
        } catch (\RuntimeException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_FORBIDDEN);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
    }

    /**
     * Gemeinsames Gate für Ergebnis-Zugriff (Anzeige + Export):
     * nur Beteiligte (Wahlberechtigte oder Ersteller:in). Zeitpunkt:
     *  - hide_results = 1: erst NACH Schließung der Abstimmung (für alle, auch
     *    Ersteller:in – kein Live-Zwischenstand, verhindert Beeinflussung),
     *  - sonst: nach Schließung ODER sobald man selbst abgestimmt hat.
     */
    private function denyResultsAccess(Poll $poll, int $id, string $uid): ?DataResponse {
        if ($poll->getOwnerUid() !== $uid && !$this->pollService->isEligible($poll, $uid)) {
            return new DataResponse(['error' => $this->l->t('No access to this poll')], Http::STATUS_FORBIDDEN);
        }
        if ($poll->getStatus() !== Constants::STATUS_CLOSED) {
            if ($poll->getHideResults() === 1) {
                return new DataResponse(
                    ['error' => $this->l->t('Results are visible only after the poll has ended')],
                    Http::STATUS_FORBIDDEN
                );
            }
            if (!$this->pollService->hasCurrentUserVoted($id, $uid)) {
                return new DataResponse(
                    ['error' => $this->l->t('Results are visible only after you have voted or after closing')],
                    Http::STATUS_FORBIDDEN
                );
            }
        }
        return null;
    }

    #[NoAdminRequired]
    public function results(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->find($id);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
        if ($deny = $this->denyResultsAccess($poll, $id, $this->uid())) {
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
            $poll = $this->pollService->find($id);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
        if ($deny = $this->denyResultsAccess($poll, $id, $this->uid())) {
            return $deny;
        }

        $csv = $this->exportService->toCsv($poll, $this->pollService->getResults($id), $this->l);
        return new DataDownloadResponse($csv, $this->l->t('poll-%s.csv', [(string)$id]), 'text/csv; charset=UTF-8');
    }

    #[NoAdminRequired]
    public function close(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->closePoll($id, $this->uid());
            $this->notificationService->clearForPoll($id);
            $this->notificationService->notifyResultsAvailable($poll, $this->pollService->getEligibleVoterUids($poll));
            return new DataResponse($poll->jsonSerialize());
        } catch (\RuntimeException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_FORBIDDEN);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
    }

    #[NoAdminRequired]
    public function destroy(int $id): DataResponse {
        if ($deny = $this->denyIfNoAccess()) {
            return $deny;
        }
        try {
            $poll = $this->pollService->find($id);
            // Ersteller:in-Prüfung ZUERST — vor jeder Verteilung —, damit Fremde
            // nicht per DELETE einen Ergebnis-Versand auslösen können.
            if ($poll->getOwnerUid() !== $this->uid()) {
                return new DataResponse(['error' => $this->l->t('Not allowed')], Http::STATUS_FORBIDDEN);
            }
            $recipients = $this->pollService->getEligibleVoterUids($poll);
            if ($this->pollService->hasRecordedResult($poll)) {
                // Abgeschlossen + Stimmen: Ergebnis VOR dem Löschen an alle
                // Wahlberechtigten verteilen (E-Mail CSV + Übersicht), alte offene
                // Hinweise entfernen, dann bleibende Ergebnis-Benachrichtigung senden.
                $results = $this->pollService->getResults($id);
                $this->resultMailService->broadcast($poll, $results, $recipients);
                $this->notificationService->clearForPoll($id);
                $this->notificationService->notifyResultsDistributed(
                    $poll,
                    $recipients,
                    fn (string $uid): string => $this->resultMailService->summaryFor($uid, $poll, $results)
                );
            } else {
                // Leere/offene Abstimmung: nur offene Hinweise aufräumen.
                $this->notificationService->clearForPoll($id);
            }
            $this->pollService->deletePoll($id, $this->uid());
            return new DataResponse(['success' => true]);
        } catch (\RuntimeException $e) {
            return new DataResponse(['error' => $e->getMessage()], Http::STATUS_FORBIDDEN);
        } catch (DoesNotExistException) {
            return new DataResponse(['error' => $this->l->t('Not found')], Http::STATUS_NOT_FOUND);
        }
    }
}
