<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Constants;
use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Db\PollOption;
use OCA\Himitsu\Db\Vote;
use OCA\Himitsu\Service\ExportService;
use OCA\Himitsu\Service\ReaderDate;
use OCA\Himitsu\Service\ResultMailService;
use OCA\Himitsu\Service\TallyService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\IConfig;
use OCP\IDateTimeZone;
use OCP\IUser;
use OCP\IUserManager;
use OCP\L10N\IFactory;
use OCP\Mail\IAttachment;
use OCP\Mail\IEMailTemplate;
use OCP\Mail\IMailer;
use OCP\Mail\IMessage;
use PHPUnit\Framework\TestCase;
use Psr\Log\LoggerInterface;

/**
 * The result mail and the notification summary come in each recipient's language:
 * anna (en), bernd (de, informal), carla (de_DE, formal), dora (no address), erik (en, but with a German region).
 */
class ResultMailServiceTest extends TestCase {
    private const LANG = ['anna' => 'en', 'bernd' => 'de', 'carla' => 'de_DE', 'dora' => 'de', 'erik' => 'en'];
    private const RESULTS = [
        'type' => 'single_choice',
        'turnout' => ['voted' => 2, 'eligible' => 4, 'percent' => 50],
        'totalVotes' => 2,
        'counts' => [['optionId' => 1, 'text' => 'Ja', 'count' => 2, 'percent' => 100.0], ['optionId' => 2, 'text' => 'Nein', 'count' => 0, 'percent' => 0.0]],
        'outcome' => 'passed',
        'leadingOptionIds' => [1],
        'winnerOptionId' => 1,
        'leadingPercent' => 100,
        'passed' => true,
    ];

    /** @var array<string, array{subject: string, attachment: string, items: string[], body: string[]}> sent mails by address */
    private array $sent = [];
    private int $templates = 0;
    /** @var array<string, string> address => 'throws' or 'returned': how sending to it fails */
    private array $failing = [];
    private string $smtpMode = 'smtp';
    private int $warnings = 0;
    /** @var array<int, array<string, mixed>> what the mocks were given, by spl_object_id of the mock */
    private array $seen = [];
    private ResultMailService $service;
    private Poll $poll;

    protected function setUp(): void {
        $this->poll = new Poll();
        $this->poll->setId(7);
        $this->poll->setTitle('Tom & Jerry');
        $this->poll->setMode('simple_majority');

        $users = $this->createMock(IUserManager::class);
        $users->method('get')->willReturnCallback(function (string $uid): ?IUser {
            if (!isset(self::LANG[$uid])) {
                return null;
            }
            $u = $this->createMock(IUser::class);
            $u->method('getUID')->willReturn($uid);
            $u->method('getDisplayName')->willReturn(ucfirst($uid));
            $u->method('getEMailAddress')->willReturn($uid === 'dora' ? null : $uid . '@example.org');
            return $u;
        });

        $factory = $this->createMock(IFactory::class);
        $factory->method('getUserLanguage')->willReturnCallback(fn (?IUser $u) => $u ? self::LANG[$u->getUID()] : 'en');
        $factory->method('get')->willReturnCallback(function (string $app, ?string $lang) {
            $this->assertSame('himitsu', $app);
            return match ($lang) {
                'de' => FakeL10n::german(),
                'de_DE' => FakeL10n::germanFormal(),
                default => FakeL10n::english(),
            };
        });

        $mailer = $this->createMock(IMailer::class);
        $mailer->method('createAttachment')->willReturnCallback(function ($data, $name) {
            $a = $this->createMock(IAttachment::class);
            $this->seen[spl_object_id($a)] = ['name' => $name, 'data' => $data];
            return $a;
        });
        $mailer->method('createEMailTemplate')->willReturnCallback(function () {
            $this->templates++;
            $t = $this->createMock(IEMailTemplate::class);
            $id = spl_object_id($t);
            $this->seen[$id] = ['subject' => null, 'items' => [], 'body' => []];
            $t->method('setSubject')->willReturnCallback(function (string $s) use ($id) {
                $this->seen[$id]['subject'] = $s;
            });
            $t->method('addBodyText')->willReturnCallback(function (string $text) use ($id) {
                $this->seen[$id]['body'][] = $text;
            });
            $t->method('addBodyListItem')->willReturnCallback(function (string $text, string $meta = '') use ($id) {
                $this->seen[$id]['items'][] = $text . ' | ' . $meta;
            });
            return $t;
        });
        $mailer->method('createMessage')->willReturnCallback(function () {
            $m = $this->createMock(IMessage::class);
            $id = spl_object_id($m);
            $m->method('setTo')->willReturnCallback(function (array $to) use ($m, $id) {
                $this->seen[$id]['to'] = array_key_first($to);
                return $m;
            });
            $m->method('useTemplate')->willReturnCallback(function ($t) use ($m, $id) {
                $this->seen[$id]['template'] = $this->seen[spl_object_id($t)];
                return $m;
            });
            $m->method('attach')->willReturnCallback(function ($a) use ($m, $id) {
                $this->seen[$id]['attachment'] = $this->seen[spl_object_id($a)];
                return $m;
            });
            return $m;
        });
        $mailer->method('send')->willReturnCallback(function (IMessage $m) {
            $s = $this->seen[spl_object_id($m)];
            switch ($this->failing[$s['to']] ?? '') {
                case 'throws':
                    throw new \RuntimeException('no mail server');
                case 'returned':
                    return [$s['to']];
            }
            $this->assertArrayNotHasKey($s['to'], $this->sent, 'one mail per person');
            $this->sent[$s['to']] = ['subject' => $s['template']['subject'], 'attachment' => $s['attachment']['name'], 'csv' => $s['attachment']['data'], 'items' => $s['template']['items'], 'body' => $s['template']['body']];
            return [];
        });

        $factory->method('localeExists')->willReturn(true);
        // carla lives in Auckland, everybody else in Berlin
        $zones = $this->createMock(IDateTimeZone::class);
        $zones->method('getTimeZone')->willReturnCallback(
            fn (int|false $at = false, ?string $uid = null) => new \DateTimeZone($uid === 'carla' ? 'Pacific/Auckland' : 'Europe/Berlin')
        );

        $config = $this->createMock(IConfig::class);
        $config->method('getUserValue')->willReturnCallback(fn (string $uid) => $uid === 'erik' ? 'de_DE' : '');
        $config->method('getSystemValueString')->willReturnCallback(fn (string $key, string $default = '') => $key === 'mail_smtpmode' ? $this->smtpMode : $default);
        $logger = $this->createMock(LoggerInterface::class);
        $logger->method('warning')->willReturnCallback(function () {
            $this->warnings++;
        });

        $this->service = new ResultMailService($mailer, $users, new ExportService(), $logger, $factory, new ReaderDate($zones, $config, $factory), $config);
    }

