<?php

declare(strict_types=1);

namespace OCA\Himitsu;

class Constants {
    // Abstimmungsmodi
    public const MODE_SIMPLE_MAJORITY = 'simple_majority';       // relative Mehrheit: meiste Stimmen gewinnt
    public const MODE_ABSOLUTE_MAJORITY = 'absolute_majority';   // > 50 % aller abgegebenen Stimmen
    public const MODE_TWO_THIRDS = 'two_thirds_majority';        // mindestens 2/3 der abgegebenen Stimmen
    public const MODE_RESISTANCE = 'resistance';                 // Widerstandsabfrage / systemisches Konsensieren
    public const MODE_CONSENT = 'consent';                       // Konsent: zustimmung/bedenken/einspruch
    public const MODE_MULTIPLE_CHOICE = 'multiple_choice';       // mehrere Optionen wählbar, Punktesumme
    public const MODE_RANKED_CHOICE = 'ranked_choice';           // Rangfolge, Instant-Runoff

    public const ALL_MODES = [
        self::MODE_SIMPLE_MAJORITY,
        self::MODE_ABSOLUTE_MAJORITY,
        self::MODE_TWO_THIRDS,
        self::MODE_RESISTANCE,
        self::MODE_CONSENT,
        self::MODE_MULTIPLE_CHOICE,
        self::MODE_RANKED_CHOICE,
    ];

    // Quelle der Wahlberechtigten
    public const SOURCE_GROUP = 'group';
    public const SOURCE_CIRCLE = 'circle';
    public const SOURCE_USER = 'user';       // ein einzelnes Konto (nur in himitsu_voters)
    public const SOURCE_MIXED = 'mixed';     // source_type neuer Abstimmungen: Liste in himitsu_voters

    // Wahlberechtigten-Liste: mind. 3 Personen (sonst bleibt die Wahl nicht geheim), max. 100 Einträge
    public const MIN_ELIGIBLE_VOTERS = 3;
    public const MAX_VOTER_ENTRIES = 100;

    // Highest allowed average resistance * 10 when a resistance poll is created without one (5 of 10)
    public const DEFAULT_RESISTANCE_THRESHOLD = 50;

    // Konsent-Antwortwerte
    public const CONSENT_YES = 'yes';
    public const CONSENT_RESERVATION = 'reservation';
    public const CONSENT_OBJECTION = 'objection';

    public const CONSENT_VALUES = [
        self::CONSENT_YES,
        self::CONSENT_RESERVATION,
        self::CONSENT_OBJECTION,
    ];

    // Poll-Status
    public const STATUS_OPEN = 'open';
    public const STATUS_CLOSED = 'closed';
}
