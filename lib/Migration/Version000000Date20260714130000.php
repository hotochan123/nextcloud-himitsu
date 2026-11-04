<?php

declare(strict_types=1);

namespace OCA\Himitsu\Migration;

use Closure;
use OCA\Himitsu\BackgroundJob\CloseExpiredPollsJob;
use OCP\BackgroundJob\IJobList;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/**
 * Frist/Quorum/Benachrichtigungen:
 *  - quorum_percent: Mindestbeteiligung in % (0 = keine)
 *  - reminder_sent:  Dedupe-Flag für die "läuft bald ab"-Erinnerung (0/1)
 * Registriert außerdem den TimedJob, der abgelaufene Abstimmungen schließt.
 */
class Version000000Date20260714130000 extends SimpleMigrationStep {

    public function __construct(private IJobList $jobList) {
    }

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if ($schema->hasTable('himitsu_polls')) {
            $table = $schema->getTable('himitsu_polls');
            if (!$table->hasColumn('quorum_percent')) {
                $table->addColumn('quorum_percent', Types::INTEGER, ['notnull' => false, 'default' => 0]);
            }
            if (!$table->hasColumn('reminder_sent')) {
                $table->addColumn('reminder_sent', Types::SMALLINT, ['notnull' => false, 'default' => 0]);
            }
        }

        return $schema;
    }

    public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
        if (!$this->jobList->has(CloseExpiredPollsJob::class, null)) {
            $this->jobList->add(CloseExpiredPollsJob::class);
        }
    }
}