    public function testEachRecipientGetsTheMailInTheirLanguage(): void {
        $mailed = $this->service->broadcast($this->poll, self::RESULTS, ['anna', 'bernd', 'carla', 'dora', 'anna', 'ghost']);
        $this->assertSame(['anna', 'bernd', 'carla'], $mailed, 'dora has no address, ghost no account');

        $this->assertSame(['anna@example.org', 'bernd@example.org', 'carla@example.org'], array_keys($this->sent));
        $this->assertSame('Result: Tom & Jerry (poll was deleted)', $this->sent['anna@example.org']['subject']);
        $this->assertSame('poll-7-result.csv', $this->sent['anna@example.org']['attachment']);
        $this->assertStringContainsString("Title;Tom & Jerry\r\n", $this->sent['anna@example.org']['csv']);
        $this->assertSame('★ Ja | 2 of 2 · 100 % · winner', $this->sent['anna@example.org']['items'][0]);
        foreach (['bernd@example.org', 'carla@example.org'] as $de) {
            $this->assertSame('Ergebnis: Tom & Jerry (Abstimmung wurde gelöscht)', $this->sent[$de]['subject']);
            $this->assertSame('abstimmung-7-ergebnis.csv', $this->sent[$de]['attachment']);
            $this->assertStringContainsString("Titel;Tom & Jerry\r\n", $this->sent[$de]['csv']);
            $this->assertSame('★ Ja | 2 von 2 · 100 % · Gewinner', $this->sent[$de]['items'][0]);
        }
        $this->assertSame('Nein | 0 von 2 · 0 %', $this->sent['bernd@example.org']['items'][1]);
        // "Deutsch (Du)" is addressed informally, "Deutsch (Sie)" formally
        $this->assertStringContainsString('bekommst du es hier', $this->sent['bernd@example.org']['body'][0]);
        $this->assertStringContainsString('bekommen Sie es hier', $this->sent['carla@example.org']['body'][0]);
        $this->assertStringNotContainsString(' du ', implode(' ', $this->sent['carla@example.org']['body']));
        // one template per language (en, de, de_DE), not one per person
        $this->assertSame(3, $this->templates);
    }

    public function testMailAndCsvNameTheDayThePollClosedInTheRecipientsTimeZone(): void {
        $this->poll->setStatus(Constants::STATUS_CLOSED);
        $this->poll->setClosesAt(gmmktime(12, 0, 0, 12, 31, 2026));
        // 13:30 on 4 Dec in Berlin, 01:30 on 5 Dec in Auckland
        $this->poll->setClosedAt(gmmktime(12, 30, 0, 12, 4, 2026));
        $this->service->broadcast($this->poll, self::RESULTS, ['anna', 'bernd', 'carla']);
        foreach ([
            'anna' => ['Mode: Simple majority · Closed on 12/4/2026 · Turnout: 2 of 4 (50 %)', "\r\nStatus;Closed on 12/4/2026\r\n"],
            'bernd' => ['Modus: Einfache Mehrheit · Geschlossen am 4.12.2026 · Beteiligung: 2 von 4 (50 %)', "\r\nStatus;Geschlossen am 4.12.2026\r\n"],
            'carla' => ['Modus: Einfache Mehrheit · Geschlossen am 5.12.2026 · Beteiligung: 2 von 4 (50 %)', "\r\nStatus;Geschlossen am 5.12.2026\r\n"],
        ] as $uid => [$meta, $row]) {
            $this->assertContains($meta, $this->sent[$uid . '@example.org']['body']);
            $this->assertStringContainsString($row, $this->sent[$uid . '@example.org']['csv']);
        }
    }

    public function testMailOfAPollClosedBeforeTheTimeWasStoredHasNoDate(): void {
        $this->poll->setStatus(Constants::STATUS_CLOSED);
        $this->poll->setClosesAt(gmmktime(12, 0, 0, 12, 31, 2026));
        $this->service->broadcast($this->poll, self::RESULTS, ['anna', 'bernd']);
        $this->assertContains('Mode: Simple majority · Closed · Turnout: 2 of 4 (50 %)', $this->sent['anna@example.org']['body']);
        $this->assertStringContainsString("\r\nStatus;Geschlossen\r\n", $this->sent['bernd@example.org']['csv']);
    }

    public function testSummaryInTheRecipientsLanguage(): void {
        $this->assertSame(
            'Turnout: 2 of 4 (50 %). Passed: “Ja” has 2 of 2 votes cast (100 %). Full result including CSV by email.',
            $this->service->summaryFor('anna', $this->poll, self::RESULTS, true)
        );
        $this->assertSame(
            'Beteiligung: 2 von 4 (50 %). Angenommen: „Ja“ hat 2 von 2 abgegebenen Stimmen (100 %). Vollständiges Ergebnis samt CSV per E-Mail.',
            $this->service->summaryFor('bernd', $this->poll, self::RESULTS, true)
        );
    }

