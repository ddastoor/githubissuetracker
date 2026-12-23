package io.github.ddastoor.issuetracker;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private ActivityResultLauncher<IntentSenderRequest> googleAuthLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ShareIntentPlugin.class);
        registerPlugin(NativeGoogleAuthPlugin.class);

        googleAuthLauncher = registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> NativeGoogleAuthPlugin.handleAuthorizationActivityResult(this, result)
        );

        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        ShareIntentPlugin.ingestIntent(this, intent);
    }

    public void launchGoogleAuthIntentSender(IntentSenderRequest request) {
        runOnUiThread(() -> {
            if (googleAuthLauncher != null) {
                googleAuthLauncher.launch(request);
            }
        });
    }
}
