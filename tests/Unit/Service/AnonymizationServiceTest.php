<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Service;

use OCA\Himitsu\Service\AnonymizationService;
use OCP\IAppConfig;
use OCP\Security\ICrypto;
use PHPUnit\Framework\TestCase;

class AnonymizationServiceTest extends TestCase {
    private const SECRET = 'instance-secret-of-the-test';

    /** @var string[] every message the service handed to calculateHMAC */
    private array $messages = [];
    /** @var array<string, int> app config values */
    private array $config = [];

    private function service(string $secret = self::SECRET): AnonymizationService {
        $crypto = $this->createMock(ICrypto::class);
        // like NC 34: calculateHMAC returns RAW bytes (they may contain NUL), not hex
        $crypto->method('calculateHMAC')->willReturnCallback(function (string $message) use ($secret): string {
            $this->messages[] = $message;
            return hash_hmac('sha256', $message, $secret, true);
        });
        $config = $this->createMock(IAppConfig::class);
        $config->method('getValueInt')->willReturnCallback(fn (string $app, string $key, int $default = 0, bool $lazy = false) => $this->config[$key] ?? $default);
        $config->method('setValueInt')->willReturnCallback(function (string $app, string $key, int $value, bool $lazy = false, bool $sensitive = false): bool {
            $this->assertTrue($app === 'himitsu' && $lazy && $sensitive && strlen($key) <= 64);
            $this->config[$key] = $value;
            return true;
        });
        return new AnonymizationService($crypto, $config);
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

    public function testATokenWithoutADeletedPredecessorStaysWhatItAlwaysWas(): void {
        $this->assertSame(substr(hash_hmac('sha256', '42:carol', self::SECRET), 0, 64), $this->service()->tokenFor(42, 'carol'));
        $this->assertContains('42:carol', $this->messages);
    }

    public function testARetiredUserIdGetsOtherTokensInEveryPollEachTime(): void {
        $s = $this->service();
        foreach (['4711', 'Ünal Ö.'] as $uid) {
            $seen = [$s->tokenFor(7, $uid), $s->tokenFor(8, $uid)];
            foreach ([1, 2] as $time) {
                $s->retire($uid);
                array_push($seen, $s->tokenFor(7, $uid), $s->tokenFor(8, $uid));
                // another request reads the same generation
                $this->assertSame($s->tokenFor(7, $uid), $this->service()->tokenFor(7, $uid));
            }
            $this->assertCount(6, array_unique($seen), $uid);
        }
        $this->assertSame($this->service()->tokenFor(7, 'alice'), hash_hmac('sha256', '7:alice', self::SECRET), 'others keep theirs');
    }

    public function testTheConfigNamesNoRetiredAccount(): void {
        $this->service()->retire('alice');
        $this->assertCount(1, $this->config);
        $this->assertStringNotContainsString('alice', (string)array_key_first($this->config));
        $this->assertStringNotContainsString(bin2hex('alice'), (string)array_key_first($this->config));
    }
}
