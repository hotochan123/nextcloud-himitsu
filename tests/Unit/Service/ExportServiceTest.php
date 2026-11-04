<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Db\Poll;
use OCA\Himitsu\Service\ExportService;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use PHPUnit\Framework\TestCase;

/** The CSV export speaks the language of the person exporting: English source texts, German from l10n/de.json. */
class ExportServiceTest extends TestCase {
    private function poll(string $mode): Poll {
        $p = new Poll();
        $p->setTitle('Tom & Jerry');
        $p->setMode($mode);
        return $p;
    }

    /** @return string[][] rows of the CSV without BOM */
    private function rows(string $csv): array {
        $this->assertStringStartsWith("\xEF\xBB\xBF", $csv);
        return array_map(fn ($l) => str_getcsv($l, ';', '"', ''), explode("\r\n", rtrim(substr($csv, 3), "\r\n")));
    }

    private const SINGLE = [
        'type' => 'single_choice',
        'turnout' => ['voted' => 2, 'eligible' => 3, 'percent' => 67],
        'quorum' => ['percent' => 50, 'reached' => true],
        'counts' => [['optionId' => 1, 'text' => 'Ja', 'count' => 2], ['optionId' => 2, 'text' => 'Nein', 'count' => 0]],
    ];

    private const CONSENT = [
        'type' => 'consent',
        'options' => [['optionId' => 1, 'text' => 'Plan A', 'yes' => 1, 'reservation' => 1, 'objection' => 0, 'passed' => true]],
    ];

    public function testEnglishHeaders(): void {
        $rows = $this->rows((new ExportService())->toCsv($this->poll('simple_majority'), self::SINGLE, FakeL10n::english()));
        $this->assertSame(['Title', 'Tom & Jerry'], $rows[0]);
        $this->assertSame(['Mode', 'simple_majority'], $rows[1]);
        $this->assertSame(['Turnout', '2 of 3 (67 %)'], $rows[2]);
        $this->assertSame(['Quorum', '50 % – reached'], $rows[3]);
        $this->assertSame(['Option', 'Votes'], $rows[5]);
        $this->assertSame(['Ja', '2'], $rows[6]);
    }

    public function testGermanHeaders(): void {
        $rows = $this->rows((new ExportService())->toCsv($this->poll('simple_majority'), self::SINGLE, FakeL10n::german()));
        $this->assertSame(['Titel', 'Tom & Jerry'], $rows[0]);
        $this->assertSame(['Modus', 'simple_majority'], $rows[1]);
        $this->assertSame(['Beteiligung', '2 von 3 (67 %)'], $rows[2]);
        $this->assertSame(['Quorum', '50 % – erreicht'], $rows[3]);
        $this->assertSame(['Option', 'Stimmen'], $rows[5]);
    }

    public function testConsentInBothLanguages(): void {
        $en = $this->rows((new ExportService())->toCsv($this->poll('consent'), self::CONSENT, FakeL10n::english()));
        $this->assertSame(['Option', 'Agree', 'Concerns', 'Objection', 'passed'], $en[3]);
        $this->assertSame(['Plan A', '1', '1', '0', 'yes'], $en[4]);
        $de = $this->rows((new ExportService())->toCsv($this->poll('consent'), self::CONSENT, FakeL10n::german()));
        $this->assertSame(['Option', 'Zustimmung', 'Bedenken', 'Einspruch', 'angenommen'], $de[3]);
        $this->assertSame(['Plan A', '1', '1', '0', 'ja'], $de[4]);
    }

    /** A title that starts like a formula is written as text (leading apostrophe). */
    public function testFormulaTitleIsNeutralised(): void {
        $p = $this->poll('simple_majority');
        $p->setTitle('=HYPERLINK("http://x.example","klick")');
        $csv = (new ExportService())->toCsv($p, self::SINGLE, FakeL10n::english());
        $rows = $this->rows($csv);
        $this->assertSame(['Title', '\'=HYPERLINK("http://x.example","klick")'], $rows[0]);
        $this->assertStringContainsString("Title;\"'=HYPERLINK(\"\"http://x.example\"\",\"\"klick\"\")\"\r\n", $csv);
        // server texts and numbers stay as they were
        $this->assertSame(['Turnout', '2 of 3 (67 %)'], $rows[2]);
    }

    /** @return array<string, array{string, string}> option text → cell in the CSV */
    public static function optionTexts(): array {
        return [
            'equals' => ['=1+1', "'=1+1"],
            'plus' => ['+1', "'+1"],
            'minus' => ['-2', "'-2"],
            'at' => ['@SUM(A1)', "'@SUM(A1)"],
            'tab' => ["\tx", "'\tx"],
            'carriage return' => ["\rx", "'\rx"],
            'plain' => ['Ja', 'Ja'],
            'equals inside' => ['a=b', 'a=b'],
            'leading space' => [' =1', ' =1'],
            'already quoted' => ["'=x", "'=x"],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('optionTexts')]
    public function testSingleChoiceOptionTexts(string $text, string $cell): void {
        $results = ['type' => 'single_choice', 'counts' => [['optionId' => 1, 'text' => $text, 'count' => 3]]];
        $csv = (new ExportService())->toCsv($this->poll('simple_majority'), $results, FakeL10n::english());
        // "\r" inside a quoted field: parse the whole body, not line by line
        $body = substr($csv, 3);
        $this->assertStringContainsString($this->field($cell) . ";3\r\n", $body);
    }

    /** The cell as escapeField writes it (quoted when it holds ", ; CR or LF). */
    private function field(string $s): string {
        return preg_match('/[";\r\n]/', $s) === 1 ? '"' . str_replace('"', '""', $s) . '"' : $s;
    }

    /** @return array<string, array{string, array}> every result type with option texts */
    public static function resultTypes(): array {
        return [
            'multiple_choice' => ['multiple_choice', ['type' => 'multiple_choice', 'counts' => [['optionId' => 1, 'text' => '=EVIL()', 'count' => 1]]]],
            'resistance' => ['resistance', ['type' => 'resistance', 'options' => [['optionId' => 1, 'text' => '=EVIL()', 'averageResistance' => 1.5, 'responses' => 2, 'passed' => true]]]],
            'consent' => ['consent', ['type' => 'consent', 'options' => [['optionId' => 1, 'text' => '=EVIL()', 'yes' => 1, 'reservation' => 0, 'objection' => 0, 'passed' => true]]]],
            'ranked_choice' => ['ranked_choice', ['type' => 'ranked_choice', 'rounds' => [['counts' => [['optionId' => 1, 'text' => '=EVIL()', 'count' => 2]]], ['counts' => [['optionId' => 1, 'text' => '=EVIL()', 'count' => 3]]]]]],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('resultTypes')]
    public function testOptionTextNeutralisedInEveryType(string $mode, array $results): void {
        $rows = $this->rows((new ExportService())->toCsv($this->poll($mode), $results, FakeL10n::english()));
        $cells = array_merge(...$rows);
        $this->assertContains("'=EVIL()", $cells);
        $this->assertNotContains('=EVIL()', $cells);
        if ($mode === 'ranked_choice') {
            $this->assertSame(['2', "'=EVIL()", '3'], $rows[5]);
        }
    }
}
