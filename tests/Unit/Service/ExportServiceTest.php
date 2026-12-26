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
        'turnout' => ['voted' => 2, 'eligible' => 3, 'percent' => 66.7],
        'quorum' => ['percent' => 50, 'reached' => true],
        'counts' => [['optionId' => 1, 'text' => 'Ja', 'count' => 2, 'percent' => 100.0], ['optionId' => 2, 'text' => 'Nein', 'count' => 0, 'percent' => 0.0]],
    ];

    private const CONSENT = [
        'type' => 'consent',
        'options' => [['optionId' => 1, 'text' => 'Plan A', 'yes' => 1, 'reservation' => 1, 'objection' => 0, 'responses' => 2, 'passed' => true]],
    ];

    public function testEnglishHeaders(): void {
        $rows = $this->rows((new ExportService())->toCsv($this->poll('simple_majority'), self::SINGLE, FakeL10n::english()));
        $this->assertSame(['Title', 'Tom & Jerry'], $rows[0]);
        $this->assertSame(['Mode', 'Simple majority'], $rows[1]);
        $this->assertSame(['Turnout', '2 of 3 (66.7 %)'], $rows[2]);
        $this->assertSame(['Minimum turnout', '50 % – reached'], $rows[3]);
        $this->assertSame(['Option', 'Votes', 'Share of votes (%)'], $rows[5]);
        $this->assertSame(['Ja', '2', '100'], $rows[6]);
    }

    public function testGermanHeaders(): void {
        $rows = $this->rows((new ExportService())->toCsv($this->poll('simple_majority'), self::SINGLE, FakeL10n::german()));
        $this->assertSame(['Titel', 'Tom & Jerry'], $rows[0]);
        $this->assertSame(['Modus', 'Einfache Mehrheit'], $rows[1]);
        $this->assertSame(['Beteiligung', '2 von 3 (66,7 %)'], $rows[2]);
        $this->assertSame(['Mindestbeteiligung', '50 % – erreicht'], $rows[3]);
        $this->assertSame(['Option', 'Stimmen', 'Anteil der Stimmen (%)'], $rows[5]);
    }

    public function testInvalidBallotsGetTheirOwnRowOnlyWhenThereAreAny(): void {
        $withInvalid = self::SINGLE;
        $withInvalid['turnout']['invalid'] = 3;
        $en = $this->rows((new ExportService())->toCsv($this->poll('simple_majority'), $withInvalid, FakeL10n::english()));
        $this->assertSame(['Invalid ballots, not counted', '3'], $en[3]);
        $de = $this->rows((new ExportService())->toCsv($this->poll('simple_majority'), $withInvalid, FakeL10n::german()));
        $this->assertSame(['Ungültige Stimmzettel, nicht gezählt', '3'], $de[3]);
        $none = self::SINGLE;
        $none['turnout']['invalid'] = 0;
        $rows = $this->rows((new ExportService())->toCsv($this->poll('simple_majority'), $none, FakeL10n::english()));
        $this->assertSame(['Minimum turnout', '50 % – reached'], $rows[3]);
    }

    public function testConsentInBothLanguages(): void {
        $en = $this->rows((new ExportService())->toCsv($this->poll('consent'), self::CONSENT, FakeL10n::english()));
        $this->assertSame(['Option', 'Agree', 'Concerns', 'Objection', 'passed'], $en[4]);
        $this->assertSame(['Plan A', '1', '1', '0', 'yes'], $en[5]);
        $this->assertSame(['Result', '1 of 1 option passed'], $en[2]);
        $de = $this->rows((new ExportService())->toCsv($this->poll('consent'), self::CONSENT, FakeL10n::german()));
        $this->assertSame(['Option', 'Zustimmung', 'Bedenken', 'Einspruch', 'angenommen'], $de[4]);
        $this->assertSame(['Plan A', '1', '1', '0', 'ja'], $de[5]);
        $this->assertSame(['Ergebnis', '1 von 1 Option angenommen'], $de[2]);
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
        $this->assertSame(['Turnout', '2 of 3 (66.7 %)'], $rows[2]);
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
        $results = ['type' => 'single_choice', 'counts' => [['optionId' => 1, 'text' => $text, 'count' => 3, 'percent' => 100.0]]];
        $csv = (new ExportService())->toCsv($this->poll('simple_majority'), $results, FakeL10n::english());
        // "\r" inside a quoted field: parse the whole body, not line by line
        $body = substr($csv, 3);
        $this->assertStringContainsString($this->field($cell) . ";3;100\r\n", $body);
    }

    /** The cell as escapeField writes it (quoted when it holds ", ; CR or LF). */
    private function field(string $s): string {
        return preg_match('/[";\r\n]/', $s) === 1 ? '"' . str_replace('"', '""', $s) . '"' : $s;
    }

    public function testAveragesUseTheDecimalMarkOfTheFilesLanguage(): void {
        $results = ['type' => 'resistance', 'maxAverageResistanceAllowed' => 3.0, 'options' => [
            ['optionId' => 1, 'text' => 'A', 'averageResistance' => 3.004, 'responses' => 250, 'passed' => false],
            ['optionId' => 2, 'text' => 'B', 'averageResistance' => 3.0, 'responses' => 250, 'passed' => true],
            ['optionId' => 3, 'text' => 'C', 'averageResistance' => null, 'responses' => 0, 'passed' => false],
        ]];
        $averages = fn ($l) => array_column(array_slice($this->rows((new ExportService())->toCsv($this->poll('resistance'), $results, $l)), -3), 1);
        // "3.004" in a German Excel is three thousand and four
        $this->assertSame(['3,004', '3', ''], $averages(FakeL10n::german()));
        $this->assertSame(['3,004', '3', ''], $averages(FakeL10n::germanFormal()));
        $this->assertSame(['3.004', '3', ''], $averages(FakeL10n::english()));
    }

    public function testMultipleChoiceShowsTheShareOfTheParticipants(): void {
        $results = ['type' => 'multiple_choice', 'outcome' => null, 'totalRespondents' => 3, 'mostChosenOptionId' => 2, 'counts' => [
            ['optionId' => 2, 'text' => 'B', 'count' => 2, 'percent' => 66.7],
            ['optionId' => 1, 'text' => 'A', 'count' => 1, 'percent' => 33.3],
        ]];
        $table = fn (array $r, $l) => array_slice($this->rows((new ExportService())->toCsv($this->poll('multiple_choice'), $r, $l)), -3);
        $this->assertSame([
            ['Option', 'Stimmen', 'Teilnehmende', 'Anteil der Teilnehmenden (%)', 'Meiste Stimmen'],
            ['B', '2', '3', '66,7', 'ja'],
            ['A', '1', '3', '33,3', 'nein'],
        ], $table($results, FakeL10n::german()));
        $this->assertSame([
            ['Option', 'Votes', 'Participants', 'Share of participants (%)', 'Most votes'],
            ['B', '2', '3', '66.7', 'yes'],
            ['A', '1', '3', '33.3', 'no'],
        ], $table($results, FakeL10n::english()));
        // a shared first place marks none, and the line "Result" names the options that share it
        $shared = ['mostChosenOptionId' => null, 'counts' => [
            ['optionId' => 2, 'text' => 'B', 'count' => 2, 'percent' => 66.7],
            ['optionId' => 1, 'text' => 'A', 'count' => 2, 'percent' => 66.7],
        ]] + $results;
        $this->assertSame(['no', 'no'], array_column(array_slice($table($shared, FakeL10n::english()), 1), 4));
        $csv = fn (array $r, $l) => (new ExportService())->toCsv($this->poll('multiple_choice'), $r, $l);
        $this->assertStringContainsString("\r\nResult;Several options share the most votes: “B” and “A”, each with 2 of 3 (66.7 %)\r\n", $csv($shared, FakeL10n::english()));
        $this->assertStringContainsString("\r\nErgebnis;Mehrere Optionen haben gleich viele Stimmen auf dem ersten Platz: „B“ und „A“ mit je 2 von 3 (66,7 %)\r\n", $csv($shared, FakeL10n::german()));
        $this->assertStringContainsString("\r\nResult;Most votes: “B” with 2 of 3 (66.7 %)\r\n", $csv($results, FakeL10n::english()));
        $this->assertStringContainsString("\r\nErgebnis;Meiste Stimmen: „B“ mit 2 von 3 (66,7 %)\r\n", $csv($results, FakeL10n::german()));
        $this->assertStringContainsString("\r\nResult;Not valid – minimum turnout not reached. No option has won or passed\r\n", $csv(['outcome' => 'not_valid'] + $shared, FakeL10n::english()));
    }

    /** @return array<string, array{string, array}> every result type with option texts */
    public static function resultTypes(): array {
        return [
            'multiple_choice' => ['multiple_choice', ['type' => 'multiple_choice', 'outcome' => null, 'totalRespondents' => 1, 'mostChosenOptionId' => 1, 'counts' => [['optionId' => 1, 'text' => '=EVIL()', 'count' => 1, 'percent' => 100.0]]]],
            'resistance' => ['resistance', ['type' => 'resistance', 'maxAverageResistanceAllowed' => 5.0, 'options' => [['optionId' => 1, 'text' => '=EVIL()', 'averageResistance' => 1.5, 'responses' => 2, 'passed' => true]]]],
            'consent' => ['consent', ['type' => 'consent', 'options' => [['optionId' => 1, 'text' => '=EVIL()', 'yes' => 1, 'reservation' => 0, 'objection' => 0, 'passed' => true]]]],
            'ranked_choice' => ['ranked_choice', ['type' => 'ranked_choice', 'rounds' => [['counts' => [['optionId' => 1, 'text' => '=EVIL()', 'count' => 2, 'percent' => 100.0]]], ['counts' => [['optionId' => 1, 'text' => '=EVIL()', 'count' => 3, 'percent' => 100.0]]]]]],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('resultTypes')]
    public function testOptionTextNeutralisedInEveryType(string $mode, array $results): void {
        $rows = $this->rows((new ExportService())->toCsv($this->poll($mode), $results, FakeL10n::english()));
        $cells = array_merge(...$rows);
        $this->assertContains("'=EVIL()", $cells);
        $this->assertNotContains('=EVIL()', $cells);
        if ($mode === 'ranked_choice') {
            $this->assertSame(['2', "'=EVIL()", '3', '100', ''], $rows[5]);
        }
    }
}
