# Android biometric authorization-window experiment

Status: research only. Do not use the timed mode as an automatic fallback or a production policy change.

## Confirmed physical evidence (2026-12-31)

The tester's second, explicitly modality-labeled Android example-app run on the Lenovo Z6 Pro / DerpFest produced the following results using Capgo 9.0.3 and per-operation authorization (duration 0).

| Mode | Intended modality | Operation | Result | Duration |
| --- | --- | --- | --- | --- |
| RSA + AES | Face | Read | Rejected; USER_AUTHENTICATION_REQUIRED, public Keystore code 2 | 1614 ms |
| RSA + AES | Fingerprint | Read | Matched | 2165 ms |
| AES | Face | Read | Rejected; USER_AUTHENTICATION_REQUIRED, public Keystore code 2 | 3583 ms |
| AES | Fingerprint | Read | Matched | 2063 ms |

The hybrid save was successful in 44 ms. It is a public-key write and does not prove biometric authorization. The earlier symmetric save failure had an unspecified modality and generic code 0; its cause was not established. The selected modality is a tester-supplied label, not a native sensor ID.

The repeatable failures in both algorithms support a shared operation-bound authorization problem, not an exclusively RSA-specific failure. They do not identify the responsible ROM, framework, HAL or plugin component. Stock Android reproduction remains pending.

## Why test a five-second window?

The existing plugin already supports the Android-only authValidityDuration option. With a positive duration, AuthActivity first attempts the protected Keystore operation, then uses the existing non-CryptoObject prompt path if the direct precheck reports that authentication is required. Keystore must still authorize the AES key. This is not the same as authenticating in application code and then reading an unbound key.

The new example mode uses setData/getSecureData with an independent dummy key, BIOMETRY_CURRENT_SET and authValidityDuration: 5. Existing hybrid and symmetric modes still request duration 0. There is no migration or automatic fallback. A timed key may remain usable without a fresh prompt during the authorization window; do not claim equivalent per-operation or enrollment-invalidation guarantees. A successful read does not by itself renew the window.

Relevant upstream sources at baseline 9.0.3:

- [definitions.ts](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/src/definitions.ts#L185-L230): validity and trade-off.
- [NativeBiometric.java](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/android/src/main/java/ee/forgr/biometric/NativeBiometric.java): existing setData branching between asymmetric and timed symmetric storage.
- [AuthActivity.java](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/android/src/main/java/ee/forgr/biometric/AuthActivity.java): existing key creation, precheck and post-prompt processing.
- [Android biometric authentication](https://developer.android.com/identity/sign-in/biometric-auth): auth-per-use and time-based keys.

## Additional diagnostics

The native changes in this PR are diagnostics only. Existing error codes, control flow and key creation policy are preserved. Some existing generic exception messages are replaced with fixed categories and public numeric codes, retaining their prefixes. The same tag now logs sanitized write and timed failures, plus fixed informational window events:

- SYMMETRIC_WRITE_INIT: operation-bound write cipher initialization failed.
- SYMMETRIC_WRITE: protected write failed.
- TIMED_PRECHECK: initial timed operation failed with an unexpected security/I/O error.
- TIMED_AFTER_PROMPT: timed operation failed after successful prompt.
- window=PRECHECK_STARTED: existing timed precheck started.
- window=PROMPT_REQUIRED: precheck reached its existing UserNotAuthenticatedException branch.
- window=PROMPT_SUCCEEDED: Android delivered a successful prompt callback; the subsequent cryptographic operation may still fail.

An expected precheck miss is not logged as a failed biometric authentication. No sensitive values, tokens, aliases, raw exception messages or stack traces are included in the new logs. These events are diagnostic markers, not an exhaustive trace of native control flow. In particular, errors caught by existing read/write handlers may end the precheck with a failure rather than request a prompt; this PR does not change that behavior.

## Build and test

Run from the fork root on the configured Mac. Keep Java 21.

```bash
git fetch origin
git switch research/biometric-validity-window
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
bun install --frozen-lockfile
bun run build
bun run verify:android
cd example-app
bun install --frozen-lockfile --force
bun test ./src/js/crypto-lab-operations.test.js
bun run build
grep -n TIMED_AFTER_PROMPT node_modules/@capgo/capacitor-native-biometric/android/src/main/java/ee/forgr/biometric/AuthActivity.java
bunx cap sync android
bunx cap open android
```

If grep fails, do not continue until the installed local dependency is corrected. Run the example app on physical Android from Android Studio. Use only the new panel, not production data. In a separate terminal:

```bash
adb devices -l
adb -s DEVICE_SERIAL logcat -T 1 -v time -s CapgoBiometricCrypto:I
```

Use the USB serial for DEVICE_SERIAL. The I threshold includes the new informational events and warnings. Keep Logcat open and clear the panel history before the experiment.

## Physical sequence

1. Wait at least 10 seconds after any prior authentication. In the timed section, select Fingerprint and save dummy data using fingerprint. Confirm saved before proceeding. Note if a prompt was actually displayed.
2. Wait at least 10 seconds without authenticating anywhere (including device unlock). Select Face and read the timed entry, using face only. Record whether the prompt appeared and whether the result matched. Do not rescue this test with fingerprint.
3. If face read matched after a new prompt, immediately select No new authentication and read again. The five seconds are measured from the eligible authentication, not from the previous read; a prompt may appear if the window has already expired. If one appears in this reuse-only test, cancel it.
4. Wait at least 10 seconds without authentication. Select Fingerprint and read the same timed entry. If prompted, use fingerprint only.
5. Immediately test reuse after fingerprint if possible, then wait at least 10 seconds and verify a fresh prompt on the next read. If there is no fresh prompt, record that unexpected observation; do not infer that the selected sensor was used.
6. After another 10-second pause, select Face and save in the timed section. Record whether it prompted and succeeded. Separately, the original AES/per-operation save can now be repeated with face to classify the earlier write error.
7. Copy Sanitized history and the filtered Logcat. History schema 2 records the requested validity duration per entry, the intended modality and sanitized results. A matched result compares the retrieved dummy value; it does not prove a fresh authentication. The Logcat markers and tester observation are needed to distinguish cached authorization from a fresh prompt.

Do not switch modalities within a single prompt. A successful timed read following a recent fingerprint authentication is not evidence that face authorized the key. A successful face prompt followed by a rejected operation is also not a successful biometric-bound read.

## Interpretation

- Fresh face prompt + matched: evidence that timed Keystore authorization works on this device; not a repair to the per-operation path.
- Fresh face prompt + rejected: evidence that changing the authorization window did not resolve the issue on this device.
- No prompt + matched: previously authorized key; modality attribution is inconclusive.
- Any unexpected precheck failure: inspect diagnostics before drawing conclusions or changing retry behavior.

Validation performed during preparation: 25 direct JavaScript mock assertions. Added three Bun test cases and two Robolectric cases; the actual Bun test runner, Vite build, Android verification, formatter and physical experiment have not been executed in this environment. Prepared with AI assistance. No upstream submission or release.
