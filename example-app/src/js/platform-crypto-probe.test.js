import { expect, test } from 'bun:test';
import { runPlatformCryptoProbe } from './platform-crypto-probe.js';

test('forwards only the requested control operation', async () => {
  const calls = [];
  const result = await runPlatformCryptoProbe({
    async run(options) {
      calls.push(options);
      return { outcome: 'encrypted', phase: 'do_final', promptSucceeded: true, cleanup: true, category: 'NONE' };
    },
  }, 'encrypt');

  expect(calls).toEqual([{ operation: 'encrypt' }]);
  expect(result).toMatchObject({ outcome: 'encrypted', phase: 'do_final', promptSucceeded: true, cleanup: true });
});

test('retains authorization failure after successful prompt without payloads', async () => {
  const result = await runPlatformCryptoProbe({
    async run() {
      return {
        outcome: 'rejected', phase: 'do_final', promptSucceeded: true,
        category: 'USER_AUTHENTICATION_REQUIRED', keystoreCode: 2,
        authenticationType: 2, cleanup: true, value: 'not allowed',
      };
    },
  }, 'encrypt');

  expect(result).toMatchObject({
    outcome: 'rejected', phase: 'do_final', promptSucceeded: true,
    category: 'USER_AUTHENTICATION_REQUIRED', keystoreCode: 2,
  });
  expect(result).not.toHaveProperty('value');
});

test('rejects unknown operation and does not attempt fallback', async () => {
  let calls = 0;
  const probe = { async run() { calls++; throw new Error('failed'); } };
  await expect(runPlatformCryptoProbe(probe, 'unknown')).rejects.toThrow('Unsupported platform probe operation');
  expect(calls).toBe(0);
  await expect(runPlatformCryptoProbe(probe, 'verify')).rejects.toThrow('failed');
  expect(calls).toBe(1);
});

test('unknown diagnostic strings and invalid codes are not exposed', async () => {
  const result = await runPlatformCryptoProbe({
    async run() {
      return { outcome: 'sensitive', phase: 'sensitive', category: 'sensitive', promptCode: 'sensitive', keystoreCode: -1 };
    },
  }, 'verify');
  expect(result).toEqual({
    outcome: 'rejected', phase: null, promptSucceeded: false, category: null,
    cleanup: null, authenticationType: null, promptCode: null, keystoreCode: null,
  });
});
