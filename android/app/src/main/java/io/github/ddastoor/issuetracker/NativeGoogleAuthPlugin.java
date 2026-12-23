package io.github.ddastoor.issuetracker;

import android.app.Activity;
import android.app.PendingIntent;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.IntentSenderRequest;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.Arrays;
import java.util.List;

@CapacitorPlugin(name = "NativeGoogleAuth")
public class NativeGoogleAuthPlugin extends Plugin {

    private static final String DRIVE_APPDATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    private static volatile NativeGoogleAuthPlugin activeInstance = null;
    private PluginCall pendingAuthCall = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        Activity activity = getActivity();
        if (!(activity instanceof MainActivity)) {
            call.reject("Android Activity unavailable for Google Sign-In.", "unknown");
            return;
        }

        List<Scope> scopes = Arrays.asList(
            new Scope("openid"),
            new Scope("email"),
            new Scope("profile"),
            new Scope(DRIVE_APPDATA_SCOPE)
        );

        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(scopes)
            .build();

        Identity.getAuthorizationClient(activity)
            .authorize(request)
            .addOnSuccessListener(result -> {
                if (result.hasResolution()) {
                    PendingIntent pendingIntent = result.getPendingIntent();
                    if (pendingIntent == null) {
                        call.reject("Google authorization required resolution without PendingIntent.", "unknown");
                        return;
                    }
                    pendingAuthCall = call;
                    IntentSenderRequest intentSenderRequest = new IntentSenderRequest.Builder(
                        pendingIntent.getIntentSender()
                    ).build();
                    ((MainActivity) activity).launchGoogleAuthIntentSender(intentSenderRequest);
                } else {
                    resolveAuthorizationResult(call, result);
                }
            })
            .addOnFailureListener(e -> rejectWithFriendlyError(call, e));
    }

    static void handleAuthorizationActivityResult(Activity activity, ActivityResult activityResult) {
        NativeGoogleAuthPlugin plugin = activeInstance;
        if (plugin == null) return;

        PluginCall call = plugin.pendingAuthCall;
        plugin.pendingAuthCall = null;
        if (call == null) return;

        if (activityResult.getResultCode() != Activity.RESULT_OK || activityResult.getData() == null) {
            call.reject("Google sign-in was cancelled before completing.", "popup_closed");
            return;
        }

        try {
            AuthorizationResult authResult = Identity.getAuthorizationClient(activity)
                .getAuthorizationResultFromIntent(activityResult.getData());
            plugin.resolveAuthorizationResult(call, authResult);
        } catch (ApiException e) {
            plugin.rejectWithFriendlyError(call, e);
        } catch (Exception e) {
            call.reject("Could not read Google authorization result: " + e.getMessage(), "unknown");
        }
    }

    private void resolveAuthorizationResult(PluginCall call, AuthorizationResult result) {
        String accessToken = result.getAccessToken();
        List<String> grantedScopes = result.getGrantedScopes();

        if (accessToken == null || accessToken.trim().isEmpty()) {
            call.reject("Google did not return an access token.", "unknown");
            return;
        }

        boolean hasDriveScope = false;
        JSArray scopesArray = new JSArray();
        if (grantedScopes != null) {
            for (String s : grantedScopes) {
                scopesArray.put(s);
                if (DRIVE_APPDATA_SCOPE.equals(s)) {
                    hasDriveScope = true;
                }
            }
        }

        if (!hasDriveScope) {
            call.reject(
                "Google Drive App Data permission was not granted. Please tap Continue with Google again and allow access to configuration data in Google Drive.",
                "missing_drive_scope"
            );
            return;
        }

        JSObject payload = new JSObject();
        payload.put("accessToken", accessToken);
        payload.put("grantedScopes", scopesArray);
        payload.put("expiresIn", 3500);
        call.resolve(payload);
    }

    private void rejectWithFriendlyError(PluginCall call, Exception e) {
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            if (code == 16 || code == 12501) {
                call.reject("Google sign-in was cancelled.", "popup_closed");
                return;
            }
            if (code == 10) {
                call.reject(
                    "Android Google OAuth is not linked yet (status 10 DEVELOPER_ERROR). Add an Android OAuth Client in Google Auth Platform with package io.github.ddastoor.issuetracker and the app SHA-1 certificate fingerprint.",
                    "missing_client_id"
                );
                return;
            }
            if (code == 7) {
                call.reject("Network error contacting Google Play Services. Check your internet connection.", "network");
                return;
            }
            call.reject("Google Sign-In failed (code " + code + "): " + e.getMessage(), "unknown");
            return;
        }
        call.reject("Google Sign-In failed: " + e.getMessage(), "unknown");
    }
}
