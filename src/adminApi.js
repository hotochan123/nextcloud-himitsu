// The administration's client in the browser. Without the access watch of api.js: administrators always keep access.
import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import { createAdminApi } from './adminApiClient.js'

export default createAdminApi(axios, generateUrl)
