<?php

declare(strict_types=1);

namespace OCA\Himitsu\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * hide_results: Ergebnisse bis zum Ende der Abstimmung geheim halten.
 *   0 = Ergebnisse sind nach eigener Stimmabgabe live sichtbar (Standard),
 *   1 = Ergebnisse bleiben für alle verborgen, bis die Abstimmung geschlossen ist.
 */
class Version000000Date20260714140000 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if ($schema->hasTable('himitsu_polls')) {
            $table = $schema->getTable('himitsu_polls');
            if (!$table->hasColumn('hide_results')) {
                $table->addColumn('hide_results', Types::SMALLINT, ['notnull' => false, 'default' => 0]);
            }
        }

        return $schema;
    }
}