    public function testSummaryPromisesNoMailThatWasNotSent(): void {
        foreach ([
            'anna' => 'Turnout: 2 of 4 (50 %). Passed: “Ja” has 2 of 2 votes cast (100 %).',
            'dora' => 'Beteiligung: 2 von 4 (50 %). Angenommen: „Ja“ hat 2 von 2 abgegebenen Stimmen (100 %).',
            'carla' => 'Beteiligung: 2 von 4 (50 %). Angenommen: „Ja“ hat 2 von 2 abgegebenen Stimmen (100 %).',
        ] as $uid => $text) {
            $this->assertSame($text, $this->service->summaryFor($uid, $this->poll, self::RESULTS, false));
        }
    }

    public function testAFailedMailDoesNotCountAsSentAndStopsNoOther(): void {
        $this->failing = ['anna@example.org' => 'returned', 'bernd@example.org' => 'throws'];
        $this->assertSame(['carla', 'erik'], $this->service->broadcast($this->poll, self::RESULTS, ['anna', 'bernd', 'carla', 'dora', 'erik']));
        $this->assertSame(['carla@example.org', 'erik@example.org'], array_keys($this->sent));
        $this->assertSame(2, $this->warnings, 'each failure is in the log');
    }

    public function testNobodyIsMailedWhileSendingIsSwitchedOff(): void {
        $this->smtpMode = 'null';
        $this->assertSame([], $this->service->broadcast($this->poll, self::RESULTS, ['anna', 'bernd']));
    }

    public function testSummaryNamesInvalidBallots(): void {
        $r = self::RESULTS;
        $r['turnout']['invalid'] = 1;
        $this->assertStringStartsWith('Turnout: 2 of 4 (50 %). 1 invalid ballot not counted. Passed:', $this->service->summaryFor('anna', $this->poll, $r, true));
        $r['turnout']['invalid'] = 3;
        $this->assertStringStartsWith('Beteiligung: 2 von 4 (50 %). 3 ungültige Stimmzettel nicht gezählt. Angenommen:', $this->service->summaryFor('bernd', $this->poll, $r, true));
    }

    public function testSummaryForAFormalGermanAccount(): void {
        $this->assertSame(
            'Beteiligung: 2 von 4 (50 %). Angenommen: „Ja“ hat 2 von 2 abgegebenen Stimmen (100 %). Vollständiges Ergebnis samt CSV per E-Mail.',
            $this->service->summaryFor('carla', $this->poll, self::RESULTS, true)
        );
    }

    /** Runs one result through mail, notification and CSV in English and German. @return string[] items of the English mail */
    private function assertLineEverywhere(string $en, string $de, array $results): array {
        $this->sent = [];
        $results += ['turnout' => ['voted' => 2, 'eligible' => 4, 'percent' => 50]];
        $this->service->broadcast($this->poll, $results, ['anna', 'bernd']);
        foreach (['anna' => [$en, 'Result'], 'bernd' => [$de, 'Ergebnis']] as $uid => [$line, $header]) {
            $mail = $this->sent[$uid . '@example.org'];
            $this->assertContains($line, $mail['body'], 'mail');
            $this->assertStringContainsString(' ' . $line . ' ', $this->service->summaryFor($uid, $this->poll, $results, true), 'notification');
            $this->assertStringContainsString("\r\n" . $header . ';' . rtrim($line, '.') . "\r\n", $mail['csv'], 'CSV');
        }
        return $this->sent['anna@example.org']['items'];
    }

    /** @param string[] $texts */
    private function tied(array $texts): array {
        $ids = range(1, count($texts));
        return ['type' => 'single_choice', 'outcome' => 'tie', 'leadingOptionIds' => $ids, 'winnerOptionId' => null, 'leadingPercent' => 25.0, 'passed' => false, 'totalVotes' => 4,
            'counts' => array_map(fn ($id, $t) => ['optionId' => $id, 'text' => $t, 'count' => 1, 'percent' => 25.0], $ids, $texts)];
    }

    public function testTieReadsTheSameInMailNotificationAndCsv(): void {
        $items = $this->assertLineEverywhere('Tie between “Ja” and “Nein” – no decision. Each has 1 of 4 votes cast (25 %).', 'Gleichstand zwischen „Ja“ und „Nein“ – keine Entscheidung. Jede davon hat 1 von 4 abgegebenen Stimmen (25 %).', $this->tied(['Ja', 'Nein']));
        $this->assertSame(['Ja | 1 of 4 · 25 % · tied', 'Nein | 1 of 4 · 25 % · tied'], $items);
        $this->assertLineEverywhere('Tie between “A”, “B” and “C” – no decision. Each has 1 of 4 votes cast (25 %).', 'Gleichstand zwischen „A“, „B“ und „C“ – keine Entscheidung. Jede davon hat 1 von 4 abgegebenen Stimmen (25 %).', $this->tied(['A', 'B', 'C']));
        $this->assertLineEverywhere('Tie between 5 options – no decision. Each has 1 of 4 votes cast (25 %).', 'Gleichstand zwischen 5 Optionen – keine Entscheidung. Jede davon hat 1 von 4 abgegebenen Stimmen (25 %).', $this->tied(['A', 'B', 'C', 'D', 'E']));
        // option texts that look like placeholders or a formula stay text
        $this->assertLineEverywhere('Tie between “=1+1” and “100 % %1$s” – no decision. Each has 1 of 4 votes cast (25 %).', 'Gleichstand zwischen „=1+1“ und „100 % %1$s“ – keine Entscheidung. Jede davon hat 1 von 4 abgegebenen Stimmen (25 %).', $this->tied(['=1+1', '100 % %1$s']));
    }

