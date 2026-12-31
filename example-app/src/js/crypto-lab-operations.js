// Research-only: fixed fictitious values; never use real credentials here.
const LAB = Object.freeze({
  "hybridKey": "capgo.research.9.0.3.hybrid.v1",
  "symmetricServer": "capgo.research.9.0.3.symmetric.v1",
  "value": "capgo-research-dummy-value"
});

export async function runCryptoLabOperation(native, accessControl, mode, operation) {
  if (!['hybrid', 'symmetric'].includes(mode)) throw new Error('Unknown lab mode');
  const protection = { accessControl, authValidityDuration: 0, maxAttempts: 5 };
  const prompt = {
    title: 'Research: ' + mode + ' ' + operation,
    description: 'Authenticate to test the dummy entry',
    maxAttempts: 5,
  };
  if (mode === 'hybrid') {
    if (operation === 'save') {
      await native.setData({ key: LAB.hybridKey, value: LAB.value, ...protection, ...prompt });
      return { outcome: 'saved' };
    }
    if (operation === 'read') {
      const result = await native.getSecureData({ key: LAB.hybridKey, ...prompt });
      return { outcome: result?.value === LAB.value ? 'matched' : 'mismatch' };
    }
    if (operation === 'delete') {
      await native.deleteData({ key: LAB.hybridKey });
      return { outcome: 'deleted' };
    }
  } else {
    if (operation === 'save') {
      await native.setCredentials({
        server: LAB.symmetricServer,
        username: LAB.value,
        password: LAB.value,
        ...protection,
        ...prompt,
      });
      return { outcome: 'saved' };
    }
    if (operation === 'read') {
      const result = await native.getSecureCredentials({ server: LAB.symmetricServer, ...prompt });
      return { outcome: result?.username === LAB.value && result?.password === LAB.value ? 'matched' : 'mismatch' };
    }
    if (operation === 'delete') {
      await native.deleteCredentials({ server: LAB.symmetricServer });
      return { outcome: 'deleted' };
    }
  }
  throw new Error('Unknown lab operation');
}

export function normalizeCryptoLabError(error) {
  const rawCode = error?.code;
  const code = typeof rawCode === 'number' || typeof rawCode === 'string' ? String(rawCode) : '';
  const diagnostic = typeof error?.message === 'string'
    ? /^(?:Failed to decrypt data: |Failed to decrypt credentials: )category=(UNEXPECTED|PROVIDER_ERROR|KEYSTORE_ERROR|INVALID_KEY|ILLEGAL_BLOCK_SIZE|BAD_PADDING|INTEGRITY_CHECK_FAILED|USER_AUTHENTICATION_REQUIRED|KEY_PERMANENTLY_INVALIDATED)(?: keystoreCode=(\d{1,3}))?$/.exec(error.message)
    : null;
  return {
    outcome: 'rejected',
    code: /^(?:[0-9]|[1-9][0-9])$/.test(code) ? code : null,
    category: diagnostic?.[1] ?? null,
    keystoreCode: diagnostic?.[2] ? Number(diagnostic[2]) : null,
  };
}
