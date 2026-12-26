#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# PHP unit tests of this checkout in PHP containers (factory check "php-unit"), twice: in a PHP without the module
# intl and in one with it (that of the Nextcloud image), as Nextcloud only recommends it. PHPUnit and the OCP stubs
# come from vendor/, which is not in git. Arguments go to PHPUnit: dev/unit/run.sh --filter TallyServiceTest
# Exit: 0 both green, 1 one of them red, 2 when vendor/ is missing or an image has intl or lacks it unexpectedly.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
if [ ! -f vendor/bin/phpunit ] || [ ! -f vendor/autoload.php ]; then
	cat >&2 <<MSG
php-unit: vendor/ is missing or incomplete, so there is no PHPUnit. Install the locked packages (needs the network):
  cd "$PWD" && composer install
or, without composer on this machine:
  docker run --rm -u "\$(id -u):\$(id -g)" -e COMPOSER_HOME=/tmp/composer -v "$PWD:/app" -w /app composer:2 install
MSG
	exit 2
fi
rc=0
unit() { # image, 0 or 1: does its PHP have intl?
	local php=(docker run --rm -v "$PWD:/app:ro" -w /app --entrypoint php "$1")
	[ "$("${php[@]}" -r 'echo (int)extension_loaded("intl");')" = "$2" ] || { echo "php-unit: PHP of $1: expected intl=$2" >&2; exit 2; }
	echo "== $1, intl=$2"
	"${php[@]}" vendor/bin/phpunit -c tests/phpunit.xml "${@:3}" || rc=1
}
unit php:8.3-cli 0 "$@"
unit nextcloud:34-apache 1 "$@"
exit "$rc"
