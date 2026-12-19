/** Fixed vocabulary only: never log a token, URL, SQL, payload or raw error. */
export function workerFailure(error, stage) {
  const code = error?.code;
  if (code === 'TELEGRAM_TOKEN_INVALID') return 'TOKEN_INVALID';
  if (code === 'TELEGRAM_RATE_LIMITED') return 'RATE_LIMITED';
  if (code === 'TELEGRAM_UNAVAILABLE') return ['API_TIMEOUT','INVALID_RESPONSE','POLL_CONFLICT','API_REJECTED'].includes(error.reason) ? error.reason : 'TRANSPORT_UNAVAILABLE';
  if (/^(08|53|57|58)/.test(code ?? '') || ['ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT'].includes(code)) return 'DATABASE_UNAVAILABLE';
  if (/Query read timeout|Connection terminated|Connection ended|Connection closed/i.test(error?.message ?? '')) return 'DATABASE_UNAVAILABLE';
  if (/^[0-9A-Z]{5}$/.test(code ?? '')) return 'DATABASE_REJECTED';
  return stage === 'updates' ? 'UPDATE_PROCESSING_FAILED' : 'WORKER_STEP_FAILED';
}

export function workerRetryDelay(attempt, retryAfter) {
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(86400,retryAfter)*1000;
  // The old inner loop slept for 256 seconds even after the DB channel recovered.
  return Math.min(15000,1000*2**Math.min(Math.max(1,attempt),4));
}
