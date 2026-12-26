<?php

declare(strict_types=1);

/**
 * Stand-ins for the few classes of the optional Circles app that TeamService uses. The integration run
 * (dev/it) checks the same calls against the real app.
 */

namespace OCA\Circles {
	if (!class_exists(CirclesManager::class)) {
		class CirclesManager {
			public function startSuperSession(bool $forceSync = false): void {
			}
			public function stopSession(): void {
			}
			public function getCircle(string $singleId): Model\Circle {
				return new Model\Circle();
			}
		}
	}
}

namespace OCA\Circles\Model {
	if (!class_exists(Circle::class)) {
		class Circle {
			/** @return Member[] */
			public function getInheritedMembers(): array {
				return [];
			}
		}
	}
	if (!class_exists(Member::class)) {
		class Member {
			public const LEVEL_MEMBER = 1;
			public const TYPE_USER = 1;

			public function __construct(private string $uid, private int $type, private int $level, private bool $local) {
			}
			public function getUserId(): string {
				return $this->uid;
			}
			public function getUserType(): int {
				return $this->type;
			}
			public function getLevel(): int {
				return $this->level;
			}
			public function isLocal(): bool {
				return $this->local;
			}
		}
	}
}
