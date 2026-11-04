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
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IDBConnection;
use OCP\IGroupManager;
use OCP\IL10N;
use OCP\IUserSession;

class PollService {
    public function __construct(
        private PollMapper $pollMapper,
        private PollOptionMapper $optionMapper,
        private VoteMapper $voteMapper,
        private IDBConnection $db,
        private AnonymizationService $anonymizer,
        private TallyService $tallyService,
        private IGroupManager $groupManager,
        private IUserSession $userSession,
        private IL10N $l,
    ) {
    }

    /**
     * Liefert Gruppen und (falls die App "circles" aktiv ist) Circles, in denen
     * der aktuelle Nutzer Mitglied ist -- als mögliche Quelle für Wahlberechtigte.
     */
    public function getEligibleSourcesForCurrentUser(): array {
        $user = $this->userSession->getUser();
        $sources = [];

        if ($user !== null) {
            foreach ($this->groupManager->getUserGroups($user) as $group) {
                $sources[] = [
                    'type' => Constants::SOURCE_GROUP,
                    'id' => $group->getGID(),
                    'label' => $group->getDisplayName(),
                ];
            }
        }

        if (class_exists(\OCA\Circles\CirclesManager::class) && $user !== null) {
            try {
                /** @var \OCA\Circles\CirclesManager $circlesManager */
                $circlesManager = \OCP\Server::get(\OCA\Circles\CirclesManager::class);
                $federatedUser = $circlesManager->getLocalFederatedUser($user->getUID());
                $circlesManager->startSession($federatedUser);
                foreach ($circlesManager->probeCircles() as $circle) {
                    $sources[] = [
                        'type' => Constants::SOURCE_CIRCLE,
                        'id' => $circle->getSingleId(),
                        'label' => $circle->getName(),
                    ];
                }
            } catch (\Throwable) {
                // Circles-App evtl. nicht konfiguriert -> stillschweigend ignorieren.
            }
        }

        return $sources;
    }

    /**
     * @return string[] Mitglieder-UIDs der Quelle (Gruppe oder Circle)
     */
    private function resolveMemberUids(string $sourceType, string $sourceId): array {
        if ($sourceType === Constants::SOURCE_GROUP) {
            $group = $this->groupManager->get($sourceId);
            if ($group === null) {
                return [];
            }
            return array_map(fn ($u) => $u->getUID(), $group->getUsers());
        }

        if ($sourceType === Constants::SOURCE_CIRCLE && class_exists(\OCA\Circles\CirclesManager::class)) {
            try {
                /** @var \OCA\Circles\CirclesManager $circlesManager */
                $circlesManager = \OCP\Server::get(\OCA\Circles\CirclesManager::class);
                $members = $circlesManager->getMembers($sourceId);
                return array_map(fn ($m) => $m->getUserId(), $members);
            } catch (\Throwable) {
                return [];
            }
        }

        return [];
    }

    public function isEligible(Poll $poll, string $uid): bool {
        return in_array($uid, $this->resolveMemberUids($poll->getSourceType(), $poll->getSourceId()), true);
    }

    public function getEligibleVoterCount(Poll $poll): int {
        return count($this->resolveMemberUids($poll->getSourceType(), $poll->getSourceId()));
    }

    /**
     * @return string[] UIDs aller Wahlberechtigten dieser Abstimmung
     */
    public function getEligibleVoterUids(Poll $poll): array {
        return $this->resolveMemberUids($poll->getSourceType(), $poll->getSourceId());
    }

    /**
     * @param string[] $optionTexts
     */
    public function createPoll(
        string $title,
        string $description,
        string $mode,
        string $sourceType,
        string $sourceId,
        string $ownerUid,
        array $optionTexts,
        int $thresholdPercent = 0,
        int $maxSelections = 0,
        int $quorumPercent = 0,
        ?int $closesAt = null,
        bool $hideResults = false,
    ): Poll {
        if (!in_array($mode, Constants::ALL_MODES, true)) {
            throw new \InvalidArgumentException($this->l->t('Invalid voting method'));
        }

        // --- Eingaben validieren/normalisieren (Server ist die Autorität) ---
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

        if ($thresholdPercent < 0 || $thresholdPercent > 100) {
            throw new \InvalidArgumentException($this->l->t('The threshold must be between 0 and 100'));
        }
        if ($quorumPercent < 0 || $quorumPercent > 100) {
            throw new \InvalidArgumentException($this->l->t('The minimum turnout must be between 0 and 100'));
        }
        // Frist (optional): 0/null = keine; sonst muss sie in der Zukunft liegen.
        if ($closesAt !== null && $closesAt <= 0) {
            $closesAt = null;
        }
        if ($closesAt !== null && $closesAt <= time()) {
            throw new \InvalidArgumentException($this->l->t('The deadline must be in the future'));
        }

        // Optionen trimmen, leere verwerfen, Anzahl + Länge begrenzen.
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

        // Mehrfachauswahl: max. gleichzeitig wählbare Optionen festlegen.
        // Zulässiger Bereich: 2 .. Anzahl Optionen. Ohne Angabe (<=0) = alle
        // Optionen wählbar (kein wirksames Limit). Werte werden geklemmt.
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
        $poll->setSourceType($sourceType);
        $poll->setSourceId($sourceId);
        $poll->setOwnerUid($ownerUid);
        $poll->setStatus(Constants::STATUS_OPEN);
        $poll->setThresholdPercent($thresholdPercent);
        $poll->setMaxSelections($storedMaxSelections);
        $poll->setQuorumPercent($quorumPercent);
        $poll->setHideResults($hideResults ? 1 : 0);
        $poll->setCreatedAt(time());
        $poll->setClosesAt($closesAt);
        $poll = $this->pollMapper->insert($poll);

        foreach (array_values($optionTexts) as $i => $text) {
            $option = new PollOption();
            $option->setPollId($poll->getId());
            $option->setText($text);
            $option->setPosition($i);
            $this->optionMapper->insert($option);
        }

        return $poll;
    }