    public function testNoVotesReadsTheSameInMailNotificationAndCsv(): void {
        $none = ['outcome' => 'no_votes', 'leadingOptionIds' => [], 'winnerOptionId' => null];
        $items = $this->assertLineEverywhere('No votes cast.', 'Keine Stimmen abgegeben.', $none
            + ['type' => 'single_choice', 'passed' => false, 'leadingPercent' => 0.0, 'totalVotes' => 0, 'counts' => [['optionId' => 1, 'text' => 'Ja', 'count' => 0, 'percent' => 0.0]]]);
        $this->assertSame(['Ja | 0 votes'], $items);
        $items = $this->assertLineEverywhere('No votes cast.', 'Keine Stimmen abgegeben.', $none
            + ['type' => 'consent', 'options' => [['optionId' => 1, 'text' => 'Plan', 'yes' => 0, 'reservation' => 0, 'objection' => 0, 'responses' => 0, 'passed' => false]]]);
        $this->assertSame(['Plan | No responses'], $items);
        $this->assertStringContainsString("Plan;0;0;0;no responses\r\n", $this->sent['anna@example.org']['csv']);
        $this->assertStringContainsString("Plan;0;0;0;keine Antworten\r\n", $this->sent['bernd@example.org']['csv']);
    }

    public function testAMissedMinimumTurnoutReadsTheSameEverywhereInEveryMethod(): void {
        $count = fn (int $id, string $text, int $n) => ['optionId' => $id, 'text' => $text, 'count' => $n, 'percent' => $n * 50.0];
        $counts = [$count(1, 'A', 2), $count(2, 'B', 0)];
        $types = [
            [['type' => 'single_choice', 'passed' => false, 'leadingPercent' => 100.0, 'totalVotes' => 2, 'counts' => $counts], 'A | 2 of 2 · 100 %', 'A;2;100'],
            [['type' => 'multiple_choice', 'totalRespondents' => 2, 'mostChosenOptionId' => null, 'counts' => $counts],
                'A | 2 of 2 · 100 %', 'A;2;2;100;no'],
            [['type' => 'resistance', 'maxAverageResistanceAllowed' => 5.0, 'options' => [['optionId' => 1, 'text' => 'A', 'averageResistance' => 1.5, 'responses' => 2, 'passed' => true]]],
                'A | Avg. resistance 1.5 · 2 responses · not above the threshold of 5', 'A;1.5;2;yes'],
            [['type' => 'consent', 'options' => [['optionId' => 1, 'text' => 'A', 'yes' => 2, 'reservation' => 0, 'objection' => 0, 'responses' => 2, 'passed' => false]]],
                'A | Agree 2 · concerns 0 · objection 0', 'A;2;0;0;no'],
            [['type' => 'ranked_choice', 'rounds' => [['counts' => $counts, 'totalVotes' => 2]]], 'A | 2 votes of 2 · 100 % (final round, 1 round)', '1;A;2;100;'],
        ];
        foreach ($types as [$r, $item, $row]) {
            $r += ['leadingOptionIds' => [], 'winnerOptionId' => null, 'quorum' => ['percent' => 60, 'reached' => false]];
            $this->assertLineEverywhere('No decision yet – minimum turnout not reached so far.', 'Noch keine Entscheidung – Mindestbeteiligung noch nicht erreicht.', $r + ['outcome' => 'turnout_pending']);
            $items = $this->assertLineEverywhere('Not valid – minimum turnout not reached. No option has won or passed.', 'Nicht gültig – Mindestbeteiligung nicht erreicht. Keine Option hat gewonnen oder ist angenommen.', $r + ['outcome' => 'not_valid']);
            $this->assertSame($item, $items[0]);
            ['anna@example.org' => $en, 'bernd@example.org' => $de] = $this->sent;
            $this->assertStringContainsString("\r\n" . $row . "\r\n", $en['csv']);
            $this->assertStringContainsString("\r\nMinimum turnout;60 % – not reached\r\n", $en['csv']);
            $this->assertStringContainsString("\r\nMindestbeteiligung;60 % – nicht erreicht\r\n", $de['csv']);
            $this->assertStringContainsString(' · Mindestbeteiligung 60 % nicht erreicht', implode("\n", $de['body']));
            $this->assertDoesNotMatchRegularExpression('/★|Gewinner|Gleichstand|Angenommen:|blockiert|Quorum/iu', implode("\n", [...$de['items'], ...$de['body']]));
        }
    }

    public function testRejectedLeaderGetsNoStar(): void {
        $r = $this->tallied(Constants::MODE_ABSOLUTE_MAJORITY, [['optionId' => 1], ['optionId' => 1], ['optionId' => 2], ['optionId' => 3]]);
        $items = $this->assertLineEverywhere('Rejected – no winner: “A” has 2 of 4 votes cast (50 %) — the required threshold was not reached.', 'Abgelehnt – kein Gewinner: „A“ hat 2 von 4 abgegebenen Stimmen (50 %) — die nötige Schwelle wurde nicht erreicht.', $r);
        $this->assertSame('A | 2 of 4 · 50 %', $items[0]);
    }

