package app.capgo.plugin.NativeBiometric;

import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.security.keystore.UserNotAuthenticatedException;
import android.util.Log;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.Executor;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/** Example-app control only. No Capgo or AndroidX biometric authentication calls. */
@CapacitorPlugin(name = "PlatformCryptoProbe")
public class PlatformCryptoProbePlugin extends Plugin {

    private static final String TAG = "PlatformCryptoProbe";
    private static final String ALIAS = "capgo.example.research.platform.control.v1";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final long TIMEOUT_MS = 60_000;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Session active;

    @PluginMethod
    public void run(PluginCall call) {
        String operation = call.getString("operation");
        if (!"verify".equals(operation) && !"encrypt".equals(operation)) {
            call.reject("Unsupported probe operation");
            return;
        }
        if (Build.VERSION.SDK_INT < 30) {
            call.reject("Platform probe requires Android 11 or newer");
            return;
        }
        mainHandler.post(() -> start(call, operation));
    }

    @RequiresApi(30)
    private void start(PluginCall call, String operation) {
        if (active != null || getActivity() == null || getActivity().isFinishing() || getActivity().isDestroyed()) {
            call.reject("Probe is busy or activity unavailable");
            return;
        }
        Session session = new Session(call, operation);
        active = session;
        session.start();
    }

    @Override
    protected void handleOnDestroy() {
        if (Build.VERSION.SDK_INT >= 30 && active != null) {
            active.finish("cancelled", "activity_destroyed", null, null);
        }
        super.handleOnDestroy();
    }

    @RequiresApi(30)
    private final class Session {

        final PluginCall call;
        final String operation;
        final CancellationSignal signal = new CancellationSignal();
        final Runnable timeout = () -> finish("cancelled", "timeout", null, null);
        KeyStore store;
        boolean completed;
        boolean promptSucceeded;
        int authenticationType = -1;

        Session(PluginCall call, String operation) {
            this.call = call;
            this.operation = operation;
        }

        void start() {
            Cipher cipher = null;
            if ("encrypt".equals(operation)) {
                try {
                    store = KeyStore.getInstance(KEYSTORE);
                    store.load(null);
                    // Remove only our reserved example-app alias, including a stale key after process death.
                    store.deleteEntry(ALIAS);
                    KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
                    generator.init(
                        new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT)
                            .setKeySize(256)
                            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                            .setUserAuthenticationRequired(true)
                            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                            .setInvalidatedByBiometricEnrollment(true)
                            .build()
                    );
                    SecretKey key = generator.generateKey();
                    cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.ENCRYPT_MODE, key);
                } catch (Exception error) {
                    finish("rejected", "key_setup", null, error);
                    return;
                }
            }

            try {
                Executor executor = getActivity().getMainExecutor();
                BiometricPrompt prompt = new BiometricPrompt.Builder(getActivity())
                    .setTitle("Android platform control: " + operation)
                    .setDescription("Use only the intended biometric; dummy data only")
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .setNegativeButton("Cancel", executor, (dialog, which) -> finish("cancelled", "negative_button", null, null))
                    .build();

                BiometricPrompt.AuthenticationCallback callback = new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        if (completed) return;
                        promptSucceeded = true;
                        authenticationType = result.getAuthenticationType();
                        Log.i(TAG, "operation=" + operation + " phase=prompt_succeeded");
                        if (authenticationType != BiometricPrompt.AUTHENTICATION_RESULT_TYPE_BIOMETRIC) {
                            finish("rejected", "unexpected_authentication_type", null, null);
                            return;
                        }
                        if ("verify".equals(operation)) {
                            finish("verified", "prompt", null, null);
                            return;
                        }
                        try {
                            BiometricPrompt.CryptoObject crypto = result.getCryptoObject();
                            if (crypto == null || crypto.getCipher() == null) {
                                finish("rejected", "missing_crypto_object", null, null);
                                return;
                            }
                            byte[] output = crypto.getCipher().doFinal(new byte[] { 1, 2, 3, 4 });
                            boolean producedCiphertext = output.length > 4;
                            Arrays.fill(output, (byte) 0);
                            finish(producedCiphertext ? "encrypted" : "rejected", "do_final", null, null);
                        } catch (Exception error) {
                            finish("rejected", "do_final", null, error);
                        }
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        finish("rejected", "prompt_error", errorCode, null);
                    }
                };

                mainHandler.postDelayed(timeout, TIMEOUT_MS);
                if (cipher == null) {
                    prompt.authenticate(signal, executor, callback);
                } else {
                    prompt.authenticate(new BiometricPrompt.CryptoObject(cipher), signal, executor, callback);
                }
            } catch (Exception error) {
                finish("rejected", "prompt_setup", null, error);
            }
        }

        void finish(String outcome, String phase, Integer promptCode, Throwable failure) {
            if (completed) return;
            completed = true;
            mainHandler.removeCallbacks(timeout);
            // Cancel only outstanding requests. Terminal callbacks have already ended the prompt.
            if ("timeout".equals(phase) || "activity_destroyed".equals(phase) || "negative_button".equals(phase) || "prompt_setup".equals(phase)) {
                signal.cancel();
            }

            boolean cleanup = true;
            if (store != null) {
                try {
                    store.deleteEntry(ALIAS);
                } catch (Exception ignored) {
                    cleanup = false;
                }
            }

            String category = failure == null ? "NONE" : "OTHER_CRYPTO_ERROR";
            Integer keystoreCode = null;
            Throwable cause = failure;
            for (int depth = 0; cause != null && depth < 16; depth++, cause = cause.getCause()) {
                Integer code = Build.VERSION.SDK_INT >= 33 ? Api33.publicCode(cause) : null;
                if (code != null && (keystoreCode == null || code == 2)) {
                    keystoreCode = code;
                }
                if (cause instanceof UserNotAuthenticatedException || (code != null && code == 2)) {
                    category = "USER_AUTHENTICATION_REQUIRED";
                }
            }

            JSObject response = new JSObject();
            response.put("outcome", outcome);
            response.put("phase", phase);
            response.put("promptSucceeded", promptSucceeded);
            response.put("category", category);
            response.put("cleanup", cleanup);
            if (authenticationType >= 0) response.put("authenticationType", authenticationType);
            if (promptCode != null) response.put("promptCode", promptCode);
            if (keystoreCode != null) response.put("keystoreCode", keystoreCode);
            Log.i(
                TAG,
                "operation=" + operation + " outcome=" + outcome + " phase=" + phase +
                " promptSucceeded=" + promptSucceeded + " category=" + category +
                " keystoreCode=" + keystoreCode + " promptCode=" + promptCode + " cleanup=" + cleanup
            );
            active = null;
            call.resolve(response);
        }
    }

    @RequiresApi(33)
    private static final class Api33 {

        static Integer publicCode(Throwable failure) {
            if (failure instanceof android.security.KeyStoreException) {
                return ((android.security.KeyStoreException) failure).getNumericErrorCode();
            }
            return null;
        }
    }
}
