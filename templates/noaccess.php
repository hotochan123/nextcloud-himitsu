<?php
/** @var \OCP\IL10N $l */
/** @var array $_ */
// The page has no app around it, so it brings its own surface: the text would stand on the account's background picture.
?>
<div style="box-sizing: border-box; width: 100%; padding: 15vh 16px 16px;">
	<div id="himitsu-noaccess" style="box-sizing: border-box; max-width: 600px; margin: 0 auto; padding: 32px 24px; text-align: center; background-color: var(--color-main-background); color: var(--color-main-text); border-radius: var(--border-radius-container-large, 16px); box-shadow: 0 2px 8px var(--color-box-shadow, rgba(0, 0, 0, .2));">
		<h2 style="font-size: 20px; font-weight: 700; margin: 0 0 12px;"><?php p($l->t('No access to Himitsu')); ?></h2>
		<p style="color: var(--color-text-maxcontrast);">
			<?php p($l->t('This app is not enabled for your account. Please contact an administrator if you need access.')); ?>
		</p>
	</div>
</div>
