// The example-only bridge returns fixed diagnostic metadata, never key material.
const OUTCOMES = ['verified', 'encrypted', 'rejected', 'cancelled'];
const PHASES = [
  'key_setup', 'prompt_setup', 'prompt_error', 'prompt', 'negative_button', 'timeout',
  'activity_destroyed', 'unexpected_authentication_type', 'missing_crypto_object', 'do_final',
];
const CATEGORIES = ['NONE', 'USER_AUTHENTICATION_REQUIRED', 'OTHER_CRYPTO_ERROR'];

function numericCode(value) {
  return Number.isInteger(value) && value >= 0 && value <= 999 ? value : null;
}

export async function runPlatformCryptoProbe(probe, operation) {
  if (operation !== 'verify' && operation !== 'encrypt') throw new Error('Unsupported platform probe operation');
  const result = await probe.run({ operation });
  return {
    outcome: OUTCOMES.includes(result?.outcome) ? result.outcome : 'rejected',
    phase: PHASES.includes(result?.phase) ? result.phase : null,
    promptSucceeded: result?.promptSucceeded === true,
    category: CATEGORIES.includes(result?.category) ? result.category : null,
    cleanup: typeof result?.cleanup === 'boolean' ? result.cleanup : null,
    authenticationType: numericCode(result?.authenticationType),
    promptCode: numericCode(result?.promptCode),
    keystoreCode: numericCode(result?.keystoreCode),
  };
}
