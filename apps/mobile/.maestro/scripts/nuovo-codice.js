// Un codice monouso nuovo per un secondo accesso nello stesso flusso (ripristino.yaml): lo
// chiede a scripts/e2e.mjs su OTP_URL, un indirizzo di questo PC. La chiave segreta di Supabase
// resta nello script; qui arriva solo il codice, in output.otp.
const response = http.get(OTP_URL);
if (response.status !== 200) {
  throw new Error('Codice monouso non ottenuto da scripts/e2e.mjs: HTTP ' + response.status);
}
output.otp = response.body.trim();
