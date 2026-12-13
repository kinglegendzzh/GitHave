const DEFAULT_BASE_URL = 'http://127.0.0.1:19151'
const DEFAULT_MAX_ATTEMPTS = 81
const DEFAULT_RETRY_DELAY_MS = 100
const TRANSIENT_STATUS_CODES = new Set([502, 503, 504])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function waitFor(delay) {
  return new Promise((resolve) => setTimeout(resolve, delay))
}

export function createGitHaveRepositoryRequest({
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  waitImpl = waitFor
} = {}) {
  if (
    typeof fetchImpl !== 'function' ||
    typeof waitImpl !== 'function' ||
    !Number.isSafeInteger(maxAttempts) ||
    maxAttempts < 1 ||
    !Number.isSafeInteger(retryDelayMs) ||
    retryDelayMs < 0
  ) {
    throw new TypeError('Invalid GitHave repository API configuration')
  }

  return async function gitHaveRepositoryRequest({ method, path: requestPath } = {}) {
    if (method !== 'GET' || !/^\/repos(?:\/list|\/[A-Za-z0-9._:-]+)$/u.test(requestPath)) {
      fail('PRODUCTION_REPOSITORY_INVALID', 'GitHave repository request is invalid')
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let response
      try {
        response = await fetchImpl(`${baseUrl}${requestPath}`, {
          method: 'GET',
          headers: { accept: 'application/json' }
        })
      } catch {
        if (attempt === maxAttempts) {
          fail('PRODUCTION_REPOSITORY_UNAVAILABLE', 'GitHave repository API did not become ready')
        }
        await waitImpl(retryDelayMs)
        continue
      }

      if (response.ok) return response.json()
      if (!TRANSIENT_STATUS_CODES.has(response.status) || attempt === maxAttempts) {
        fail('PRODUCTION_REPOSITORY_UNAVAILABLE', 'GitHave repository request failed')
      }
      await waitImpl(retryDelayMs)
    }

    fail('PRODUCTION_REPOSITORY_UNAVAILABLE', 'GitHave repository API did not become ready')
  }
}
