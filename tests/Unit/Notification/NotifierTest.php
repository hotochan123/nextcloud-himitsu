<?php

declare(strict_types=1);

namespace OCA\Himitsu\Tests\Unit\Notification;

use OCA\Himitsu\Notification\Notifier;
use OCA\Himitsu\Tests\Unit\FakeL10n;
use OCP\IURLGenerator;
use OCP\L10N\IFactory;
use OCP\Notification\INotification;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class NotifierTest extends TestCase {
    public static function subjects(): array {
        return [['new_poll'], ['closing_soon'], ['results_available'], ['results_distributed'], ['deleted_before_end']];
    }

    /** Nextcloud inverts notification icons in dark mode, so only the black symbol is visible in both. */
    #[DataProvider('subjects')]
    public function testTheIconIsTheBlackSymbol(string $subject): void {
        $l10n = $this->createStub(IFactory::class);
        $l10n->method('get')->willReturn(FakeL10n::english());
        $urls = $this->createStub(IURLGenerator::class);
        $urls->method('imagePath')->willReturnCallback(fn (string $app, string $file) => "/$app/img/$file");
        $urls->method('getAbsoluteURL')->willReturnCallback(fn (string $path) => 'https://cloud.example' . $path);

        $notification = $this->createMock(INotification::class);
        $notification->method('getApp')->willReturn('himitsu');
        $notification->method('getSubject')->willReturn($subject);
        $notification->method('getSubjectParameters')->willReturn(['title' => 'Kantine']);
        $notification->method('getMessageParameters')->willReturn([]);
        $notification->method('getObjectId')->willReturn('7');
        $notification->expects($this->once())->method('setIcon')
            ->with('https://cloud.example/himitsu/img/app-dark.svg')->willReturnSelf();

        (new Notifier($l10n, $urls))->prepare($notification, 'en');
    }

    public function testADeletedPollIsNamedWithoutResultOrLink(): void {
        $l10n = $this->createStub(IFactory::class);
        $l10n->method('get')->willReturn(FakeL10n::english());
        $notification = $this->createMock(INotification::class);
        $notification->method('getApp')->willReturn('himitsu');
        $notification->method('getSubject')->willReturn('deleted_before_end');
        $notification->method('getSubjectParameters')->willReturn(['title' => 'Kantine']);
        $notification->expects($this->once())->method('setParsedSubject')->with('Poll deleted before it ended: Kantine')->willReturnSelf();
        $notification->expects($this->once())->method('setParsedMessage')->with('There is no result. Any votes already cast were deleted with it.')->willReturnSelf();
        $notification->expects($this->never())->method('setLink');
        (new Notifier($l10n, $this->createStub(IURLGenerator::class)))->prepare($notification, 'en');
    }
}
