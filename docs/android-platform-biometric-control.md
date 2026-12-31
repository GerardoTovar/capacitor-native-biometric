# Android framework biometric control

Status: research only. The timed experiment did not repair facial authorization on the reported device.

## Confirmed timed results (2026-12-31)

The tester cleared the timed dummy entry and reported the actual modality used, including a correction to the last manual selector label. All operations below used the five-second policy in the example app.

| Operation | Actual modality reported | Result | Duration |
| --- | --- | --- | --- |
| Delete | Not applicable | Deleted | 32 ms |
| Save | Face | Rejected; plugin code 10; USER_AUTHENTICATION_REQUIRED | 1477 ms |
| Read | Face | Rejected; code 21, no protected entry | 15 ms |
| Save | Fingerprint | Saved | 2136 ms |
| Read | Cancelled | Rejected; code 16 | 1467 ms |
| Read | Fingerprint | Matched | 2114 ms |
| Read | Face (selector incorrectly left on fingerprint) | Rejected; code 10; USER_AUTHENTICATION_REQUIRED | 1848 ms |

The last read began approximately six seconds after the preceding fingerprint read completed, so the requested five-second window had elapsed. The timed code 10 with this category comes from the existing post-prompt UserNotAuthenticatedException path; the public numeric Keystore code was not exposed in these exceptions. Earlier per-operation AES face writes also rejected with public Keystore code 2. The missing-entry rejection after failed save is expected and did not test a biometric prompt.

Combined with the earlier labeled per-operation RSA and AES results, this evidence argues against changing algorithm or duration as a repair. It does not identify a particular ROM, HAL, framework or integration component as the definitive cause.

## Independent platform control

Use the example-only PlatformCryptoProbe bridge. It directly calls android.hardware.biometrics.BiometricPrompt and Android Keystore; it does not invoke Capgo's authentication/storage code or androidx.biometric. Capacitor provides only the JavaScript bridge.

Two independent controls:

- Platform verify strong: require BIOMETRIC_STRONG without CryptoObject; report whether the system delivered a biometric-success callback.
- Platform AES encrypt: create a fresh AES-256-GCM Keystore key requiring strong biometric authorization per operation (timeout 0); pass an initialized cipher through the framework CryptoObject and attempt doFinal on four fixed dummy bytes only after the successful callback. Report encrypted only if ciphertext is produced.

Both are Android 11+ controls with no credential fallback, no timed authorization, no real credentials, no persistent payload and no alternate key policy. A dedicated example-app alias is deleted before key creation and cleanup is attempted after every terminal outcome; failure is reported. The reserved alias is removed again at the next encryption probe if a process dies before cleanup. Cancellation and a 60-second timeout terminate the probe. The framework chooses the sensor: the selector records tester intent, not a native sensor identifier.

The result includes phase, promptSucceeded, public numeric Keystore code if available, native prompt error code if available, authentication type, sanitized category and cleanup status. A successful prompt is not a successful encryption. The probe never emits the key, token, challenge, ciphertext, raw exception text or stack trace.

References:

- [Framework BiometricPrompt.Builder](https://developer.android.com/reference/android/hardware/biometrics/BiometricPrompt.Builder#setAllowedAuthenticators(int))
- [Framework BiometricPrompt](https://developer.android.com/reference/android/hardware/biometrics/BiometricPrompt)
- [Keystore key authorization parameters](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder#setUserAuthenticationParameters(int,int))
- [Capacitor custom Android code](https://capacitorjs.com/docs/android/custom-code)

## Build and run

From the fork root on the configured Mac:

```bash
git fetch origin
git switch research/android-platform-control
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
bun install --frozen-lockfile
bun run build
cd example-app
bun install --frozen-lockfile --force
bun test ./src/js/crypto-lab-operations.test.js ./src/js/platform-crypto-probe.test.js
bun run build
bunx cap sync android
bunx cap open android
```

Run the example app on the physical Android device from Android Studio. The native code is in the example app, not the published library; the root plugin Gradle verification alone does not compile this new native control.

Open another terminal (replace DEVICE_SERIAL with the USB serial):

```bash
adb -s DEVICE_SERIAL logcat -T 1 -v time -s PlatformCryptoProbe:I
```

Clear history, then use the new Android platform control section. Before each button choose the intended modality and use only that biometric. Cancel if the wrong modality is used and repeat. No storage setup is needed; no waiting between per-operation tests is required.

| Test | Button | Modality |
| --- | --- | --- |
| 1 | Platform verify strong | Face |
| 2 | Platform verify strong | Fingerprint |
| 3 | Platform AES encrypt | Face |
| 4 | Platform AES encrypt | Fingerprint |

Copy the sanitized history and filtered Logcat. Also record any cleanup=false result or key_setup failure. A key_setup failure is inconclusive about the sensor because authentication was not reached. On stock Android, repeat the same four cases with an eligible strong face sensor.

## Interpretation

- Both framework strong verification tests succeed, face encryption fails at do_final with authorization required, fingerprint encrypts: reproduces the failure without Capgo or AndroidX biometric integration; investigate the Android platform/ROM authorization path. This does not prove which platform component is defective.
- Framework face encryption succeeds while Capgo face encryption fails: inspect differences in key setup, AndroidX integration, lifecycle and prompt handling before proposing a narrowly scoped fix.
- A prompt error, missing crypto object or key setup failure: inspect phase and code; do not treat as proof of an authorization defect.

## Validation

Eleven direct JavaScript mock assertions passed during preparation and the UI script parsed. Four Bun test cases are included. The actual Bun runner, Vite build, native example-app build, full upstream verification, formatting and physical controls remain unverified in this environment. The change is an example-only research draft; no production library code, security policy, release workflow or public API changes. No repair is claimed. Prepared with AI assistance.
