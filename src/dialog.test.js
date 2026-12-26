import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { dialogMixin, MODAL_LEAVE_MS } from './dialog.js'

function element() {
	return { isConnected: true, focused: 0, focus() { this.focused++ } }
}

/** The mixin on a plain object; the page's focus is on `active`. */
function vm(active = element()) {
	globalThis.document = { activeElement: active }
	const v = { ...dialogMixin.data() }
	for (const [k, f] of Object.entries(dialogMixin.methods)) v[k] = f.bind(v)
	v.$nextTick = (f) => f()
	return v
}

test('the button of the click gets the focus back, once the dialog hides', () => {
	const page = element(), button = element()
	const v = vm(page)
	v.openDialog('close', { currentTarget: button })
	dialogMixin.watch.dialogShown.call(v, true)
	assert.deepEqual([page.focused, button.focused], [0, 0])
	v.hideDialog()
	dialogMixin.watch.dialogShown.call(v, false)
	assert.deepEqual([page.focused, button.focused], [0, 1])
})

test('without a click what had the focus gets it back, unless it is gone', () => {
	const field = element()
	const v = vm(field)
	v.openDialog('discard')
	globalThis.document.activeElement = element()
	v.returnFocus()
	assert.equal(field.focused, 1)
	field.isConnected = false
	v.returnFocus()
	assert.equal(field.focused, 1)
})

test('openDialog mounts and shows the named dialog', () => {
	const v = vm()
	v.openDialog('close')
	assert.equal(v.dialog, 'close')
	assert.equal(v.dialogShown, true)
})

test('hideDialog hides at once and unmounts only after the fade-out', () => {
	mock.timers.enable({ apis: ['setTimeout'] })
	try {
		const v = vm()
		v.openDialog('delete')
		v.hideDialog()
		assert.equal(v.dialogShown, false)
		assert.equal(v.dialog, 'delete', 'still mounted while it fades out')
		mock.timers.tick(MODAL_LEAVE_MS - 1)
		assert.equal(v.dialog, 'delete')
		mock.timers.tick(1)
		assert.equal(v.dialog, null)
	} finally {
		mock.timers.reset()
	}
})

test('opening again during the fade-out keeps the dialog mounted', () => {
	mock.timers.enable({ apis: ['setTimeout'] })
	try {
		const v = vm()
		v.openDialog('close')
		v.hideDialog()
		mock.timers.tick(100)
		v.openDialog('close')
		mock.timers.tick(MODAL_LEAVE_MS)
		assert.equal(v.dialog, 'close')
		assert.equal(v.dialogShown, true)
	} finally {
		mock.timers.reset()
	}
})

test('NcModal close (button, Escape) unmounts a dialog it has hidden', () => {
	const v = vm()
	v.openDialog('create')
	v.dialogShown = false // v-model:show from NcModal's close()
	v.onDialogClose()
	assert.equal(v.dialog, null)
})
