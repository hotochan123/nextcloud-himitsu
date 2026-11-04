const webpackConfig = require('@nextcloud/webpack-vue-config')

webpackConfig.entry = {
	'main': { import: require('path').join(__dirname, 'src', 'main.js') },
	'admin': { import: require('path').join(__dirname, 'src', 'admin.js') },
}

// Chunks load from where the main script came from. The shared config's default, /apps/<app>/js/, is wrong for
// an app installed under custom_apps/ (404 for every lazy-loaded view, seen 2026-11-03 on production).
webpackConfig.output.publicPath = 'auto'

module.exports = webpackConfig