    /**
     * Nimmt eine Stimme entgegen. Wirft bei fehlender Berechtigung oder
     * bereits abgegebener Stimme eine Exception.
     */
    public function castVote(int $pollId, string $uid, array $payload): void {
        $poll = $this->pollMapper->find($pollId);

        if ($poll->getStatus() !== Constants::STATUS_OPEN) {
            throw new \RuntimeException($this->l->t('The poll is already closed'));
        }
        if (!$this->isEligible($poll, $uid)) {
            throw new \RuntimeException($this->l->t('Not eligible to vote in this poll'));
        }

        $tokenHash = $this->anonymizer->tokenFor($pollId, $uid);
        if ($this->voteMapper->hasVoted($pollId, $tokenHash)) {
            throw new \RuntimeException($this->l->t('A vote has already been cast'));
        }

        // Mehrfachauswahl: Auswahl deduplizieren und Obergrenze durchsetzen
        // (Serverseitige Absicherung – die UI begrenzt bereits, aber ein
        // manipuliertes Payload darf die Grenze nicht umgehen).
        if ($poll->getMode() === Constants::MODE_MULTIPLE_CHOICE) {
            $selected = $payload['selected'] ?? [];
            if (!is_array($selected)) {
                $selected = [];
            }
            $selected = array_values(array_unique(array_map('intval', $selected)));
            if (count($selected) < 1) {
                throw new \RuntimeException($this->l->t('Please pick at least one option'));
            }
            $max = $poll->getMaxSelections();
            if ($max > 0 && count($selected) > $max) {
                throw new \RuntimeException($this->l->t('Too many options picked (at most %s)', [$max]));
            }
            $payload['selected'] = $selected;
        }

        $vote = new Vote();
        $vote->setPollId($pollId);
        $vote->setTokenHash($tokenHash);
        $vote->setPayload(json_encode($payload, JSON_THROW_ON_ERROR));
        $vote->setCreatedAt(time());
        $this->voteMapper->insert($vote);
    }

    public function hasCurrentUserVoted(int $pollId, string $uid): bool {
        $tokenHash = $this->anonymizer->tokenFor($pollId, $uid);
        return $this->voteMapper->hasVoted($pollId, $tokenHash);
    }

    public function getResults(int $pollId): array {
        $poll = $this->pollMapper->find($pollId);
        $options = $this->optionMapper->findByPoll($pollId);
        $votes = $this->voteMapper->findByPoll($pollId);
        $eligibleCount = $this->getEligibleVoterCount($poll);

        $result = $this->tallyService->tally(
            $poll->getMode(),
            $options,
            $votes,
            $eligibleCount,
            $poll->getThresholdPercent()
        );

        // Beteiligung (eine Vote-Zeile je Person) + optionales Quorum anhängen.
        $votedCount = count($votes);
        $percent = $eligibleCount > 0 ? round($votedCount / $eligibleCount * 100, 1) : 0.0;
        $result['turnout'] = [
            'eligible' => $eligibleCount,
            'voted' => $votedCount,
            'percent' => $percent,
        ];
        $quorum = $poll->getQuorumPercent();
        if ($quorum > 0) {
            $result['quorum'] = [
                'percent' => $quorum,
                'reached' => $percent >= $quorum,
            ];
        }

        return $result;
    }

    public function closePoll(int $pollId, string $requestUid): Poll {
        $poll = $this->pollMapper->find($pollId);
        if ($poll->getOwnerUid() !== $requestUid) {
            throw new \RuntimeException($this->l->t('Only the creator may close the poll'));
        }
        $poll->setStatus(Constants::STATUS_CLOSED);
        return $this->pollMapper->update($poll);
    }

    /**
     * Eine Abstimmung ist "mit Ergebnis" — und damit geschützt — sobald sie
     * abgeschlossen ist UND mindestens eine Stimme abgegeben wurde. So ein
     * verbindliches Ergebnis bleibt als Nachweis erhalten (nicht löschbar).
     */
    public function hasRecordedResult(Poll $poll): bool {
        return $poll->getStatus() === Constants::STATUS_CLOSED
            && $this->voteMapper->countByPoll($poll->getId()) > 0;
    }

    /**
     * Löscht eine Abstimmung inkl. ihrer Optionen und Stimmen (Cascade).
     * Nur die Ersteller:in darf löschen. Ein etwaiges abgeschlossenes Ergebnis
     * wird VORHER an alle Wahlberechtigten verteilt (Controller + ResultMailService),
     * damit der Nachweis erhalten bleibt — daher hier keine Ergebnis-Sperre.
     *
     * @throws DoesNotExistException wenn es die Abstimmung nicht gibt
     * @throws \RuntimeException      bei fehlender Berechtigung
     */
    public function deletePoll(int $pollId, string $requestUid): void {
        $poll = $this->pollMapper->find($pollId);
        if ($poll->getOwnerUid() !== $requestUid) {
            throw new \RuntimeException($this->l->t('Only the creator may delete the poll'));
        }
        // Cascade atomar: erst abhängige Zeilen (Stimmen, Optionen), dann die
        // Abstimmung selbst — in einer Transaktion, damit kein Teilzustand entsteht.
        $this->db->beginTransaction();
        try {
            $this->voteMapper->deleteByPoll($pollId);
            $this->optionMapper->deleteByPoll($pollId);
            $this->pollMapper->delete($poll);
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /**
     * @throws DoesNotExistException
     */
    public function find(int $pollId): Poll {
        return $this->pollMapper->find($pollId);
    }
}
