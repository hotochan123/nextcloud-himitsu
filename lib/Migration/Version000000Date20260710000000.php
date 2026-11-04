<?php

declare(strict_types=1);

namespace OCA\Himitsu\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

class Version000000Date20260710000000 extends SimpleMigrationStep {

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if (!$schema->hasTable('himitsu_polls')) {
            $table = $schema->createTable('himitsu_polls');
            $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
            $table->addColumn('title', Types::STRING, ['notnull' => true, 'length' => 255]);
            $table->addColumn('description', Types::TEXT, ['notnull' => false]);
            $table->addColumn('mode', Types::STRING, ['notnull' => true, 'length' => 64]);
            $table->addColumn('source_type', Types::STRING, ['notnull' => true, 'length' => 16]);
            $table->addColumn('source_id', Types::STRING, ['notnull' => true, 'length' => 255]);
            $table->addColumn('owner_uid', Types::STRING, ['notnull' => true, 'length' => 64]);
            $table->addColumn('status', Types::STRING, ['notnull' => true, 'length' => 16, 'default' => 'open']);
            $table->addColumn('threshold_percent', Types::INTEGER, ['notnull' => false, 'default' => 0]);
            $table->addColumn('created_at', Types::BIGINT, ['notnull' => true]);
            $table->addColumn('closes_at', Types::BIGINT, ['notnull' => false]);
            $table->setPrimaryKey(['id']);
            $table->addIndex(['owner_uid'], 'sv_polls_owner_idx');
            $table->addIndex(['status'], 'sv_polls_status_idx');
        }

        if (!$schema->hasTable('himitsu_options')) {
            $table = $schema->createTable('himitsu_options');
            $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
            $table->addColumn('poll_id', Types::BIGINT, ['notnull' => true]);
            $table->addColumn('text', Types::STRING, ['notnull' => true, 'length' => 500]);
            $table->addColumn('position', Types::INTEGER, ['notnull' => true, 'default' => 0]);
            $table->setPrimaryKey(['id']);
            $table->addIndex(['poll_id'], 'sv_options_poll_idx');
        }

        if (!$schema->hasTable('himitsu_votes')) {
            $table = $schema->createTable('himitsu_votes');
            $table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
            $table->addColumn('poll_id', Types::BIGINT, ['notnull' => true]);
            // Bewusst KEINE user_id-Spalte -> siehe Vote.php Docblock.
            $table->addColumn('token_hash', Types::STRING, ['notnull' => true, 'length' => 64]);
            $table->addColumn('payload', Types::TEXT, ['notnull' => true]);
            $table->addColumn('created_at', Types::BIGINT, ['notnull' => true]);
            $table->setPrimaryKey(['id']);
            $table->addUniqueIndex(['poll_id', 'token_hash'], 'sv_votes_unique_idx');
        }

        return $schema;
    }
}
