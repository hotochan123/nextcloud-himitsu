<?php

declare(strict_types=1);

namespace OCA\Himitsu\Migration;

use Closure;
use OCA\Himitsu\Service\VoterBackfillService;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * himitsu_voters: the list of eligible voters of a poll, a mix of groups, Circles and
 * single accounts. Existing polls get one entry from their source_type/source_id.
 */
class Version000000Date20261104000000 extends SimpleMigrationStep {

    public function __construct(private VoterBackfillService $backfill) {
    }

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if (!$schema->hasTable('himitsu_voters')) {
            $table = $schema->createTable('himitsu_voters');
            $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
            $table->addColumn('poll_id', Types::BIGINT, ['notnull' => true]);
            $table->addColumn('type', Types::STRING, ['notnull' => true, 'length' => 16]);
            $table->addColumn('ref_id', Types::STRING, ['notnull' => true, 'length' => 255]);
            $table->addColumn('label', Types::STRING, ['notnull' => false, 'length' => 255]);
            $table->setPrimaryKey(['id']);
            $table->addUniqueIndex(['poll_id', 'type', 'ref_id'], 'sv_voters_unique_idx');
            $table->addIndex(['type', 'ref_id'], 'sv_voters_ref_idx');
        }

        return $schema;
    }

    public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
        $count = $this->backfill->run();
        if ($count > 0) {
            $output->info("Himitsu: voter list created for $count existing polls");
        }
    }
}
