<template>
	<svg class="sv-ico" :class="extraClass" aria-hidden="true" focusable="false"><use :href="href" /></svg>
</template>

<script>
/**
 * One icon of Himitsu's sprite (SvIconSprite.vue).
 * Use: <SvIcon name="lock" />, in a notice <SvIcon name="info" extra-class="sv-ico" />
 * What it stands in sets its size (.sv-chip svg, .sv-btn svg, .sv-notice .sv-ico …), else the 1em of designsystem.css.
 * Icons are decoration (aria-hidden): the text beside them, or the aria-label of their button, says what is meant.
 */
export default {
	name: 'SvIcon',
	props: {
		name: { type: String, required: true },
		extraClass: { type: String, default: '' },
	},
	computed: {
		href() {
			return '#i-' + this.name
		},
	},
}
</script>
