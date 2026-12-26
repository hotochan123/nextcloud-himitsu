// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routerBase } from './routerBase.js'

const FB = '/fallback/apps/himitsu'

test('pretty URL: the base is /apps/himitsu', () => {
	assert.equal(routerBase('/apps/himitsu/', FB), '/apps/himitsu')
	assert.equal(routerBase('/apps/himitsu', FB), '/apps/himitsu')
	assert.equal(routerBase('/apps/himitsu/poll/7', FB), '/apps/himitsu')
})

test('a link with index.php keeps index.php in the base', () => {
	assert.equal(routerBase('/index.php/apps/himitsu/', FB), '/index.php/apps/himitsu')
	assert.equal(routerBase('/index.php/apps/himitsu/poll/7', FB), '/index.php/apps/himitsu')
})

test('Nextcloud in a sub folder keeps its prefix', () => {
	assert.equal(routerBase('/nc/index.php/apps/himitsu', FB), '/nc/index.php/apps/himitsu')
	assert.equal(routerBase('/nc/apps/himitsu/poll/3', FB), '/nc/apps/himitsu')
})

test('another app or page whose path only starts like it gives the fallback', () => {
	assert.equal(routerBase('/apps/himitsuX/', FB), FB)
	assert.equal(routerBase('/settings/admin', FB), FB)
	assert.equal(routerBase('', FB), FB)
})

test('a longer app name before the real segment is skipped', () => {
	assert.equal(routerBase('/apps/himitsux/apps/himitsu/poll/1', FB), '/apps/himitsux/apps/himitsu')
})
