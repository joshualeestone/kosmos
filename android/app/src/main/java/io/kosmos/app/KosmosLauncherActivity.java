package io.kosmos.app;

import android.content.Context;
import android.net.Uri;
import android.util.Log;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * The app's entry point: androidbrowserhelper's LauncherActivity, plus a fresh HandoffNonce in
 * the fragment of the sign-in page's launch URL (#2854). The nonce is per launch, not per user,
 * so nothing personal is built into the app.
 *
 * A launch URL that already has a fragment is left alone; the page then holds no nonce and opens
 * addresses the ordinary way. A launch URL for any other host or scheme is replaced by the sign-in page,
 * because this activity is exported and must not open another address without the nonce.
 */
public class KosmosLauncherActivity extends LauncherActivity {

    static final String PREFS = "kosmos";
    static final String PREF_NONCE = "handoffNonce";
    private static final String TAG = "KosmosLauncherActivity";

    @Override
    protected Uri getLaunchingUrl() {
        Uri given = super.getLaunchingUrl();
        String hostName = getString(R.string.hostName);
        Uri url;
        if (given != null && "https".equalsIgnoreCase(given.getScheme())
                && hostName.equalsIgnoreCase(given.getHost())) {
            // Rebuilt from the configured host, not the caller's string, so Chrome's parser
            // cannot read a different host out of it than android.net.Uri did.
            url = new Uri.Builder().scheme("https").encodedAuthority(hostName)
                    .encodedPath(given.getEncodedPath()).encodedQuery(given.getEncodedQuery())
                    .encodedFragment(given.getEncodedFragment()).build();
        } else {
            if (given != null) Log.w(TAG, "launch URL for another host or scheme replaced by the sign-in page");
            url = Uri.parse(getString(R.string.launchUrl));
        }
        if (url.getFragment() != null) return url;
        String nonce = HandoffNonce.fresh();
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PREF_NONCE, nonce).commit();
        return url.buildUpon().encodedFragment(HandoffNonce.FRAGMENT_KEY + "=" + nonce).build();
    }
}
