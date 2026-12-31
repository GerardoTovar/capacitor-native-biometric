# Android biometric-bound decryption investigation

Status: experimental fork; documentation and test plan only.
Baseline: upstream tag `9.0.3`, commit `63184d5273c6e9049ae2ae2dabe826e62c020899`.
Evidence reviewed: 2026-12-31. Prepared with AI assistance.

## Observed behavior

On a Lenovo Z6 Pro running Android 16 with the DerpFest custom ROM, the tester reported that ordinary and strong biometric verification succeeded with both face and fingerprint. Protected data retrieval using Capgo failed with face and succeeded with fingerprint. A separate comparison using Aparajita Biometric Auth followed by Aparajita Secure Storage succeeded with both modalities; this does not establish equivalence to operation-bound cryptographic authorization.

A review of the captured, filtered Android log grouped records by `handleAuthenticate` and retained sessions marked `IsCrypto: true`. The successful sensor callback identified the modality. Nine face sessions contained `KEY_USER_NOT_AUTHENTICATED`; four fingerprint sessions contained no such rejection in the captured log. The tester independently reported successful fingerprint retrieval. The filtered log is not a complete record of every plugin result.

Sanitized diagnostic messages:

```text
No operation auth token received.
KEY_USER_NOT_AUTHENTICATED
Failed to decrypt data: null
```

These observations suggest a failure in operation-bound authorization on this device. They do not establish which component is responsible, whether the problem occurs on stock Android, or whether a plugin change can resolve it. Never publish raw authentication tokens, challenges, sensor identifiers, device identifiers, key aliases, payloads or unredacted logs.

### Lockout observation

The tester also reported that directly selecting the device pattern in the mixed biometric/device-credential prompt succeeds in both providers. After repeated failed biometric attempts, both providers may report cancellation even though the subsequent system pattern is accepted. AndroidX [AuthenticationCallback](https://developer.android.com/reference/androidx/biometric/BiometricPrompt.AuthenticationCallback#onAuthenticationError(int,java.lang.CharSequence)) specifies that authentication ends after a terminal error; no further events are sent for that session. The exact cause of the transition on this ROM is unconfirmed. Preserve cancellation as a failure, not a success, and allow an explicit new request.

## Source review

- [AuthActivity.java:164–250](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/android/src/main/java/ee/forgr/biometric/AuthActivity.java#L164-L250): verification, operation-bound prompts, validity-window prompts and terminal callbacks.
- [AuthActivity.java:674–707](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/android/src/main/java/ee/forgr/biometric/AuthActivity.java#L674-L707): the asymmetric read completes using the cipher returned by the biometric prompt; the generic catch concatenates `e.getMessage()`, which can be null.
- [AsymmetricSecureDataHelper.java:113–141](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/android/src/main/java/ee/forgr/biometric/AsymmetricSecureDataHelper.java#L113-L141): RSA private-key unwrapping with a CryptoObject, followed by AES-GCM payload decryption.
- [AuthActivity.java:797–845](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/android/src/main/java/ee/forgr/biometric/AuthActivity.java#L797-L845): time-limited Keystore authorization, with a prompt only if the key is not already authorized.
- [definitions.ts:185–230](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/src/definitions.ts#L185-L230): documents the security trade-off of `authValidityDuration`.
- [definitions.ts:291–330](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/src/definitions.ts#L291-L330): corresponding protected data options.
- [AGENTS.md](https://github.com/Cap-go/capacitor-native-biometric/blob/63184d5273c6e9049ae2ae2dabe826e62c020899/AGENTS.md): contribution requirements, Bun, Java 21, generated documentation and automated changelog.
- [Android biometric authentication](https://developer.android.com/identity/sign-in/biometric-auth): platform guidance for auth-per-use and time-based keys.

## Test matrix

Use the existing example app and its local plugin dependency. Use fictitious values, independent keys/namespaces for every case, and no actual credentials. A completed prompt alone is not evidence of successful decryption. Test each modality separately and record the actual read/write result and whether the system prompt was displayed.

| Case | API / mode | Face | Fingerprint |
| --- | --- | --- | --- |
| Baseline verification | verifyIdentity, strong | Reported pass | Reported pass |
| Per-operation hybrid | setData / getSecureData, BIOMETRY_CURRENT_SET, duration 0 | Observed key rejection | Reported pass |
| Per-operation symmetric | setCredentials / getSecureCredentials, BIOMETRY_CURRENT_SET, duration 0 | Pending | Pending |
| Time-limited authorization | setData / getSecureData, BIOMETRY_CURRENT_SET, duration 5 | Pending | Pending |
| Independent comparison | Aparajita Auth then Secure Storage | Reported pass | Reported pass |

For symmetric storage, verify the protected write and protected read separately. Compare the decrypted dummy value to the expected value. For time-limited authorization, test both fresh authentication and repeated reads inside and after the window; allow for the time elapsed since any recent eligible authentication. A time-based key is intentionally a different policy, not a fix for per-operation authorization. Never automatically substitute this mode when per-operation authentication fails.

Test cancellation, enrollment invalidation and negative reads as well as successful round trips. Delete only the dedicated test entries. Repeat on a stock Android device with an eligible strong face authenticator; preserve fingerprint and iOS behavior. Record device model, OS version, ROM and plugin commit, without personal identifiers.

## Proposed follow-up PRs

1. Documentation and reproducible test matrix (this PR).
2. Sanitized cryptographic error diagnostics, retaining current error/API compatibility and fail-closed behavior. Unit test nested causes, null messages and unknown exceptions.
3. Example-app comparison of the existing hybrid and symmetric per-operation APIs using separate dummy values.
4. Explicit opt-in experiment for time-limited authorization. No security downgrade or automatic retry with a weaker policy.
5. A narrowly scoped fix only if the evidence identifies a defect in the plugin; otherwise report the platform issue separately.

## Validation and contribution rules

Follow upstream AGENTS.md; use Bun and Java 21, preserve iOS SwiftPM and CocoaPods support, do not manually edit generated dist, generated README API sections or CHANGELOG.md. Keep the public API backward compatible. PRs must include What, Why, How, Testing and Not Tested, disclose AI assistance, and stay in the fork until reviewed.

The fork uses `research/9.0.3` as its experimental integration branch so research changes do not trigger the upstream main/development version-bump workflow. The existing test workflow targets main PRs, so research PRs require explicit local verification or a dedicated non-publishing CI setup. Do not publish packages, push release tags or merge research changes into main as part of this investigation.

Local verification on a properly configured Mac:

```bash
bun install --frozen-lockfile
bun run verify
bun run fmt
git status --short
bun run example:build
```

Review any formatting changes before committing. For physical Android testing, sync the example app only after building the local plugin.

Verified during preparation: source paths and relevant code at the exact baseline commit, the fork's main SHA, and counts in the local filtered log. Not tested: native builds, formatter, unit tests, stock Android reproduction, new example-app experiments or a possible fix. This is a draft documentation PR, not a validated runtime change.
