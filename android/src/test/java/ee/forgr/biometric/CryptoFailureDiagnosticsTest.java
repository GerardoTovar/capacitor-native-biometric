package ee.forgr.biometric;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.UserNotAuthenticatedException;
import java.security.GeneralSecurityException;
import java.security.ProviderException;
import javax.crypto.AEADBadTagException;
import javax.crypto.BadPaddingException;
import javax.crypto.IllegalBlockSizeException;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowLog;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28)
public class CryptoFailureDiagnosticsTest {

    @Test
    public void missingMessageDoesNotHideExceptionCategory() {
        assertEquals("category=BAD_PADDING", CryptoFailureDiagnostics.describe(new BadPaddingException()));
        assertEquals("category=UNEXPECTED", CryptoFailureDiagnostics.describe(new Exception()));
    }

    @Test
    public void nestedAuthorizationFailureWinsOverCipherWrapper() {
        IllegalBlockSizeException wrapper = new IllegalBlockSizeException();
        wrapper.initCause(new GeneralSecurityException(new UserNotAuthenticatedException()));

        assertEquals("category=USER_AUTHENTICATION_REQUIRED", CryptoFailureDiagnostics.describe(wrapper));
    }

    @Test
    public void publicKeystoreAuthorizationCodeWinsOverCipherWrapper() {
        Exception platformFailure = new Exception("private details");
        BadPaddingException wrapper = new BadPaddingException();
        wrapper.initCause(platformFailure);

        assertEquals(
            "category=USER_AUTHENTICATION_REQUIRED keystoreCode=2",
            CryptoFailureDiagnostics.describe(wrapper, cause -> cause == platformFailure ? 2 : null)
        );
    }

    @Test
    public void otherPublicKeystoreCodeDoesNotClaimAuthenticationFailure() {
        Exception platformFailure = new Exception();
        assertEquals("category=KEYSTORE_ERROR keystoreCode=4", CryptoFailureDiagnostics.describe(platformFailure, cause -> 4));
    }

    @Test
    public void enrollmentInvalidationWinsOverProviderWrapper() {
        assertEquals(
            "category=KEY_PERMANENTLY_INVALIDATED",
            CryptoFailureDiagnostics.describe(new ProviderException(new KeyPermanentlyInvalidatedException()))
        );
    }

    @Test
    public void integrityFailureIsNotMisclassifiedAsGenericPadding() {
        assertEquals("category=INTEGRITY_CHECK_FAILED", CryptoFailureDiagnostics.describe(new AEADBadTagException()));
    }

    @Test
    public void unknownFailureIsNotInferredFromMessageText() {
        assertEquals("category=UNEXPECTED", CryptoFailureDiagnostics.describe(new Exception("KEY_USER_NOT_AUTHENTICATED")));
    }

    @Test
    public void reportOmitsSensitiveMessagesAndThrowable() {
        String secret = "dummy-sensitive-alias-and-value";
        ShadowLog.clear();
        String details = CryptoFailureDiagnostics.report(
            CryptoFailureDiagnostics.Stage.RSA_UNWRAP,
            new GeneralSecurityException(secret, new BadPaddingException(secret))
        );

        assertEquals("category=BAD_PADDING", details);
        assertFalse(details.contains(secret));
        assertTrue(
            ShadowLog.getLogsForTag("CapgoBiometricCrypto")
                .stream()
                .anyMatch(item -> item.msg.equals("stage=RSA_UNWRAP category=BAD_PADDING") && item.throwable == null)
        );
        assertFalse(ShadowLog.getLogsForTag("CapgoBiometricCrypto").stream().anyMatch(item -> item.msg.contains(secret)));
    }

    @Test
    public void cyclicCausesTerminate() {
        Exception first = new Exception();
        Exception second = new Exception();
        first.initCause(second);
        second.initCause(first);

        assertEquals("category=UNEXPECTED", CryptoFailureDiagnostics.describe(first));
    }

    @Test
    public void nullFailureHasSafeFallback() {
        assertEquals("category=UNEXPECTED", CryptoFailureDiagnostics.describe(null));
    }

    @Test
    public void windowTraceContainsOnlyFixedEventNames() {
        ShadowLog.clear();
        for (CryptoFailureDiagnostics.WindowEvent event : CryptoFailureDiagnostics.WindowEvent.values()) {
            CryptoFailureDiagnostics.traceWindow(event);
        }

        assertEquals(3, ShadowLog.getLogsForTag("CapgoBiometricCrypto").size());
        for (CryptoFailureDiagnostics.WindowEvent event : CryptoFailureDiagnostics.WindowEvent.values()) {
            assertTrue(
                ShadowLog.getLogsForTag("CapgoBiometricCrypto")
                    .stream()
                    .anyMatch(item -> item.msg.equals("window=" + event.name()) && item.throwable == null)
            );
        }
    }

    @Test
    public void writeAndPostPromptFailuresKeepAuthenticationCategory() {
        ShadowLog.clear();
        for (CryptoFailureDiagnostics.Stage stage : new CryptoFailureDiagnostics.Stage[] {
            CryptoFailureDiagnostics.Stage.SYMMETRIC_WRITE,
            CryptoFailureDiagnostics.Stage.TIMED_AFTER_PROMPT,
        }) {
            String details = CryptoFailureDiagnostics.report(
                stage,
                new GeneralSecurityException("sensitive", new UserNotAuthenticatedException())
            );
            assertEquals("category=USER_AUTHENTICATION_REQUIRED", details);
            assertTrue(
                ShadowLog.getLogsForTag("CapgoBiometricCrypto")
                    .stream()
                    .anyMatch(item -> item.msg.equals("stage=" + stage.name() + " " + details) && item.throwable == null)
            );
        }
    }
}
