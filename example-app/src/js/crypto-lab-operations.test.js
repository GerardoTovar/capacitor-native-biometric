import { expect, test } from 'bun:test';
import { getLabValiditySeconds, normalizeCryptoLabError, runCryptoLabOperation } from './crypto-lab-operations.js';

const dummy = 'capgo-research-dummy-value';

function fakeNative() {
  const calls = [];
  const native = {
    async setData(options) { calls.push(['setData', options]); },
    async getSecureData(options) { calls.push(['getSecureData', options]); return { value: dummy }; },
    async deleteData(options) { calls.push(['deleteData', options]); },
    async setCredentials(options) { calls.push(['setCredentials', options]); },
    async getSecureCredentials(options) {
      calls.push(['getSecureCredentials', options]);
      return { username: dummy, password: dummy };
    },
    async deleteCredentials(options) { calls.push(['deleteCredentials', options]); },
  };
  return { native, calls };
}

test('hybrid round trip uses protected data API and an independent key', async () => {
  const { native, calls } = fakeNative();
  expect(await runCryptoLabOperation(native, 1, 'hybrid', 'save')).toEqual({ outcome: 'saved' });
  expect(await runCryptoLabOperation(native, 1, 'hybrid', 'read')).toEqual({ outcome: 'matched' });
  expect(await runCryptoLabOperation(native, 1, 'hybrid', 'delete')).toEqual({ outcome: 'deleted' });
  expect(calls.map(([method]) => method)).toEqual(['setData', 'getSecureData', 'deleteData']);
  expect(calls[0][1]).toMatchObject({ accessControl: 1, authValidityDuration: 0, maxAttempts: 5 });
  expect(calls[1][1].key).toBe(calls[0][1].key);
  expect(calls[2][1].key).toBe(calls[0][1].key);
});

test('symmetric round trip uses protected credentials and distinct namespace', async () => {
  const { native, calls } = fakeNative();
  await runCryptoLabOperation(native, 1, 'hybrid', 'save');
  expect(await runCryptoLabOperation(native, 1, 'symmetric', 'save')).toEqual({ outcome: 'saved' });
  expect(await runCryptoLabOperation(native, 1, 'symmetric', 'read')).toEqual({ outcome: 'matched' });
  expect(await runCryptoLabOperation(native, 1, 'symmetric', 'delete')).toEqual({ outcome: 'deleted' });
  expect(calls.slice(1).map(([method]) => method)).toEqual(['setCredentials', 'getSecureCredentials', 'deleteCredentials']);
  expect(calls[1][1]).toMatchObject({ accessControl: 1, authValidityDuration: 0, maxAttempts: 5 });
  expect(calls[1][1].server).not.toBe(calls[0][1].key);
  expect(calls[2][1].server).toBe(calls[1][1].server);
  expect(calls[3][1].server).toBe(calls[1][1].server);
});

test('wrong data or credentials never report a match', async () => {
  const { native } = fakeNative();
  native.getSecureData = async () => ({ value: 'wrong' });
  native.getSecureCredentials = async () => ({ username: dummy, password: 'wrong' });
  expect(await runCryptoLabOperation(native, 1, 'hybrid', 'read')).toEqual({ outcome: 'mismatch' });
  expect(await runCryptoLabOperation(native, 1, 'symmetric', 'read')).toEqual({ outcome: 'mismatch' });
});

test('rejection remains a rejection; no fallback API is called', async () => {
  const { native, calls } = fakeNative();
  native.getSecureData = async () => { throw Object.assign(new Error('cancelled'), { code: '16' }); };
  await expect(runCryptoLabOperation(native, 1, 'hybrid', 'read')).rejects.toThrow('cancelled');
  expect(calls).toEqual([]);
});

test('sanitizes diagnostic data and ignores unknown error text', () => {
  expect(normalizeCryptoLabError({
    code: '0',
    message: 'Failed to decrypt data: category=USER_AUTHENTICATION_REQUIRED keystoreCode=2',
  })).toEqual({ outcome: 'rejected', code: '0', category: 'USER_AUTHENTICATION_REQUIRED', keystoreCode: 2 });
  expect(normalizeCryptoLabError({ code: 'secret', message: 'private payload' })).toEqual({
    outcome: 'rejected', code: null, category: null, keystoreCode: null,
  });
});

test('timed AES is opt-in and uses a third independent namespace', async () => {
  const { native, calls } = fakeNative();
  await runCryptoLabOperation(native, 1, 'hybrid', 'save');
  await runCryptoLabOperation(native, 1, 'symmetric', 'save');
  expect(await runCryptoLabOperation(native, 1, 'timed', 'save')).toEqual({ outcome: 'saved' });
  expect(await runCryptoLabOperation(native, 1, 'timed', 'read')).toEqual({ outcome: 'matched' });
  expect(await runCryptoLabOperation(native, 1, 'timed', 'delete')).toEqual({ outcome: 'deleted' });
  expect(calls.map(([method]) => method)).toEqual([
    'setData', 'setCredentials', 'setData', 'getSecureData', 'deleteData',
  ]);
  expect(calls[0][1].authValidityDuration).toBe(0);
  expect(calls[1][1].authValidityDuration).toBe(0);
  expect(calls[2][1]).toMatchObject({ accessControl: 1, authValidityDuration: 5, maxAttempts: 5 });
  expect(calls[2][1].key).not.toBe(calls[0][1].key);
  expect(calls[2][1].key).not.toBe(calls[1][1].server);
  expect(calls[3][1].key).toBe(calls[2][1].key);
  expect(calls[4][1].key).toBe(calls[2][1].key);
  expect(getLabValiditySeconds('hybrid')).toBe(0);
  expect(getLabValiditySeconds('symmetric')).toBe(0);
  expect(getLabValiditySeconds('timed')).toBe(5);
  expect(() => getLabValiditySeconds('unknown')).toThrow('Unknown lab mode');
});

test('timed read mismatch or rejection does not trigger a fallback', async () => {
  const { native, calls } = fakeNative();
  native.getSecureData = async () => ({ value: 'wrong' });
  expect(await runCryptoLabOperation(native, 1, 'timed', 'read')).toEqual({ outcome: 'mismatch' });
  native.getSecureData = async () => { throw new Error('cancelled'); };
  await expect(runCryptoLabOperation(native, 1, 'timed', 'read')).rejects.toThrow('cancelled');
  expect(calls).toEqual([]);
});

test('normalizes write and timed error categories without exposing arbitrary text', () => {
  for (const prefix of [
    'Failed to encrypt credentials: ',
    'Keystore operation failed: ',
    'Keystore operation failed after authentication: ',
    'Biometric authentication required: ',
  ]) {
    expect(normalizeCryptoLabError({
      code: '0',
      message: prefix + 'category=USER_AUTHENTICATION_REQUIRED keystoreCode=2',
    })).toEqual({ outcome: 'rejected', code: '0', category: 'USER_AUTHENTICATION_REQUIRED', keystoreCode: 2 });
  }
  expect(normalizeCryptoLabError({
    code: '0',
    message: 'Failed to encrypt credentials: sensitive',
  })).toEqual({ outcome: 'rejected', code: '0', category: null, keystoreCode: null });
});
