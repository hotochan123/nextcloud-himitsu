<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\AppInfo\Application;
use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCP\IL10N;
use OCP\IUser;
use OCP\IUserManager;
use OCP\L10N\IFactory;
use OCP\Mail\IEMailTemplate;
use OCP\Mail\IMailer;
use Psr\Log\LoggerInterface;

/**
 * Verteilt das (aggregierte, anonyme) Ergebnis einer Abstimmung per E-Mail an
 * alle Wahlberechtigten — als hübsch aufbereitete Übersicht im Body PLUS der
 * CSV-Datei im Anhang. Wird genutzt, bevor eine abgeschlossene Abstimmung mit
 * Ergebnis gelöscht wird, damit der Nachweis erhalten bleibt.
 *
 * Wichtig: pro Empfänger:in wird EINE eigene Nachricht gesendet (nie ein
 * Sammel-To/CC) — sonst würde der Mitglieder-/Wahlberechtigten-Kreis geleakt.
 * Empfänger sind immer ALLE Wahlberechtigten, nie nur die, die abgestimmt haben.
 *
 * Sprache: jede Person bekommt Mail, CSV und Kurzfassung in ihrer eigenen
 * Nextcloud-Sprache (IFactory::getUserLanguage); Inhalte werden je Sprache
 * einmal gebaut.
 */
class ResultMailService {
    /** @var array<string, IL10N> */
    private array $l10nByLanguage = [];

    public function __construct(
        private IMailer $mailer,
        private IUserManager $userManager,
        private ExportService $exportService,
        private LoggerInterface $logger,
        private IFactory $l10nFactory,
    ) {
    }

    /**
     * Schickt jeder wahlberechtigten Person mit hinterlegter E-Mail-Adresse das
     * Ergebnis (HTML-Übersicht + CSV-Anhang) in ihrer Sprache. Best effort:
     * fehlende Adresse oder ein Sende-Fehler überspringt nur die eine Person,
     * bricht nicht ab.
     *
     * @param string[] $recipientUids
     */
    public function broadcast(Poll $poll, array $results, array $recipientUids): void {
        /** @var array<string, array{0: IEMailTemplate, 1: mixed}> $byLanguage template and attachment per language */
        $byLanguage = [];
        foreach (array_unique($recipientUids) as $uid) {
            $user = $this->userManager->get($uid);
            if ($user === null) {
                continue;
            }
            $email = $user->getEMailAddress();
            if ($email === null || $email === '') {
                continue;
            }
            try {
                $lang = $this->l10nFactory->getUserLanguage($user);
                if (!isset($byLanguage[$lang])) {
                    $byLanguage[$lang] = $this->buildMail($poll, $results, $this->l10n($lang));
                }
                [$template, $attachment] = $byLanguage[$lang];
                $message = $this->mailer->createMessage();
                $message->setTo([$email => $user->getDisplayName()]);
                $message->useTemplate($template);
                $message->attach($attachment);
                $this->mailer->send($message);
            } catch (\Throwable $e) {
                // Eine fehlgeschlagene Mail darf die anderen nicht verhindern.
                $this->logger->warning('Himitsu: Ergebnis-Mail an {uid} fehlgeschlagen: {msg}', [
                    'uid' => $uid,
                    'msg' => $e->getMessage(),
                    'exception' => $e,
                ]);
            }
        }
    }

    /**
     * Kurzfassung des Ergebnisses für die In-App-Benachrichtigung von $uid
     * (Fallback für alle ohne E-Mail), in der Sprache dieser Person.
     */
    public function summaryFor(string $uid, Poll $poll, array $results): string {
        return $this->textSummary($poll, $results, $this->l10nFor($this->userManager->get($uid)));
    }

