<template>
	<!-- How the last saving went. A failure stays, with another try, until everything is saved. The place for the rest keeps its
		height while it is empty, and lets every click through: at the edge of the window it lies over the page. -->
	<LoadFailed v-if="failed"
		class="sv-save-failed"
		:text="t('himitsu', 'Not saved')"
		:detail="failed.reason"
		:busy="state === 'saving'"
		@retry="$emit('retry')"
		@focus-lost="$emit('focus-lost')" />
	<div v-else class="sv-admin__status" aria-live="polite">
		<span v-if="state === 'saving'" class="sv-chip sv-chip--neutral">
			<SvIcon name="spinner" extra-class="sv-spin" /> {{ t('himitsu', 'Saving…') }}
		</span>
		<span v-else-if="state === 'saved'" class="sv-chip sv-chip--ok">
			<SvIcon name="check" /> {{ t('himitsu', 'Saved') }}
		</span>
	</div>
</template>

<script>
import LoadFailed from './LoadFailed.vue'
import SvIcon from './SvIcon.vue'

export default {
	name: 'SaveStatus',
	components: { LoadFailed, SvIcon },
	props: {
		state: { type: String, required: true },
		// { reason } of a failure not made good yet, or null
		failed: { type: Object, default: null },
	},
	emits: ['retry', 'focus-lost'],
}
</script>

<style scoped>
.sv-admin__status {
	height: 24px;
	pointer-events: none;
}
/* as high as its place, also on the admin page, where nothing sets border-box */
.sv-chip {
	box-sizing: border-box;
	height: 24px;
	padding-block: 0;
	box-shadow: var(--sv-shadow);
}
</style>
