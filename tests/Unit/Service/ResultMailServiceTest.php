<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Service\ExportService;
use OCA\Himitsu\Service\ResultMailService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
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
 * anna (en), bernd (de), carla (de_DE, falls back to the German table), dora (no address).
 */
class ResultMailServiceTest extends TestCase {
    private const LANG = ['anna' => 'en', 'bernd' => 'de', 'carla' => 'de_DE', 'dora' => 'de'];
    private const RESULTS = [
        'type' => 'single_choice',
        'turnout' => ['voted' => 2, 'eligible' => 4, 'percent' => 50],
        'counts' => [['optionId' => 1, 'text' => 'Ja', 'count' => 2], ['optionId' => 2, 'text' => 'Nein', 'count' => 0]],
        'winnerOptionId' => 1,
        'winnerPercent' => 100,
        'passed' => true,
    ];

    /** @var array<string, array{subject: string, attachment: string, items: string[]}> sent mails by address */
    private array $sent = [];
    private int $templates = 0;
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
            return str_starts_with((string)$lang, 'de') ? FakeL10n::german() : FakeL10n::english();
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
            $this->seen[$id] = ['subject' => null, 'items' => []];
            $t->method('setSubject')->willReturnCallback(function (string $s) use ($id) {
                $this->seen[$id]['subject'] = $s;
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
            $this->assertArrayNotHasKey($s['to'], $this->sent, 'one mail per person');
            $this->sent[$s['to']] = ['subject' => $s['template']['subject'], 'attachment' => $s['attachment']['name'], 'csv' => $s['attachment']['data'], 'items' => $s['template']['items']];
            return [];
        });

        $this->service = new ResultMailService($mailer, $users, new ExportService(), $this->createMock(LoggerInterface::class), $factory);
    }

    public function testEachRecipientGetsTheMailInTheirLanguage(): void {
        $this->service->broadcast($this->poll, self::RESULTS, ['anna', 'bernd', 'carla', 'dora', 'anna', 'ghost']);

        $this->assertSame(['anna@example.org', 'bernd@example.org', 'carla@example.org'], array_keys($this->sent));
        $this->assertSame('Result: Tom & Jerry (poll was deleted)', $this->sent['anna@example.org']['subject']);
        $this->assertSame('poll-7-result.csv', $this->sent['anna@example.org']['attachment']);
        $this->assertStringContainsString("Title;Tom & Jerry\r\n", $this->sent['anna@example.org']['csv']);
        $this->assertSame('★ Ja | 2 votes · ahead', $this->sent['anna@example.org']['items'][0]);
        foreach (['bernd@example.org', 'carla@example.org'] as $de) {
            $this->assertSame('Ergebnis: Tom & Jerry (Abstimmung wurde gelöscht)', $this->sent[$de]['subject']);
            $this->assertSame('abstimmung-7-ergebnis.csv', $this->sent[$de]['attachment']);
            $this->assertStringContainsString("Titel;Tom & Jerry\r\n", $this->sent[$de]['csv']);
            $this->assertSame('★ Ja | 2 Stimmen · vorne', $this->sent[$de]['items'][0]);
        }
        $this->assertSame('Nein | 0 Stimmen', $this->sent['bernd@example.org']['items'][1]);
        // one template per language (en, de, de_DE), not one per person
        $this->assertSame(3, $this->templates);
    }

    public function testSummaryInTheRecipientsLanguage(): void {
        $this->assertSame(
            'Turnout: 2 of 4 (50 %). Ahead: Ja (100 %, passed). Full result including CSV by email.',
            $this->service->summaryFor('anna', $this->poll, self::RESULTS)
        );
        $this->assertSame(
            'Beteiligung: 2 von 4 (50 %). Vorn: Ja (100 %, angenommen). Vollständiges Ergebnis samt CSV per E-Mail.',
            $this->service->summaryFor('bernd', $this->poll, self::RESULTS)
        );
    }

    public function testPluralsOfTheSummary(): void {
        $consent = ['type' => 'consent', 'options' => [['text' => 'A', 'passed' => true], ['text' => 'B', 'passed' => false]]];
        $this->assertStringContainsString('1 of 2 options passed.', $this->service->textSummary($this->poll, $consent, FakeL10n::english()));
        $this->assertStringContainsString('1 von 2 Optionen angenommen.', $this->service->textSummary($this->poll, $consent, FakeL10n::german()));
        $one = ['type' => 'consent', 'options' => [['text' => 'A', 'passed' => true]]];
        $this->assertStringContainsString('1 of 1 option passed.', $this->service->textSummary($this->poll, $one, FakeL10n::english()));
        $this->assertStringContainsString('1 von 1 Option angenommen.', $this->service->textSummary($this->poll, $one, FakeL10n::german()));
    }
}