    /**
     * Kurzfassung des Ergebnisses: eine Zeile Beteiligung + eine Zeile Kernaussage.
     */
    public function textSummary(Poll $poll, array $results, IL10N $l): string {
        $parts = [$this->turnoutLine($results, $l)];
        $outcome = $this->outcomeLine($results, $l);
        if ($outcome !== '') {
            $parts[] = $outcome;
        }
        $parts[] = $l->t('Full result including CSV by email.');
        return implode(' ', $parts);
    }

    /** IL10N of the app in the language of $user (default language without a user). */
    private function l10nFor(?IUser $user): IL10N {
        return $this->l10n($this->l10nFactory->getUserLanguage($user));
    }

    private function l10n(string $lang): IL10N {
        return $this->l10nByLanguage[$lang] ??= $this->l10nFactory->get(Application::APP_ID, $lang);
    }

    /**
     * @return array{0: IEMailTemplate, 1: mixed} template (with subject) and CSV attachment in the language of $l
     */
    private function buildMail(Poll $poll, array $results, IL10N $l): array {
        $csv = $this->exportService->toCsv($poll, $results, $l);
        $attachment = $this->mailer->createAttachment(
            $csv,
            $l->t('poll-%s-result.csv', [(string)$poll->getId()]),
            'text/csv; charset=UTF-8'
        );
        $template = $this->buildTemplate($poll, $results, $l);
        // IMessage::useTemplate() takes the subject from the template, so it belongs there.
        $template->setSubject($l->t('Result: %s (poll was deleted)', [$poll->getTitle()]));
        return [$template, $attachment];
    }

    private function modeLabel(string $mode, IL10N $l): string {
        return match ($mode) {
            Constants::MODE_SIMPLE_MAJORITY => $l->t('Simple majority'),
            Constants::MODE_ABSOLUTE_MAJORITY => $l->t('Absolute majority'),
            Constants::MODE_TWO_THIRDS => $l->t('Two-thirds majority'),
            Constants::MODE_RESISTANCE => $l->t('Resistance poll'),
            Constants::MODE_CONSENT => $l->t('Consent'),
            Constants::MODE_MULTIPLE_CHOICE => $l->t('Multiple choice'),
            Constants::MODE_RANKED_CHOICE => $l->t('Ranked choice'),
            default => $mode,
        };
    }

    private function buildTemplate(Poll $poll, array $results, IL10N $l): IEMailTemplate {
        $template = $this->mailer->createEMailTemplate('himitsu.ResultDistribution', [
            'title' => $poll->getTitle(),
        ]);
        $template->addHeader();
        $template->addHeading($l->t('Result: %s', [$poll->getTitle()]));
        $template->addBodyText(
            $l->t('This poll was deleted by its creator. So that the result is kept, you get it here — as an overview below and as a CSV file attached.')
        );
        $meta = $l->t('Mode: %s', [$this->modeLabel($poll->getMode(), $l)]) . ' · ' . $this->turnoutLine($results, $l);
        if (isset($results['quorum'])) {
            $q = $results['quorum'];
            $meta .= ' · ' . (($q['reached'] ?? false)
                ? $l->t('Quorum %s %% reached', [$q['percent']])
                : $l->t('Quorum %s %% not reached', [$q['percent']]));
        }
        $template->addBodyText($meta);

        foreach ($this->buildItems($results, $l) as $item) {
            // addBodyListItem(text, metaInfo, icon, plainText, plainMetaInfo)
            $template->addBodyListItem($item['label'], $item['meta']);
        }

        $template->addFooter($l->t('Himitsu · secret team polls'));
        return $template;
    }

