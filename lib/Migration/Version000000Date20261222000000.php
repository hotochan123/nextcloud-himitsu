<?php

declare(strict_types=1);

namespace OCA\Himitsu\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * What a poll keeps from the moment it closed:
 *  - closed_at:         when it closed (Unix seconds)
 *  - eligible_at_close: how many eligible voters it had then
 * Both stay null for polls closed before this migration: they show "Closed" without a date and
 * count against today's members. Nothing is filled in here, because groups and teams of other
 * apps may not be readable during an upgrade.
 */
class Version000000Date20261222000000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if ($schema->hasTable('himitsu_polls')) {
            $table = $schema->getTable('himitsu_polls');
            if (!$table->hasColumn('closed_at')) {
                $table->addColumn('closed_at', Types::BIGINT, ['notnull' => false]);
            }
            if (!$table->hasColumn('eligible_at_close')) {
                $table->addColumn('eligible_at_close', Types::INTEGER, ['notnull' => false]);
            }
        }

        return $schema;
    }
}
