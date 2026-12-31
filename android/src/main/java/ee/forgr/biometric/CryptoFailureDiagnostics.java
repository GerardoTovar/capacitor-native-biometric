package ee.forgr.biometric;

import android.os.Build;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.UserNotAuthenticatedException;
import android.util.Log;
import androidx.annotation.RequiresApi;
import java.security.InvalidKeyException;
import java.security.ProviderException;
import java.util.function.Function;
import javax.crypto.AEADBadTagException;
import javax.crypto.BadPaddingException;
import javax.crypto.IllegalBlockSizeException;

/** Diagnostics only: never changes the key policy or authorizes a failed operation. */
final class CryptoFailureDiagnostics {

    private static final String TAG = "CapgoBiometricCrypto";
    private static final int MAX_CAUSES = 16;

    enum Stage {
        ASYMMETRIC_CIPHER_INIT,
        SYMMETRIC_CIPHER_INIT,
        RSA_UNWRAP,
        AES_GCM_DECRYPT,
        ASYMMETRIC_READ,
        SYMMETRIC_READ,
        SYMMETRIC_WRITE_INIT,
        SYMMETRIC_WRITE,
        TIMED_PRECHECK,
        TIMED_AFTER_PROMPT,
    }

    enum WindowEvent {
        PRECHECK_STARTED,
        PROMPT_REQUIRED,
        PROMPT_SUCCEEDED,
    }

    // Ordered by specificity so a nested authorization failure wins over generic crypto wrappers.
    private enum Category {
        UNEXPECTED,
        PROVIDER_ERROR,
        KEYSTORE_ERROR,
        INVALID_KEY,
        ILLEGAL_BLOCK_SIZE,
        BAD_PADDING,
        INTEGRITY_CHECK_FAILED,
        USER_AUTHENTICATION_REQUIRED,
        KEY_PERMANENTLY_INVALIDATED,
    }

    private CryptoFailureDiagnostics() {}

    static void traceWindow(WindowEvent event) {
        Log.i(TAG, "window=" + event.name());
    }

    static String report(Stage stage, Throwable failure) {
        String details = describe(failure);
        // Only fixed stage/category names and the public numeric error code are emitted.
        // Never log the exception itself, its message, aliases, payloads or authentication tokens.
        Log.w(TAG, "stage=" + stage.name() + " " + details);
        return details;
    }

    static String describe(Throwable failure) {
        return describe(failure, CryptoFailureDiagnostics::publicKeystoreCode);
    }

    // Injectable reader permits testing nested public error codes without hidden Android APIs.
    static String describe(Throwable failure, Function<Throwable, Integer> readPublicCode) {
        Category category = Category.UNEXPECTED;
        Integer keystoreCode = null;
        Throwable current = failure;
        for (int depth = 0; current != null && depth < MAX_CAUSES; depth++) {
            Integer code = readPublicCode.apply(current);
            Category candidate = categoryFor(current, code);
            if (candidate.ordinal() > category.ordinal()) {
                category = candidate;
            }
            if (code != null && (keystoreCode == null || isAuthenticationRequired(code))) {
                keystoreCode = code;
            }
            Throwable cause = current.getCause();
            if (cause == current) {
                break;
            }
            current = cause;
        }
        return "category=" + category.name() + (keystoreCode == null ? "" : " keystoreCode=" + keystoreCode);
    }

    private static Category categoryFor(Throwable failure, Integer publicCode) {
        if (failure instanceof KeyPermanentlyInvalidatedException) {
            return Category.KEY_PERMANENTLY_INVALIDATED;
        }
        if (failure instanceof UserNotAuthenticatedException || isAuthenticationRequired(publicCode)) {
            return Category.USER_AUTHENTICATION_REQUIRED;
        }
        if (failure instanceof AEADBadTagException) {
            return Category.INTEGRITY_CHECK_FAILED;
        }
        if (failure instanceof BadPaddingException) {
            return Category.BAD_PADDING;
        }
        if (failure instanceof IllegalBlockSizeException) {
            return Category.ILLEGAL_BLOCK_SIZE;
        }
        if (failure instanceof InvalidKeyException) {
            return Category.INVALID_KEY;
        }
        if (publicCode != null || failure instanceof java.security.KeyStoreException) {
            return Category.KEYSTORE_ERROR;
        }
        if (failure instanceof ProviderException) {
            return Category.PROVIDER_ERROR;
        }
        return Category.UNEXPECTED;
    }

    private static boolean isAuthenticationRequired(Integer code) {
        // Android's public KeyStoreException.ERROR_USER_AUTHENTICATION_REQUIRED (API 33).
        // This is not the underlying KeyMint error number.
        return code != null && code == android.security.KeyStoreException.ERROR_USER_AUTHENTICATION_REQUIRED;
    }

    private static Integer publicKeystoreCode(Throwable failure) {
        if (Build.VERSION.SDK_INT >= 33) {
            return Api33.publicKeystoreCode(failure);
        }
        return null;
    }

    @RequiresApi(33)
    private static final class Api33 {

        private Api33() {}

        static Integer publicKeystoreCode(Throwable failure) {
            if (failure instanceof android.security.KeyStoreException) {
                return ((android.security.KeyStoreException) failure).getNumericErrorCode();
            }
            return null;
        }
    }
}
