<?php

declare(strict_types=1);

namespace OCA\Himitsu\Service;

use OCA\Himitsu\Db\Poll;
use OCP\IL10N;

/**
 * Erzeugt eine CSV-Repräsentation eines (aggregierten) Abstimmungsergebnisses.
 * Es werden ausschließlich Aggregate exportiert — keine Einzelstimmen —, sodass
 * die Anonymität gewahrt bleibt. Kopfzeilen und Werte in der Sprache von $l
 * (exportierende Person bzw. Empfänger:in der Ergebnis-Mail).
 */
class ExportService {
    /**
     * @param string $closedOn day the poll closed for the person reading, from ReaderDate
     * @param string $region of the person reading, for the decimal mark (ReaderDate::region()); empty = the language of $l
     */
    public function toCsv(Poll $poll, array $results, IL10N $l, string $closedOn = '', string $region = ''): string {
        $number = fn (int|float $value) => ResultText::number($value, $l, $region);
        $yes = $l->t('yes');
        $no = $l->t('no');
        $rows = [];
        $rows[] = [$l->t('Title'), $this->cell((string)$poll->getTitle())];
        $rows[] = [$l->t('Mode'), ResultText::mode((string)$poll->getMode(), $l)];
        $closed = ResultText::closed($poll, $l, $closedOn);
        if ($closed !== '') {
            $rows[] = [$l->t('Status'), $closed];
        }

        if (isset($results['turnout'])) {
            $t = $results['turnout'];
            $rows[] = [$l->t('Turnout'), ResultText::turnout($t, $l, $region)];
            if (($t['invalid'] ?? 0) > 0) {
                $rows[] = [$l->t('Invalid ballots, not counted'), (string)$t['invalid']];
            }
        }
        if (isset($results['quorum'])) {
            $q = $results['quorum'];
            $rows[] = [$l->t('Minimum turnout'), $q['reached']
                ? $l->t('%s %% – reached', [$q['percent']])
                : $l->t('%s %% – not reached', [$q['percent']])];
        }
        $line = ResultText::line($results, $l, $region);
        if ($line !== '') {
            $rows[] = [$l->t('Result'), rtrim($line, '.')];
        }
        $rows[] = [];

        switch ($results['type'] ?? '') {
            case 'single_choice':
                $rows[] = [$l->t('Option'), $l->t('Votes'), $l->t('Share of votes (%%)')];
                foreach ($results['counts'] ?? [] as $c) {
                    $rows[] = [$this->cell((string)$c['text']), $c['count'], $number($c['percent'])];
                }
                break;
            case 'multiple_choice':
                $rows[] = [$l->t('Option'), $l->t('Votes'), $l->t('Participants'), $l->t('Share of participants (%%)'), $l->t('Most votes')];
                foreach ($results['counts'] as $c) {
                    $rows[] = [$this->cell((string)$c['text']), $c['count'], $results['totalRespondents'], $number($c['percent']),
                        $c['optionId'] === $results['mostChosenOptionId'] ? $yes : $no];
                }
                break;
            case 'resistance':
                $rows[] = [$l->t('Option'), $l->t('Avg. resistance (0-10)'), $l->t('Responses'), $l->t('Not above the threshold of %s', [ResultText::threshold($results, $l, $region)])];
                foreach ($results['options'] ?? [] as $o) {
                    $rows[] = [$this->cell((string)$o['text']), isset($o['averageResistance']) ? $number($o['averageResistance']) : '', $o['responses'] ?? 0, ($o['passed'] ?? false) ? $yes : $no];
                }
                break;
            case 'consent':
                $rows[] = [$l->t('Option'), $l->t('Agree'), $l->t('Concerns'), $l->t('Objection'), $l->t('passed')];
                foreach ($results['options'] ?? [] as $o) {
                    $passed = ($o['responses'] ?? null) === 0 ? $l->t('no responses') : (($o['passed'] ?? false) ? $yes : $no);
                    $rows[] = [$this->cell((string)$o['text']), $o['yes'], $o['reservation'], $o['objection'], $passed];
                }
                break;
            case 'ranked_choice':
                $rows[] = [$l->t('Round'), $l->t('Option'), $l->t('Votes'), $l->t('Share of votes (%%)'), $l->t('Drops out')];
                foreach ($results['rounds'] ?? [] as $i => $round) {
                    foreach ($round['counts'] ?? [] as $c) {
                        $out = $c['optionId'] === ($round['eliminatedOptionId'] ?? null) ? ResultText::roundOut($round, $l) : '';
                        $rows[] = [$i + 1, $this->cell((string)$c['text']), $c['count'], $number($c['percent']), $out];
                    }
                }
                break;
            default:
                $rows[] = [$l->t('Result'), json_encode($results)];
        }

        return $this->rowsToCsv($rows);
    }

    /**
     * Text written by users (title, option texts): if it starts like a formula,
     * prefix an apostrophe, otherwise Excel or LibreOffice would run e.g.
     * "=HYPERLINK(…)" when opening the file. Same rule as Pulse's CSV export.
     */
    private function cell(string $s): string {
        return preg_match('/^[=+\-@\t\r]/', $s) === 1 ? "'" . $s : $s;
    }

    private function rowsToCsv(array $rows): string {
        $lines = [];
        foreach ($rows as $row) {
            $lines[] = implode(';', array_map([$this, 'escapeField'], $row));
        }
        // UTF-8-BOM, damit Excel Umlaute korrekt darstellt; CRLF-Zeilenenden.
        return "\xEF\xBB\xBF" . implode("\r\n", $lines) . "\r\n";
    }

    private function escapeField(mixed $value): string {
        $s = (string)$value;
        if (preg_match('/[";\r\n]/', $s) === 1) {
            $s = '"' . str_replace('"', '""', $s) . '"';
        }
        return $s;
    }
}