    public function testResistanceNamesTheLowestOrTheTie(): void {
        $o = fn (int $id, string $text, float $avg, bool $passed) => ['optionId' => $id, 'text' => $text, 'averageResistance' => $avg, 'responses' => 2, 'passed' => $passed];
        $r = ['type' => 'resistance', 'maxAverageResistanceAllowed' => 5.0, 'options' => [$o(1, 'A', 3.0, true), $o(2, 'B', 1.5, true), $o(3, 'C', 1.5, true)]];
        $items = $this->assertLineEverywhere('Passed: “B” has the lowest resistance with an average of 1.5, not above the threshold of 5.', 'Angenommen: „B“ hat mit Ø 1,5 den geringsten Widerstand und liegt nicht über der Schwelle von 5.', $r + ['outcome' => 'passed', 'leadingOptionIds' => [2], 'winnerOptionId' => 2]);
        $this->assertSame(['A | Avg. resistance 3 · 2 responses · not above the threshold of 5', '★ B | Avg. resistance 1.5 · 2 responses · not above the threshold of 5'], array_slice($items, 0, 2));
        $items = $this->assertLineEverywhere('Tie between “B” and “C” – no decision. Each has the lowest resistance with an average of 1.5, not above the threshold of 5.', 'Gleichstand zwischen „B“ und „C“ – keine Entscheidung. Jede davon hat mit Ø 1,5 den geringsten Widerstand und liegt nicht über der Schwelle von 5.', $r + ['outcome' => 'tie', 'leadingOptionIds' => [2, 3], 'winnerOptionId' => null]);
        $this->assertSame('B | Avg. resistance 1.5 · 2 responses · not above the threshold of 5 · tied', $items[1]);
        $this->assertLineEverywhere('No proposal passed: Even the lowest average resistance, 1.5, is above the threshold of 1.', 'Kein Vorschlag angenommen: Selbst der geringste Widerstand liegt mit Ø 1,5 über der Schwelle von 1.', ['maxAverageResistanceAllowed' => 1.0] + $r + ['outcome' => 'rejected', 'leadingOptionIds' => [2, 3], 'winnerOptionId' => null]);
    }

    /** The real tally of a poll with options A, B, C and 4 eligible voters; a ballot that does not fit is not counted. */
    private function tallied(string $mode, array $ballots, int $threshold = 0): array {
        $this->poll->setMode($mode);
        $options = array_map(function (int $id, string $text) {
            $o = new PollOption();
            $o->setId($id);
            $o->setText($text);
            return $o;
        }, [1, 2, 3], ['A', 'B', 'C']);
        $votes = array_map(function (array $ballot) {
            $v = new Vote();
            $v->setPayload(json_encode($ballot));
            return $v;
        }, $ballots);
        return (new TallyService())->tally($mode, $options, $votes, 4, $threshold);
    }

