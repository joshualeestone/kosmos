package io.kosmos.app

import io.kosmos.app.signin.SignInNetwork
import org.junit.rules.ExternalResource

/**
 * kosmos#11726: for any test that starts MainActivity or draws NativeSignInScreen. Turns SignInNetwork.offForTests on for
 * the test and off after it, so the email step asks the real coordinator nothing. MainActivityTestsGoOfflineTest fails a
 * test file that does either without registering it.
 */
class SignInOfflineRule : ExternalResource() {
    override fun before() { SignInNetwork.offForTests = true }
    override fun after() { SignInNetwork.offForTests = false }
}
