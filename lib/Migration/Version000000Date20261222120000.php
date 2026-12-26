<?php

declare(strict_types=1);

namespace OCA\Himitsu\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * himitsu_votes loses created_at, whose name promised a time of casting that no vote keeps, and gets
 * needs_shuffle: 1 = still to be rewritten in random order by the background job, 0 = done.
 *
 * The old value is not taken over: the default marks every existing vote as not shuffled yet, so the
 * next run of the job rewrites them all once. That also removes what PostgreSQL leaves of a dropped
 * column in rows written before.
 *
 * The type differs from created_at (BIGINT) on purpose: Doctrine turns a dropped and an added column of
 * the same definition into a rename, which would keep the old values.
 */
class Version000000Date20261222120000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if ($schema->hasTable('himitsu_votes')) {
            $table = $schema->getTable('himitsu_votes');
            if (!$table->hasColumn('needs_shuffle')) {
                $table->addColumn('needs_shuffle', Types::SMALLINT, ['notnull' => true, 'default' => 1]);
            }
            if ($table->hasColumn('created_at')) {
                $table->dropColumn('created_at');
            }
        }

        return $schema;
    }
}
