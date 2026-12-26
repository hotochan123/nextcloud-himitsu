<template>
	<!-- What could not be loaded or saved, with another try. It stays while that try runs, so nothing jumps, and the button
		keeps the keyboard focus (aria-busy, never disabled) in case the try fails, too. -->
	<div class="sv-notice sv-notice--error sv-load-failed" role="alert">
		<SvIcon name="alert" extra-class="sv-ico" />
		<div>
			<b>{{ text }}</b>
			<p v-if="detail" class="sv-load-failed__detail">{{ detail }}</p>
			<button ref="button"
				type="button"
				class="sv-btn sv-btn--secondary sv-load-failed__retry"
				:aria-busy="busy ? 'true' : undefined"
				@click="busy || $emit('retry')">
				<SvIcon v-if="busy" name="spinner" extra-class="sv-spin" /> {{ t('himitsu', 'Try again') }}
			</button>
		</div>
	</div>
</template>

<script>
import SvIcon from './SvIcon.vue'

export default {
	name: 'LoadFailed',
	components: { SvIcon },
	props: {
		text: { type: String, required: true },
		detail: { type: String, default: '' },
		busy: { type: Boolean, default: false },
	},
	// focus-lost: the notice goes away with the keyboard focus on its button; the parent gives it a new place
	emits: ['retry', 'focus-lost'],
	beforeUnmount() {
		if (this.$refs.button === document.activeElement) {
			this.$emit('focus-lost')
		}
	},
}
</script>

<style scoped>
.sv-load-failed {
	overflow-wrap: anywhere;
}
.sv-load-failed__detail {
	margin: 0;
}
.sv-load-failed__retry {
	--sv-b-margin: 8px 0 0;
}
</style>
