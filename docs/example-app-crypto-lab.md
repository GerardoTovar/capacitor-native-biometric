# Android example-app cryptographic comparison

This research-only example panel uses the existing Capgo 9.0.3 public APIs and the protected-read diagnostic tag from PR #2. It does not modify the native plugin, key policies, public API or production app. Prepared with AI assistance.

## Build the example

From the fork root on the configured Mac (Java 21 and Android SDK required):

```bash
git fetch origin
git switch research/example-app-crypto-lab
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
bun install --frozen-lockfile
bun run build
cd example-app
bun install --frozen-lockfile --force
bun test ./src/js/crypto-lab-operations.test.js
bun run build
grep -n CapgoBiometricCrypto node_modules/@capgo/capacitor-native-biometric/android/src/main/java/ee/forgr/biometric/CryptoFailureDiagnostics.java
bunx cap sync android
bunx cap open android
```

The grep confirms the local dependency includes the diagnostic source; a package version alone cannot distinguish the fork from upstream. If it fails, stop and inspect the local dependency installation before testing. In Android Studio, select the physical device and Run. The example's app ID is separate from Pickleball; do not modify Pickleball's installed dependency or data.

## Reproduce

Run the new "Android cryptographic research lab" panel on Android. Choose the intended modality manually before each operation. This label is not a sensor report: Android chooses the actual sensor. Do not use the legacy controls concurrently. A save that succeeds without a prompt in the hybrid case is expected; its RSA public-key operation does not require biometric authentication.

Start Logcat in a separate terminal, replacing DEVICE_SERIAL with the USB serial:

```bash
adb devices -l
adb -s DEVICE_SERIAL logcat -v time -s CapgoBiometricCrypto:W
```

| Case | Action | Record |
| --- | --- | --- |
| RSA + AES | Save dummy data | Success or rejection; prompt not expected |
| RSA + AES | Read and compare with face | Matched/mismatch/rejected and diagnostic |
| RSA + AES | Read and compare with fingerprint | Matched/mismatch/rejected and diagnostic |
| AES | Save dummy data with fingerprint | Success or rejection; prompt expected |
| AES | Read and compare with face | Matched/mismatch/rejected and diagnostic |
| AES | Read and compare with fingerprint | Matched/mismatch/rejected and diagnostic |
| AES | Save again using face, after the reads | Success or rejection; prompt expected |
| Both | Cancel a read | Rejected; no returned value |
| Both | Delete the dummy entries, then read | Rejected; no protected data/credentials |

The two modes use independent fixed dummy namespaces, accessControl BIOMETRY_CURRENT_SET and authValidityDuration 0. No real credentials, automatic retries, fallback to unprotected reads, or time-window policy changes. No enrollment changes are necessary for this test. The time-window experiment belongs to a separate PR.

Copy the sanitized history before closing the app (Select history, then system Copy). The history records intended modality, operation, result, duration, known numeric plugin code and allowlisted diagnostic categories. It omits payloads and raw exception text. Share only the filtered diagnostic lines, not full logs. A silent Logcat is not evidence of success; "matched" means that the expected dummy value was returned.

Interpretation: if face fails in both operation-bound cases, this is evidence against an RSA-specific fault; it does not prove the exact ROM component. If face succeeds with AES but fails with RSA, investigate the RSA provider/authorization path further. Repeat on stock Android before drawing general conclusions.

## Validation scope

Fourteen direct mock assertions of the operations and normalizer passed in the preparation environment. A Bun test file is included for reproducible checks. The actual Bun runner, Vite build, native builds, formatter and physical Android behavior remain unverified in this environment. No claim of a repair is made. The inherited main-targeted CI and release workflows are unchanged.
