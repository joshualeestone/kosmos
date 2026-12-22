package io.kosmos.app

import io.kosmos.app.signin.SignInNetwork
import org.junit.rules.ExternalResource

/**
 * kosmos#11726: for any test that starts MainActivity or draws NativeSignInScreen or BoardApp. Turns
 * SignInNetwork.offForTests on for the test and off after it, so the email step does not ask the real coordinator for
 * the review door, a request that can outlive the test and leave Compose's main dispatcher stuck for the tests after it.
 * Only that ask is skipped; every other request still goes out. MainActivityTestsGoOfflineTest fails a test file that
 * starts MainActivity or draws either screen without registering this rule.
 */
class SignInOfflineRule : ExternalResource() {
    override fun before() { SignInNetwork.offForTests = true }
    override fun after() { SignInNetwork.offForTests = false }
}
