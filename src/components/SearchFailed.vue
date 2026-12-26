<template>
	<!-- A failed people search, shown above the entries that still match. Goes into NcSelect's footer slot and is moved up by
		designsystem.css: the arrow keys scroll to the n-th child of the list, which a header would shift by one. -->
	<li class="sv-voters__failed" role="none">
		<p class="sv-hint sv-hint--warn"><SvIcon name="alert" /> {{ text }}</p>
		<button type="button" class="sv-btn sv-btn--secondary" @click="$emit('retry')">
			{{ t('himitsu', 'Try again') }}
		</button>
	</li>
</template>

<script>
import SvIcon from './SvIcon.vue'

export default {
	name: 'SearchFailed',
	components: { SvIcon },
	props: { text: { type: String, required: true } },
	emits: ['retry'],
}
</script>

<style scoped>
.sv-voters__failed {
	padding: 4px 12px 10px;
	white-space: normal;
}
.sv-voters__failed .sv-hint {
	margin: 0 0 8px;
	font-size: var(--sv-fs-body);
}
</style>