    /**
     * Ergebniszeilen je Modus (gespiegelt an ExportService, nur aggregiert).
     *
     * @return array<int, array{label: string, meta: string}>
     */
    private function buildItems(array $results, IL10N $l): array {
        $items = [];
        switch ($results['type'] ?? '') {
            case 'single_choice':
            case 'multiple_choice':
                $winner = $results['winnerOptionId'] ?? null;
                foreach ($results['counts'] ?? [] as $c) {
                    $isWinner = $winner !== null && ($c['optionId'] ?? null) === $winner;
                    $votes = $l->n('%n vote', '%n votes', (int)$c['count']);
                    $items[] = [
                        'label' => ($isWinner ? '★ ' : '') . $c['text'],
                        'meta' => $isWinner ? $l->t('%s · ahead', [$votes]) : $votes,
                    ];
                }
                break;
            case 'resistance':
                foreach ($results['options'] ?? [] as $o) {
                    $passed = (bool)($o['passed'] ?? false);
                    $avg = (string)($o['averageResistance'] ?? '–');
                    $responses = (string)($o['responses'] ?? 0);
                    $items[] = [
                        'label' => ($passed ? '★ ' : '') . $o['text'],
                        'meta' => $passed
                            ? $l->t('Avg. resistance %1$s · %2$s responses · within limit', [$avg, $responses])
                            : $l->t('Avg. resistance %1$s · %2$s responses · above the threshold', [$avg, $responses]),
                    ];
                }
                break;
            case 'consent':
                foreach ($results['options'] ?? [] as $o) {
                    $passed = (bool)($o['passed'] ?? false);
                    $counts = [(string)($o['yes'] ?? 0), (string)($o['reservation'] ?? 0), (string)($o['objection'] ?? 0)];
                    $items[] = [
                        'label' => ($passed ? '★ ' : '') . $o['text'],
                        'meta' => $passed
                            ? $l->t('Agree %1$s · concerns %2$s · objection %3$s · passed', $counts)
                            : $l->t('Agree %1$s · concerns %2$s · objection %3$s · blocked', $counts),
                    ];
                }
                break;
            case 'ranked_choice':
                $rounds = $results['rounds'] ?? [];
                $final = $rounds !== [] ? end($rounds) : null;
                if (is_array($final)) {
                    foreach ($final['counts'] ?? [] as $c) {
                        $items[] = [
                            'label' => $c['text'],
                            'meta' => $l->n('%1$s votes (final round, %n round)', '%1$s votes (final round, %n rounds)', count($rounds), [(string)$c['count']]),
                        ];
                    }
                }
                break;
        }
        return $items;
    }

    private function turnoutLine(array $results, IL10N $l): string {
        if (!isset($results['turnout'])) {
            return $l->t('Turnout unknown.');
        }
        $t = $results['turnout'];
        return $l->t('Turnout: %1$s of %2$s (%3$s %%).', [(string)$t['voted'], (string)$t['eligible'], (string)$t['percent']]);
    }

    private function outcomeLine(array $results, IL10N $l): string {
        switch ($results['type'] ?? '') {
            case 'single_choice':
                $winner = $results['winnerOptionId'] ?? null;
                foreach ($results['counts'] ?? [] as $c) {
                    if ($winner !== null && ($c['optionId'] ?? null) === $winner) {
                        $percent = (string)($results['winnerPercent'] ?? 0);
                        return ($results['passed'] ?? false)
                            ? $l->t('Ahead: %1$s (%2$s %%, passed).', [$c['text'], $percent])
                            : $l->t('Ahead: %1$s (%2$s %%, without the required majority).', [$c['text'], $percent]);
                    }
                }
                return '';
            case 'consent':
                $accepted = 0;
                foreach ($results['options'] ?? [] as $o) {
                    if ($o['passed'] ?? false) {
                        $accepted++;
                    }
                }
                return $l->n('%1$s of %n option passed.', '%1$s of %n options passed.', count($results['options'] ?? []), [(string)$accepted]);
            case 'resistance':
                foreach ($results['options'] ?? [] as $o) {
                    if ($o['passed'] ?? false) {
                        return $l->t('Lowest resistance within limit: %s.', [$o['text']]);
                    }
                }
                return $l->t('No option within the resistance limit.');
            default:
                return '';
        }
    }
}
