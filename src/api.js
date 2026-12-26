import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import access from './access.js'
import { createApi } from './apiClient.js'

access.watchAnswers(axios)

export default createApi(axios, generateUrl)
