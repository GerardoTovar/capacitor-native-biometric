# Android protected-read diagnostics

This research change targets the fork's 9.0.3 integration branch. It does not change keys, authentication requirements, encrypted formats, return codes or retry behavior. The existing error-message prefixes are preserved, but generic protected-read failures now append a sanitized category instead of the exception message.

## Diagnostic stages

Filter Android Logcat using the fixed tag `CapgoBiometricCrypto`:

```bash
adb devices -l
adb -s DEVICE_SERIAL logcat -v time -s CapgoBiometricCrypto:W
```

Replace DEVICE_SERIAL with the physical device's USB serial from adb. Stop the capture with Ctrl-C. Only share the diagnostic lines, not a full unredacted log.

Stages: ASYMMETRIC_CIPHER_INIT, SYMMETRIC_CIPHER_INIT, RSA_UNWRAP, AES_GCM_DECRYPT, ASYMMETRIC_READ and SYMMETRIC_READ. A failure inside the hybrid decrypt operation may emit both a specific stage and its enclosing read stage. The tag reports failures only; silence is not proof of success. Check the returned dummy value separately.

An illustrative expected diagnostic, not a physical test result:

```text
stage=RSA_UNWRAP category=USER_AUTHENTICATION_REQUIRED keystoreCode=2
stage=ASYMMETRIC_READ category=USER_AUTHENTICATION_REQUIRED keystoreCode=2
```

The JS rejection would retain error code 0 and the original "Failed to decrypt data:" prefix. Known exception types are classified through their bounded cause chain. On Android API 33+, the numeric value is the public [Android KeyStoreException code](https://developer.android.com/reference/android/security/KeyStoreException#getNumericErrorCode()), not an internal KeyMint error number; code 2 means user authentication is required. If the provider does not expose that cause, the result may be BAD_PADDING, ILLEGAL_BLOCK_SIZE, PROVIDER_ERROR or another category instead. Unknown errors are not inferred from arbitrary exception text. The diagnostic cannot determine whether the ROM, AndroidX, Keystore or another component caused the rejection by itself.

The log and generic protected-read error messages omit raw exception messages, stack traces, key aliases, tokens and payloads. No automatic fallback or security-policy changes are introduced. Existing key-invalidation, missing-data and cancellation handling is unchanged. This is not a comprehensive redaction audit of all existing plugin error paths.

## Verification

Use Java 21 and the upstream Bun workflow. From the root of the fork, after checking out this PR branch:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
java -version
bun install --frozen-lockfile
bun run build
bun run verify:android
bun run verify
bun run fmt
git status --short
```

Review any formatter changes; do not push unrelated generated changes. No release or npm publication is needed. The added Robolectric tests cover null messages, nested authorization errors, simulated public Keystore codes, invalidation, AEAD integrity failure, unknown errors, redaction and bounded traversal. The API 33 platform-code adapter still needs real-device verification.

For a targeted native test after dependency installation:

```bash
cd android
./gradlew testDebugUnitTest --tests 'ee.forgr.biometric.CryptoFailureDiagnosticsTest'
cd ..
```

## Physical reproduction

The existing example app exposes secure credentials (symmetric mode), but does not yet expose a dedicated protected-data hybrid read control. For the initial hybrid reproduction, reuse the existing Pickleball dummy-data laboratory, or wait to use the dedicated example-app controls introduced in a separate research PR.

To build a local package without publishing:

```bash
bun run build
bun pm pack --destination "$HOME/Downloads"
```

Use the printed tarball path as a temporary local dependency in the test application; do not replace the production dependency or commit its lockfile changes. Confirm the installed Android source contains the new diagnostic tag, synchronize the native Android project, then rebuild and install. The same package name and version as upstream are intentionally retained; verify the source rather than relying on the version string. Use dedicated fictitious data only.

1. Save a new dummy entry with per-operation biometric protection (duration 0).
2. Start the filtered Logcat capture.
3. Read with face; record the returned result and stage/category/code, if present.
4. Read the same dummy entry with fingerprint; verify equality.
5. Cancel a read and verify that no data is returned.
6. Keep the entry intact; do not weaken the key policy if it fails.
7. Restore the official dependency after the experiment.

The PR's native builds, Robolectric tests, formatting and physical checks remain pending until run in a configured environment. No claim of a repair is made.
