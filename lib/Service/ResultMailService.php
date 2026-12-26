<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\AppInfo\Application;
use OCA\Himitsu\Db\Poll;
use OCP\IConfig;
use OCP\IL10N;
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
 * Nextcloud-Sprache (IFactory::getUserLanguage) und den Schließtag nach ihrer
 * Region und Zeitzone, Zahlen nach ihrer Region; Inhalte werden je Sprache, Region und Schließtag einmal gebaut.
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
        private ReaderDate $readerDate,
        private IConfig $config,
    ) {
    }

    /**
     * Schickt jeder wahlberechtigten Person mit hinterlegter E-Mail-Adresse das
     * Ergebnis (HTML-Übersicht + CSV-Anhang) in ihrer Sprache. Best effort:
     * fehlende Adresse oder ein Sende-Fehler überspringt nur die eine Person,
     * bricht nicht ab.
     *
     * @param string[] $recipientUids
     * @return string[] the accounts whose mail was sent
     */
    public function broadcast(Poll $poll, array $results, array $recipientUids): array {
        $sent = [];
        /** @var array<string, array{0: IEMailTemplate, 1: mixed}> $built template and attachment per language, region and closing day */
        $built = [];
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
                $closedOn = $this->readerDate->day($poll->closingTime(), $uid, $lang);
                $region = $this->readerDate->region($uid, $lang);
                $key = $lang . "\n" . $region . "\n" . $closedOn;
                [$template, $attachment] = $built[$key] ??= $this->buildMail($poll, $results, $this->l10n($lang), $closedOn, $region);
                $message = $this->mailer->createMessage();
                $message->setTo([$email => $user->getDisplayName()]);
                $message->useTemplate($template);
                $message->attach($attachment);
                // an unreachable mail server or an invalid address does not throw: send() returns the address
                if ($this->mailer->send($message) !== []) {
                    throw new \RuntimeException('Nextcloud could not send the mail');
                }
                $sent[] = $uid;
            } catch (\Throwable $e) {
                // Eine fehlgeschlagene Mail darf die anderen nicht verhindern.
                $this->logger->warning('Himitsu: Ergebnis-Mail an {uid} fehlgeschlagen: {msg}', [
                    'uid' => $uid,
                    'msg' => $e->getMessage(),
                    'exception' => $e,
                ]);
            }
        }
        // with this mode Nextcloud accepts every mail and sends none
        return $this->config->getSystemValueString('mail_smtpmode', 'smtp') === 'null' ? [] : $sent;
    }

    /**
     * Kurzfassung des Ergebnisses für die In-App-Benachrichtigung von $uid
     * (Fallback für alle ohne E-Mail), in der Sprache dieser Person.
     *
     * @param bool $mailed the full result was mailed to $uid
     */
    public function summaryFor(string $uid, Poll $poll, array $results, bool $mailed): string {
        $lang = $this->l10nFactory->getUserLanguage($this->userManager->get($uid));
        return $this->textSummary($poll, $results, $this->l10n($lang), $mailed, $this->readerDate->region($uid, $lang));
    }

    /**
     * Kurzfassung des Ergebnisses: Beteiligung, Urteil und, wenn sie verschickt wurde, Hinweis auf die Mail, als ganze Sätze.
     */
    public function textSummary(Poll $poll, array $results, IL10N $l, bool $mailed, string $region = ''): string {
        $parts = array_map(fn (string $part) => $part . '.', $this->turnoutParts($results, $l, $region));
        $outcome = ResultText::line($results, $l, $region);
        if ($outcome !== '') {
            $parts[] = $outcome;
        }
        if ($mailed) {
            $parts[] = $l->t('Full result including CSV by email.');
        }
        return implode(' ', $parts);
    }

    private function l10n(string $lang): IL10N {
        return $this->l10nByLanguage[$lang] ??= $this->l10nFactory->get(Application::APP_ID, $lang);
    }

    /**
     * @return array{0: IEMailTemplate, 1: mixed} template (with subject) and CSV attachment in the language of $l
     */
    private function buildMail(Poll $poll, array $results, IL10N $l, string $closedOn, string $region): array {
        $csv = $this->exportService->toCsv($poll, $results, $l, $closedOn, $region);
        $attachment = $this->mailer->createAttachment(
            $csv,
            $l->t('poll-%s-result.csv', [(string)$poll->getId()]),
            'text/csv; charset=UTF-8'
        );
        $template = $this->buildTemplate($poll, $results, $l, $closedOn, $region);
        // IMessage::useTemplate() takes the subject from the template, so it belongs there.
        $template->setSubject($l->t('Result: %s (poll was deleted)', [$poll->getTitle()]));
        return [$template, $attachment];
    }

    private function buildTemplate(Poll $poll, array $results, IL10N $l, string $closedOn, string $region): IEMailTemplate {
        $template = $this->mailer->createEMailTemplate('himitsu.ResultDistribution', [
            'title' => $poll->getTitle(),
        ]);
        $template->addHeader();
        $template->addHeading($l->t('Result: %s', [$poll->getTitle()]));
        $template->addBodyText(
            $l->t('This poll was deleted. So that the result is kept, you get it here — as an overview below and as a CSV file attached.')
        );
        $meta = implode(' · ', array_filter([
            $l->t('Mode: %s', [ResultText::mode((string)$poll->getMode(), $l)]),
            ResultText::closed($poll, $l, $closedOn),
            ...$this->turnoutParts($results, $l, $region),
        ]));
        if (isset($results['quorum'])) {
            $q = $results['quorum'];
            $meta .= ' · ' . (($q['reached'] ?? false)
                ? $l->t('Minimum turnout %s %% reached', [$q['percent']])
                : $l->t('Minimum turnout %s %% not reached', [$q['percent']]));
        }
        $template->addBodyText($meta);
        $outcome = ResultText::line($results, $l, $region);
        if ($outcome !== '') {
            $template->addBodyText($outcome);
        }
        $lots = ResultText::lots($results, $l);
        if ($lots !== '') {
            $template->addBodyText($lots);
        }
        if (($results['type'] ?? '') === 'multiple_choice' && $results['totalRespondents'] > 0) {
            $template->addBodyText($l->t('Percentages are the share of participants who chose the option. Several choices possible.'));
        }

        foreach ($this->buildItems($results, $l, $region) as $item) {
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
    private function buildItems(array $results, IL10N $l, string $region): array {
        $items = [];
        $number = fn (int|float $value) => ResultText::number($value, $l, $region);
        // "2 of 3 · 66.7 %" as beside the bars of the page
        $share = fn (array $c, int $total) => $total === 0
            ? $l->n('%n vote', '%n votes', 0)
            : $l->t('%1$s of %2$s · %3$s %%', [(string)$c['count'], (string)$total, $number($c['percent'])]);
        $winner = $results['winnerOptionId'] ?? null;
        $leading = $results['leadingOptionIds'] ?? [];
        $tie = ($results['outcome'] ?? null) === TallyService::OUTCOME_TIE;
        switch ($results['type'] ?? '') {
            case 'multiple_choice':
                foreach ($results['counts'] as $c) {
                    $most = $c['optionId'] === $results['mostChosenOptionId'];
                    $votes = $share($c, $results['totalRespondents']);
                    $items[] = [
                        'label' => ($most ? '★ ' : '') . $c['text'],
                        'meta' => $most ? $l->t('%s · most votes', [$votes]) : $votes,
                    ];
                }
                break;
            case 'single_choice':
                foreach ($results['counts'] ?? [] as $c) {
                    $votes = $share($c, $results['totalVotes']);
                    $items[] = [
                        'label' => ($c['optionId'] === $winner ? '★ ' : '') . $c['text'],
                        'meta' => match (true) {
                            $c['optionId'] === $winner => $l->t('%s · winner', [$votes]),
                            $tie && in_array($c['optionId'], $leading, true) => $l->t('%s · tied', [$votes]),
                            default => $votes,
                        },
                    ];
                }
                break;
            case 'resistance':
                $threshold = ResultText::threshold($results, $l, $region);
                foreach ($results['options'] ?? [] as $o) {
                    $passed = (bool)($o['passed'] ?? false);
                    $responses = (int)($o['responses'] ?? 0);
                    $meta = $responses === 0 ? $l->t('No responses') : implode(' · ', [
                        $l->t('Avg. resistance %s', [$number($o['averageResistance'])]),
                        $l->n('%n response', '%n responses', $responses),
                        $passed ? $l->t('not above the threshold of %s', [$threshold]) : $l->t('above the threshold of %s', [$threshold]),
                    ]);
                    $items[] = [
                        'label' => ($o['optionId'] === $winner ? '★ ' : '') . $o['text'],
                        'meta' => $tie && in_array($o['optionId'], $leading, true) ? $l->t('%s · tied', [$meta]) : $meta,
                    ];
                }
                break;
            case 'consent':
                foreach ($results['options'] ?? [] as $o) {
                    $passed = (bool)($o['passed'] ?? false);
                    $counts = [(string)($o['yes'] ?? 0), (string)($o['reservation'] ?? 0), (string)($o['objection'] ?? 0)];
                    $items[] = [
                        'label' => ($passed ? '★ ' : '') . $o['text'],
                        'meta' => match (true) {
                            ($o['responses'] ?? null) === 0 => $l->t('No responses'),
                            ResultText::undecided($results) => $l->t('Agree %1$s · concerns %2$s · objection %3$s', $counts),
                            $passed => $l->t('Agree %1$s · concerns %2$s · objection %3$s · passed', $counts),
                            default => $l->t('Agree %1$s · concerns %2$s · objection %3$s · blocked', $counts),
                        },
                    ];
                }
                break;
            case 'ranked_choice':
                $rounds = $results['rounds'] ?? [];
                $final = $rounds !== [] ? end($rounds) : null;
                if (is_array($final)) {
                    $rounds = $l->n('(final round, %n round)', '(final round, %n rounds)', count($rounds));
                    foreach ($final['counts'] ?? [] as $c) {
                        $votes = $final['totalVotes'] === 0
                            ? $l->n('%n vote', '%n votes', 0)
                            : $l->n('%n vote of %1$s · %2$s %%', '%n votes of %1$s · %2$s %%', $c['count'], [(string)$final['totalVotes'], $number($c['percent'])]);
                        $items[] = [
                            'label' => ($c['optionId'] === $winner ? '★ ' : '') . $c['text'],
                            'meta' => $votes . ' ' . $rounds,
                        ];
                    }
                }
                break;
        }
        return $items;
    }

    /** @return string[] turnout and, if there are any, the ballots not counted, without a full stop */
    private function turnoutParts(array $results, IL10N $l, string $region): array {
        if (!isset($results['turnout'])) {
            return [$l->t('Turnout unknown')];
        }
        $t = $results['turnout'];
        $parts = [$l->t('Turnout: %s', [ResultText::turnout($t, $l, $region)])];
        if (($t['invalid'] ?? 0) > 0) {
            $parts[] = $l->n('%n invalid ballot not counted', '%n invalid ballots not counted', (int)$t['invalid']);
        }
        return $parts;
    }
}
