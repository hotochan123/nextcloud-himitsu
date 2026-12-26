<?php

declare(strict_types=1);

return [
    'routes' => [
        // SPA-Einstiegspunkt
        ['name' => 'page#index', 'url' => '/', 'verb' => 'GET'],
        ['name' => 'page#index', 'url' => '/poll/{id}', 'verb' => 'GET', 'requirements' => ['id' => '\d+'], 'postfix' => 'poll'],

        // Wahlberechtigte Gruppen/Circles zur Auswahl beim Erstellen
        ['name' => 'poll_api#eligibleSources', 'url' => '/api/1.0/sources', 'verb' => 'GET'],
        // Personensuche (Teilen-Suche) und Zählung der Wahlberechtigten im Assistenten
        ['name' => 'poll_api#searchPeople', 'url' => '/api/1.0/sources/users', 'verb' => 'GET'],
        ['name' => 'poll_api#countVoters', 'url' => '/api/1.0/voters/count', 'verb' => 'POST'],

        // Poll CRUD
        ['name' => 'poll_api#index', 'url' => '/api/1.0/polls', 'verb' => 'GET'],
        ['name' => 'poll_api#create', 'url' => '/api/1.0/polls', 'verb' => 'POST'],
        ['name' => 'poll_api#show', 'url' => '/api/1.0/polls/{id}', 'verb' => 'GET', 'requirements' => ['id' => '\d+']],
        ['name' => 'poll_api#close', 'url' => '/api/1.0/polls/{id}/close', 'verb' => 'POST', 'requirements' => ['id' => '\d+']],
        ['name' => 'poll_api#votesToLose', 'url' => '/api/1.0/polls/{id}/votes', 'verb' => 'GET', 'requirements' => ['id' => '\d+']],
        ['name' => 'poll_api#destroy', 'url' => '/api/1.0/polls/{id}', 'verb' => 'DELETE', 'requirements' => ['id' => '\d+']],

        // Abstimmen + Ergebnis
        ['name' => 'poll_api#vote', 'url' => '/api/1.0/polls/{id}/vote', 'verb' => 'POST', 'requirements' => ['id' => '\d+']],
        ['name' => 'poll_api#results', 'url' => '/api/1.0/polls/{id}/results', 'verb' => 'GET', 'requirements' => ['id' => '\d+']],
        ['name' => 'poll_api#exportResults', 'url' => '/api/1.0/polls/{id}/results/export', 'verb' => 'GET', 'requirements' => ['id' => '\d+']],

        // Admin: Zugriffsverwaltung (nur Admins, vom Framework erzwungen)
        ['name' => 'admin_api#getSettings', 'url' => '/api/1.0/admin/settings', 'verb' => 'GET'],
        ['name' => 'admin_api#saveSettings', 'url' => '/api/1.0/admin/settings', 'verb' => 'POST'],
        ['name' => 'admin_api#searchUsers', 'url' => '/api/1.0/admin/users', 'verb' => 'GET'],
        ['name' => 'admin_api#orphanedPolls', 'url' => '/api/1.0/admin/polls', 'verb' => 'GET'],
        ['name' => 'admin_api#deleteOrphanedPoll', 'url' => '/api/1.0/admin/polls/{id}', 'verb' => 'DELETE', 'requirements' => ['id' => '\d+']],
    ],
];
