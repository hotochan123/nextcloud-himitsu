<?php

declare(strict_types=1);

namespace OCA\Himitsu\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Fügt himitsu_polls die Spalte max_selections hinzu.
 * Für Mehrfachauswahl = max. Anzahl gleichzeitig wählbarer Optionen.
 * 0 = kein Limit / für andere Modi bedeutungslos (auch Default für Altbestand).
 */
class Version000000Date20260714120000 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if ($schema->hasTable('himitsu_polls')) {
            $table = $schema->getTable('himitsu_polls');
            if (!$table->hasColumn('max_selections')) {
                $table->addColumn('max_selections', Types::INTEGER, ['notnull' => false, 'default' => 0]);
            }
        }

        return $schema;
    }
}
