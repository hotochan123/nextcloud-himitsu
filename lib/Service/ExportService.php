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
    public function toCsv(Poll $poll, array $results, IL10N $l): string {
        $yes = $l->t('yes');
        $no = $l->t('no');
        $rows = [];
        $rows[] = [$l->t('Title'), $this->cell((string)$poll->getTitle())];
        $rows[] = [$l->t('Mode'), $poll->getMode()];

        if (isset($results['turnout'])) {
            $t = $results['turnout'];
            $rows[] = [$l->t('Turnout'), $l->t('%1$s of %2$s (%3$s %%)', [$t['voted'], $t['eligible'], $t['percent']])];
        }
        if (isset($results['quorum'])) {
            $q = $results['quorum'];
            $rows[] = [$l->t('Quorum'), $q['reached']
                ? $l->t('%s %% – reached', [$q['percent']])
                : $l->t('%s %% – not reached', [$q['percent']])];
        }
        $rows[] = [];

        switch ($results['type'] ?? '') {
            case 'single_choice':
            case 'multiple_choice':
                $rows[] = [$l->t('Option'), $l->t('Votes')];
                foreach ($results['counts'] ?? [] as $c) {
                    $rows[] = [$this->cell((string)$c['text']), $c['count']];
                }
                break;
            case 'resistance':
                $rows[] = [$l->t('Option'), $l->t('Avg. resistance (0-10)'), $l->t('Responses'), $l->t('Within limit')];
                foreach ($results['options'] ?? [] as $o) {
                    $rows[] = [$this->cell((string)$o['text']), $o['averageResistance'] ?? '', $o['responses'] ?? 0, ($o['passed'] ?? false) ? $yes : $no];
                }
                break;
            case 'consent':
                $rows[] = [$l->t('Option'), $l->t('Agree'), $l->t('Concerns'), $l->t('Objection'), $l->t('passed')];
                foreach ($results['options'] ?? [] as $o) {
                    $rows[] = [$this->cell((string)$o['text']), $o['yes'], $o['reservation'], $o['objection'], ($o['passed'] ?? false) ? $yes : $no];
                }
                break;
            case 'ranked_choice':
                $rows[] = [$l->t('Round'), $l->t('Option'), $l->t('Votes')];
                foreach ($results['rounds'] ?? [] as $i => $round) {
                    foreach ($round['counts'] ?? [] as $c) {
                        $rows[] = [$i + 1, $this->cell((string)$c['text']), $c['count']];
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
