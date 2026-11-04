<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Service\AnonymizationService;
use OCP\Security\ICrypto;
use PHPUnit\Framework\TestCase;

class AnonymizationServiceTest extends TestCase {
    private const SECRET = 'instance-secret-of-the-test';

    /** @var string[] every message the service handed to calculateHMAC */
    private array $messages = [];

    private function service(string $secret = self::SECRET): AnonymizationService {
        $crypto = $this->createMock(ICrypto::class);
        // like NC 34: calculateHMAC returns RAW bytes (they may contain NUL), not hex
        $crypto->method('calculateHMAC')->willReturnCallback(function (string $message) use ($secret): string {
            $this->messages[] = $message;
            return hash_hmac('sha256', $message, $secret, true);
        });
        return new AnonymizationService($crypto);
    }

    public function testSamePollAndUserGiveTheSameToken(): void {
        $s = $this->service();
        $this->assertSame($s->tokenFor(7, 'alice'), $s->tokenFor(7, 'alice'));
    }

    public function testOtherPollGivesAnotherToken(): void {
        $s = $this->service();
        $this->assertNotSame($s->tokenFor(7, 'alice'), $s->tokenFor(8, 'alice'));
    }

    public function testOtherUserGivesAnotherToken(): void {
        $s = $this->service();
        $this->assertNotSame($s->tokenFor(7, 'alice'), $s->tokenFor(7, 'bob'));
    }

    public function testOtherInstanceSecretGivesAnotherToken(): void {
        $this->assertNotSame($this->service()->tokenFor(7, 'alice'), $this->service('other')->tokenFor(7, 'alice'));
    }

    public function testTokenIsSixtyFourHexCharsWithoutTheUid(): void {
        foreach (['alice', 'Bob Müller', 'deadbeef', str_repeat('x', 64)] as $uid) {
            $token = $this->service()->tokenFor(12, $uid);
            $this->assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $token);
            // neither the uid itself nor its hex form is part of the token
            $this->assertStringNotContainsString($uid, $token);
            $this->assertStringNotContainsString(bin2hex($uid), $token);
        }
    }

    public function testTokenHasNoNulBytes(): void {
        // raw HMAC bytes would break PostgreSQL (SQLSTATE 22021); the token is hex only
        for ($poll = 1; $poll <= 50; $poll++) {
            $this->assertStringNotContainsString("\0", $this->service()->tokenFor($poll, 'alice'));
        }
    }

    public function testHmacInputIsPollIdColonUid(): void {
        $this->service()->tokenFor(42, 'carol');
        $this->assertSame(['42:carol'], $this->messages);
    }
}
