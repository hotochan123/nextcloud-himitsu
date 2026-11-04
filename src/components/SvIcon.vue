<template>
	<svg class="sv-ico" :class="extraClass" aria-hidden="true" focusable="false"><use :href="href" /></svg>
</template>

<script>
/**
 * Ein einzelnes Icon aus dem Himitsu-Sprite (siehe SvIconSprite.vue).
 * Verwendung: <SvIcon name="lock" />  ·  im Notice: <SvIcon name="info" extra-class="sv-ico" />
 * Größe steuert das Kontext-CSS (.sv-chip svg, .sv-btn svg, .sv-notice .sv-ico …);
 * ohne Kontext greift die 1em-Basis aus designsystem.css.
 * Icons sind dekorativ (aria-hidden) — sie begleiten immer Text; die
 * Bedeutung trägt der Text bzw. das aria-label des umgebenden Buttons.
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