    /** @return array<string, array{0: string, 1: array[], 2: string, 3: string, 4: string, 5: string, 6: string, 7: string}>
     *     mode, ballots, sentence (en, de), method in the CSV (de), first row of mail (en) and CSV (de), row of the header (de) */
    public static function methods(): array {
        $one = [['optionId' => 1], ['optionId' => 1], ['optionId' => 2]];
        $consent = fn (string $a, string $b, string $c) => ['consent' => ['1' => $a, '2' => $b, '3' => $c]];
        return [
            'simple' => ['simple_majority', $one, 'Passed: “A” has 2 of 3 votes cast (66.7 %).', 'Angenommen: „A“ hat 2 von 3 abgegebenen Stimmen (66,7 %).',
                'Einfache Mehrheit', '★ A | 2 of 3 · 66.7 % · winner', 'A;2;66,7', 'Option;Stimmen;Anteil der Stimmen (%)'],
            'absolute' => ['absolute_majority', [['optionId' => 1], ['optionId' => 2], ['optionId' => 3]], 'Tie between “A”, “B” and “C” – no decision. Each has 1 of 3 votes cast (33.3 %).', 'Gleichstand zwischen „A“, „B“ und „C“ – keine Entscheidung. Jede davon hat 1 von 3 abgegebenen Stimmen (33,3 %).',
                'Absolute Mehrheit', 'A | 1 of 3 · 33.3 % · tied', 'A;1;33,3', 'Option;Stimmen;Anteil der Stimmen (%)'],
            'two thirds' => ['two_thirds_majority', $one, 'Passed: “A” has 2 of 3 votes cast (66.7 %).', 'Angenommen: „A“ hat 2 von 3 abgegebenen Stimmen (66,7 %).',
                'Zweidrittelmehrheit', '★ A | 2 of 3 · 66.7 % · winner', 'A;2;66,7', 'Option;Stimmen;Anteil der Stimmen (%)'],
            'one single vote' => ['two_thirds_majority', [['optionId' => 1]], 'Passed: “A” has 1 of 1 vote cast (100 %).', 'Angenommen: „A“ hat 1 von 1 abgegebenen Stimme (100 %).',
                'Zweidrittelmehrheit', '★ A | 1 of 1 · 100 % · winner', 'A;1;100', 'Option;Stimmen;Anteil der Stimmen (%)'],
            'resistance' => ['resistance', [['scores' => ['1' => 2, '2' => 9, '3' => 9]], ['scores' => ['1' => 3, '2' => 9, '3' => 9]]], 'Passed: “A” has the lowest resistance with an average of 2.5, not above the threshold of 2.5.', 'Angenommen: „A“ hat mit Ø 2,5 den geringsten Widerstand und liegt nicht über der Schwelle von 2,5.',
                'Widerstandsabfrage', '★ A | Avg. resistance 2.5 · 2 responses · not above the threshold of 2.5', 'A;2,5;2;ja', 'Option;Ø Widerstand (0-10);Antworten;Nicht über der Schwelle von 2,5'],
            'consent' => ['consent', [$consent('yes', 'yes', 'objection'), $consent('reservation', 'yes', 'yes')], '2 of 3 options passed.', '2 von 3 Optionen angenommen.',
                'Konsent', '★ A | Agree 1 · concerns 1 · objection 0 · passed', 'A;1;1;0;ja', 'Option;Zustimmung;Bedenken;Einspruch;angenommen'],
            'multiple' => ['multiple_choice', [['selected' => [1, 2]], ['selected' => [1]], ['selected' => [3]]], 'Most votes: “A” with 2 of 3 (66.7 %).', 'Meiste Stimmen: „A“ mit 2 von 3 (66,7 %).',
                'Mehrfachauswahl', '★ A | 2 of 3 · 66.7 % · most votes', 'A;2;3;66,7;ja', 'Option;Stimmen;Teilnehmende;Anteil der Teilnehmenden (%);Meiste Stimmen'],
            'ranked' => ['ranked_choice', [['ranking' => [1, 2, 3]], ['ranking' => [1, 2, 3]], ['ranking' => [2, 1, 3]]], 'Winner (instant runoff): “A” wins after 1 round.', 'Gewinner (Instant-Runoff): „A“ setzt sich nach 1 Runde durch.',
                'Rangfolge', '★ A | 2 votes of 3 · 66.7 % (final round, 1 round)', '1;A;2;66,7;', 'Runde;Option;Stimmen;Anteil der Stimmen (%);Scheidet aus'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('methods')]
    public function testEveryMethodReadsTheSameInMailNotificationAndCsv(string $mode, array $ballots, string $en, string $de, string $method, string $item, string $row, string $header): void {
        $r = $this->tallied($mode, $ballots, $mode === 'resistance' ? 25 : 0);
        $items = $this->assertLineEverywhere($en, $de, $r);
        $this->assertSame($item, $items[0]);
        $csv = $this->sent['bernd@example.org']['csv'];
        $this->assertStringContainsString("\r\nModus;" . $method . "\r\n", $csv);
        $this->assertStringContainsString("\r\n" . $header . "\r\n", $csv);
        $this->assertStringContainsString("\r\n" . $row . "\r\n", $csv);
        $this->assertStringNotContainsString('. ·', implode("\n", $this->sent['anna@example.org']['body']));
    }

    public function testVotesOfTheFinalRoundAreInflectedByTheirOwnNumber(): void {
        // round 1: A 2, B 1, C 2
        $r = $this->tallied(Constants::MODE_RANKED_CHOICE, [['ranking' => [1, 2, 3]], ['ranking' => [1, 2, 3]], ['ranking' => [2, 1, 3]], ['ranking' => [3, 1, 2]], ['ranking' => [3, 2, 1]]]);
        $this->service->broadcast($this->poll, $r, ['anna', 'bernd']);
        // B drops out first (1 vote) and goes to A, which then has 3 of 5
        $this->assertSame(['★ A | 3 votes of 5 · 60 % (final round, 2 rounds)', 'C | 2 votes of 5 · 40 % (final round, 2 rounds)'], $this->sent['anna@example.org']['items']);
        $one = $this->tallied(Constants::MODE_RANKED_CHOICE, [['ranking' => [1, 2, 3]], ['ranking' => [1, 2, 3]], ['ranking' => [2, 1, 3]]]);
        $this->sent = [];
        $this->service->broadcast($this->poll, $one, ['anna', 'bernd']);
        $this->assertSame(['B | 1 vote of 3 · 33.3 % (final round, 1 round)', 'C | 0 votes of 3 · 0 % (final round, 1 round)'], array_slice($this->sent['anna@example.org']['items'], 1));
        $this->assertSame('B | 1 Stimme von 3 · 33,3 % (Endrunde, 1 Runde)', $this->sent['bernd@example.org']['items'][1]);
    }

    public function testNumbersFollowTheRegionOfTheReaderNotTheLanguage(): void {
        $r = $this->tallied(Constants::MODE_SIMPLE_MAJORITY, [['optionId' => 1], ['optionId' => 1], ['optionId' => 2]]) + ['turnout' => ['voted' => 3, 'eligible' => 7, 'percent' => 42.9]];
        // anna and erik both read English; they must not get the same mail
        $this->service->broadcast($this->poll, $r, ['anna', 'erik']);
        foreach (['anna' => '.', 'erik' => ','] as $uid => $mark) {
            $mail = $this->sent[$uid . '@example.org'];
            $this->assertContains('Mode: Simple majority · Turnout: 3 of 7 (42' . $mark . '9 %)', $mail['body']);
            $this->assertContains('Passed: “A” has 2 of 3 votes cast (66' . $mark . '7 %).', $mail['body']);
            $this->assertSame('B | 1 of 3 · 33' . $mark . '3 %', $mail['items'][1]);
            $this->assertStringContainsString("\r\nTurnout;3 of 7 (42" . $mark . "9 %)\r\n", $mail['csv']);
            $this->assertStringContainsString("\r\nA;2;66" . $mark . "7\r\n", $mail['csv']);
            $this->assertStringContainsString('(42' . $mark . '9 %). Passed: “A” has 2 of 3 votes cast (66' . $mark . '7 %).', $this->service->summaryFor($uid, $this->poll, $r, true));
        }
    }

    /** The real tally of a resistance poll with options A, B, C. @param array<int, int[]> $ballots scores in that order */
    private function resistanceTally(int $threshold, array $ballots): array {
        $options = array_map(function (int $id, string $text) {
            $o = new PollOption();
            $o->setId($id);
            $o->setText($text);
            return $o;
        }, [1, 2, 3], ['A', 'B', 'C']);
        $votes = array_map(function (array $scores) {
            $v = new Vote();
            $v->setPayload(json_encode(['scores' => array_combine(['1', '2', '3'], $scores)]));
            return $v;
        }, $ballots);
        return (new TallyService())->tally(Constants::MODE_RESISTANCE, $options, $votes, 4, $threshold);
    }

    public function testResistanceMailNamesAndStarsTheWinnerOfTheTally(): void {
        $starred = fn (array $items) => array_values(array_map(fn (string $i) => explode(' | ', $i)[0], array_filter($items, fn (string $i) => str_contains($i, '★'))));

        // all within the limit, the lowest one last: not the first option within the limit
        $r = $this->resistanceTally(50, [[4, 3, 1], [4, 3, 2]]);
        $this->assertSame(3, $r['winnerOptionId']);
        $items = $this->assertLineEverywhere('Passed: “C” has the lowest resistance with an average of 1.5, not above the threshold of 5.', 'Angenommen: „C“ hat mit Ø 1,5 den geringsten Widerstand und liegt nicht über der Schwelle von 5.', $r);
        $this->assertSame(['★ C'], $starred($items));

        // limit 0: only the option nobody resists
        $r = $this->resistanceTally(0, [[1, 0, 5], [0, 0, 5]]);
        $this->assertSame(2, $r['winnerOptionId']);
        $items = $this->assertLineEverywhere('Passed: “B” has the lowest resistance with an average of 0, not above the threshold of 0.', 'Angenommen: „B“ hat mit Ø 0 den geringsten Widerstand und liegt nicht über der Schwelle von 0.', $r);
        $this->assertSame(['★ B'], $starred($items));
        $this->assertSame('A | Avg. resistance 0.5 · 2 responses · above the threshold of 0', $items[0]);

        // limit 0 and some resistance everywhere: nobody is named or starred
        $items = $this->assertLineEverywhere('No proposal passed: Even “A” is above the threshold of 0 with an average of 0.5.', 'Kein Vorschlag angenommen: Auch „A“ liegt mit Ø 0,5 über der Schwelle von 0.', $this->resistanceTally(0, [[1, 2, 5], [0, 0, 5]]));
        $this->assertSame([], $starred($items));
    }

    public function testRankedChoiceNamesTheWinnerOrTheTie(): void {
        $r = ['type' => 'ranked_choice', 'rounds' => [['totalVotes' => 4, 'counts' => [['optionId' => 1, 'text' => 'A', 'count' => 2, 'percent' => 50.0], ['optionId' => 2, 'text' => 'B', 'count' => 2, 'percent' => 50.0]]]]];
        $items = $this->assertLineEverywhere('Winner (instant runoff): “B” wins after 1 round.', 'Gewinner (Instant-Runoff): „B“ setzt sich nach 1 Runde durch.', $r + ['outcome' => 'passed', 'leadingOptionIds' => [2], 'winnerOptionId' => 2]);
        $this->assertStringStartsWith('★ B', $items[1]);
        $this->assertLineEverywhere('Tie between “A” and “B” – no decision. After 1 round all remaining options have the same number of votes.', 'Gleichstand zwischen „A“ und „B“ – keine Entscheidung. Nach 1 Runde haben alle verbliebenen Optionen gleich viele Stimmen.', $r + ['outcome' => 'tie', 'leadingOptionIds' => [1, 2], 'winnerOptionId' => null]);
    }

    public function testRankedChoiceMailNamesALotAndOnlyALot(): void {
        $counts = [['optionId' => 1, 'text' => 'A', 'count' => 3, 'percent' => 60.0], ['optionId' => 2, 'text' => 'B', 'count' => 1, 'percent' => 20.0], ['optionId' => 3, 'text' => 'C', 'count' => 1, 'percent' => 20.0]];
        $mail = function (string $tieBreak, array $lot) use ($counts): array {
            $this->sent = [];
            $first = ['counts' => $counts, 'totalVotes' => 5, 'eliminatedOptionId' => 2, 'tieBreak' => $tieBreak, 'tiedOptionIds' => [2, 3], 'lotOptionIds' => $lot];
            $last = ['counts' => [$counts[0], $counts[2]], 'totalVotes' => 4, 'eliminatedOptionId' => null, 'tieBreak' => null, 'tiedOptionIds' => [], 'lotOptionIds' => []];
            $this->service->broadcast($this->poll, ['type' => 'ranked_choice', 'rounds' => [$first, $last], 'outcome' => 'passed', 'leadingOptionIds' => [1], 'winnerOptionId' => 1], ['anna', 'bernd']);
            return [$this->sent['anna@example.org'], $this->sent['bernd@example.org']];
        };
        [$en, $de] = $mail('lot', [2, 3]);
        $this->assertContains('Dropped out by lot after a tie for last place: “B” (round 1).', $en['body']);
        $this->assertContains('Bei Gleichstand auf dem letzten Platz hat das Los entschieden, wer ausscheidet: „B“ (Runde 1).', $de['body']);
        $this->assertStringContainsString('1;B;1;20;„B“ scheidet aus: Gleichstand mit „C“, das Los hat entschieden.', $de['csv']);
        [$en, $de] = $mail('previous', []);
        $this->assertDoesNotMatchRegularExpression('/\blot\b|drops out/', implode("\n", $en['body']));
        $this->assertDoesNotMatchRegularExpression('/\bLos\b|scheidet/', implode("\n", $de['body']));
    }

    public function testMultipleChoiceMailShowsSharesOfTheParticipantsAndStarsTheMostChosen(): void {
        $row = fn (int $id, string $text, int $n, float $percent) => ['optionId' => $id, 'text' => $text, 'count' => $n, 'percent' => $percent];
        $r = ['type' => 'multiple_choice', 'outcome' => null, 'leadingOptionIds' => [], 'winnerOptionId' => null];
        $mail = function (array $results): array {
            $this->sent = [];
            $this->service->broadcast($this->poll, $results, ['anna', 'bernd']);
            return [$this->sent['anna@example.org'], $this->sent['bernd@example.org']];
        };
        $shared = ['Several options share the most votes', 'Mehrere Optionen haben gleich viele Stimmen auf dem ersten Platz'];

        [$en, $de] = $mail($r + ['totalRespondents' => 10, 'mostChosenOptionId' => 1, 'counts' => [$row(1, 'A', 8, 80.0), $row(2, 'B', 5, 50.0), $row(3, 'C', 5, 50.0)]]);
        $this->assertSame(['★ A | 8 of 10 · 80 % · most votes', 'B | 5 of 10 · 50 %', 'C | 5 of 10 · 50 %'], $en['items']);
        $this->assertSame(['★ A | 8 von 10 · 80 % · meiste Stimmen', 'B | 5 von 10 · 50 %', 'C | 5 von 10 · 50 %'], $de['items']);
        $this->assertStringContainsString('share of participants', implode("\n", $en['body']));
        $this->assertStringContainsString('Anteil der Teilnehmenden', implode("\n", $de['body']));
        $this->assertStringNotContainsString($shared[0], implode("\n", $en['body']));

        [$en, $de] = $mail($r + ['totalRespondents' => 3, 'mostChosenOptionId' => null, 'counts' => [$row(1, 'A', 2, 66.7), $row(2, 'B', 2, 66.7)]]);
        $this->assertSame(['A | 2 of 3 · 66.7 %', 'B | 2 of 3 · 66.7 %'], $en['items']);
        $this->assertSame(['A | 2 von 3 · 66,7 %', 'B | 2 von 3 · 66,7 %'], $de['items']);
        $this->assertStringContainsString($shared[0], implode("\n", $en['body']));
        $this->assertStringContainsString($shared[1], implode("\n", $de['body']));

        // minimum turnout missed, or nobody voted: no star and no word about a shared place
        [$en] = $mail(['outcome' => 'not_valid', 'totalRespondents' => 1, 'mostChosenOptionId' => null, 'counts' => [$row(1, 'A', 1, 100.0)]] + $r);
        $this->assertSame(['A | 1 of 1 · 100 %'], $en['items']);
        $this->assertStringNotContainsString($shared[0], implode("\n", $en['body']));
        [$en, $de] = $mail(['outcome' => 'no_votes', 'totalRespondents' => 0, 'mostChosenOptionId' => null, 'counts' => [$row(1, 'A', 0, 0.0)]] + $r);
        $this->assertSame([['A | 0 votes'], ['A | 0 Stimmen']], [$en['items'], $de['items']]);
        $this->assertStringNotContainsString('share', implode("\n", $en['body']));
        $this->assertStringNotContainsString('Most votes', implode("\n", $en['body']));
        $this->assertStringContainsString("\r\nResult;No votes cast\r\n", $en['csv']);
    }

    public function testMultipleChoiceNamesTheOptionsThatShareTheMostVotesEverywhere(): void {
        $items = $this->assertLineEverywhere('Several options share the most votes: “A” and “B”, each with 2 of 3 (66.7 %).', 'Mehrere Optionen haben gleich viele Stimmen auf dem ersten Platz: „A“ und „B“ mit je 2 von 3 (66,7 %).',
            $this->tallied(Constants::MODE_MULTIPLE_CHOICE, [['selected' => [1, 2]], ['selected' => [1, 2]], ['selected' => [3]]]));
        $this->assertSame(['A | 2 of 3 · 66.7 %', 'B | 2 of 3 · 66.7 %', 'C | 1 of 3 · 33.3 %'], $items);
        foreach ($this->sent as $mail) {
            $this->assertSame(1, preg_match_all('/share the most votes|gleich viele Stimmen/', implode("\n", $mail['body'])), 'said once');
        }
        $this->assertLineEverywhere('Several options share the most votes: “A”, “B” and “C”, each with 1 of 1 (100 %).', 'Mehrere Optionen haben gleich viele Stimmen auf dem ersten Platz: „A“, „B“ und „C“ mit je 1 von 1 (100 %).',
            $this->tallied(Constants::MODE_MULTIPLE_CHOICE, [['selected' => [1, 2, 3]]]));
        $counts = fn (array $texts) => ['type' => 'multiple_choice', 'outcome' => null, 'totalRespondents' => 3, 'mostChosenOptionId' => count($texts) === 1 ? 1 : null,
            'counts' => array_map(fn (int $i, string $text) => ['optionId' => $i + 1, 'text' => $text, 'count' => 1, 'percent' => 33.3], array_keys($texts), $texts)];
        $this->assertLineEverywhere('5 options share the most votes, each with 1 of 3 (33.3 %).', '5 Optionen haben gleich viele Stimmen auf dem ersten Platz, je 1 von 3 (33,3 %).', $counts(['A', 'B', 'C', 'D', 'E']));
        // option texts that look like placeholders or a formula stay text
        $this->assertLineEverywhere('Most votes: “100 % %1$s %n” with 1 of 3 (33.3 %).', 'Meiste Stimmen: „100 % %1$s %n“ mit 1 von 3 (33,3 %).', $counts(['100 % %1$s %n']));
        $this->assertLineEverywhere('Several options share the most votes: “=1+1” and “%2$s”, each with 1 of 3 (33.3 %).', 'Mehrere Optionen haben gleich viele Stimmen auf dem ersten Platz: „=1+1“ und „%2$s“ mit je 1 von 3 (33,3 %).', $counts(['=1+1', '%2$s']));
    }

    public function testPluralsOfTheSummary(): void {
        $consent = ['type' => 'consent', 'options' => [['text' => 'A', 'passed' => true], ['text' => 'B', 'passed' => false]]];
        $this->assertStringContainsString('1 of 2 options passed.', $this->service->textSummary($this->poll, $consent, FakeL10n::english(), true));
        $this->assertStringContainsString('1 von 2 Optionen angenommen.', $this->service->textSummary($this->poll, $consent, FakeL10n::german(), true));
        $one = ['type' => 'consent', 'options' => [['text' => 'A', 'passed' => true]]];
        $this->assertStringContainsString('1 of 1 option passed.', $this->service->textSummary($this->poll, $one, FakeL10n::english(), true));
        $this->assertStringContainsString('1 von 1 Option angenommen.', $this->service->textSummary($this->poll, $one, FakeL10n::german(), true));
    }
}
