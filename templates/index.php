<?php
/** @var \OCP\IL10N $l */
/** @var array $_ */

\OCP\Util::addScript('himitsu', 'himitsu-main');
// CSS wird vom JS-Bundle injiziert (vue-style-loader) — kein separates css/ vorhanden.
?>
<div id="himitsu-app"></div>
