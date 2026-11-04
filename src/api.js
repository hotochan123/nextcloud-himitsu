import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import { createApi } from './apiClient.js'

export default createApi(axios, generateUrl)
