'use strict';
// "No answer" is not an answer (v0.7.68). When fetch itself fails (no internet, no DNS, connection cut,
// time-out), we know nothing about the auction or the email. An HTTP error is different: the other side did answer.
function noAnswer(e) {
  if (!e || e.status) return false;
  return e.name === 'TimeoutError' || e.name === 'AbortError' || (e.name === 'TypeError' && /^(fetch failed|terminated)$/.test(e.message));
}

module.exports = { noAnswer };
