package io.github.ddastoor.issuetracker;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Parcelable;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {

    private static final String TAG = "ShareIntentPlugin";
    private static final String CACHE_SUBDIR = "shared_incoming";
    private static final long MAX_FILE_BYTES = 10L * 1024L * 1024L; // 10 MiB safety cap

    private static final Object LOCK = new Object();
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static volatile ShareIntentPlugin activeInstance = null;
    private static JSObject pendingShare = null;
    private static Future<?> pendingIngestionTask = null;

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

    /**
     * Ingests an incoming Android ACTION_SEND or ACTION_SEND_MULTIPLE Intent.
     * Safe to invoke on cold start or warm onNewIntent.
     */
    public static void ingestIntent(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }

        final Context appContext = context.getApplicationContext();
        final String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        final String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        final String intentMimeType = intent.getType();
        final List<Uri> uris = extractUris(intent, action);

        if (uris.isEmpty() && isBlank(subject) && isBlank(text)) {
            return;
        }

        // Prevent re-ingesting the same intent on Activity recreation
        intent.setAction(Intent.ACTION_MAIN);

        synchronized (LOCK) {
            pendingIngestionTask = EXECUTOR.submit(() -> {
                JSObject payload = buildPayload(appContext, subject, text, intentMimeType, uris);
                if (payload == null) return;

                ShareIntentPlugin listenerTarget;
                synchronized (LOCK) {
                    pendingShare = payload;
                    listenerTarget = activeInstance;
                }

                if (listenerTarget != null) {
                    listenerTarget.notifyListeners("shareReceived", payload, true);
                }
            });
        }
    }

    @PluginMethod
    public void getPendingShare(PluginCall call) {
        Future<?> inFlight;
        synchronized (LOCK) {
            inFlight = pendingIngestionTask;
        }
        if (inFlight != null) {
            try {
                inFlight.get();
            } catch (Exception e) {
                Logger.warn(TAG, "Error awaiting share ingestion: " + e.getMessage());
            }
        }

        JSObject result = new JSObject();
        synchronized (LOCK) {
            if (pendingShare != null) {
                result.put("share", pendingShare);
            } else {
                result.put("share", JSObject.NULL);
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void clearPendingShare(PluginCall call) {
        String idToClear = call.getString("id");
        JSObject removed = null;
        synchronized (LOCK) {
            if (pendingShare != null) {
                String currentId = pendingShare.getString("id");
                if (idToClear == null || idToClear.equals(currentId)) {
                    removed = pendingShare;
                    pendingShare = null;
                }
            }
        }

        if (removed != null) {
            final Context appContext = getContext().getApplicationContext();
            final String shareId = removed.getString("id");
            EXECUTOR.submit(() -> cleanupShareDir(appContext, shareId));
        }

        call.resolve();
    }

    private static List<Uri> extractUris(Intent intent, String action) {
        Set<Uri> collected = new LinkedHashSet<>();

        if (Intent.ACTION_SEND.equals(action)) {
            Uri streamUri = getParcelableExtraCompat(intent, Intent.EXTRA_STREAM, Uri.class);
            if (streamUri != null) {
                collected.add(streamUri);
            }
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> streamUris = getParcelableArrayListExtraCompat(intent, Intent.EXTRA_STREAM, Uri.class);
            if (streamUris != null) {
                for (Uri uri : streamUris) {
                    if (uri != null) collected.add(uri);
                }
            }
        }

        // Fallback to ClipData (used by several Android screenshot & gallery apps)
        ClipData clipData = intent.getClipData();
        if (clipData != null) {
            for (int i = 0; i < clipData.getItemCount(); i++) {
                ClipData.Item item = clipData.getItemAt(i);
                if (item != null && item.getUri() != null) {
                    collected.add(item.getUri());
                }
            }
        }

        return new ArrayList<>(collected);
    }

    @SuppressWarnings("deprecation")
    private static <T extends Parcelable> T getParcelableExtraCompat(Intent intent, String key, Class<T> clazz) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(key, clazz);
        }
        return intent.getParcelableExtra(key);
    }

    @SuppressWarnings("deprecation")
    private static <T extends Parcelable> ArrayList<T> getParcelableArrayListExtraCompat(Intent intent, String key, Class<T> clazz) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableArrayListExtra(key, clazz);
        }
        return intent.getParcelableArrayListExtra(key);
    }

    private static JSObject buildPayload(
        Context context,
        String subject,
        String text,
        String fallbackMimeType,
        List<Uri> uris
    ) {
        String shareId = "native-share-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8);
        File shareDir = new File(new File(context.getCacheDir(), CACHE_SUBDIR), shareId);

        JSArray filesArray = new JSArray();
        JSArray warningsArray = new JSArray();
        ContentResolver resolver = context.getContentResolver();

        int index = 0;
        for (Uri uri : uris) {
            index += 1;
            try {
                String mimeType = resolver.getType(uri);
                if (isBlank(mimeType) || "*/*".equals(mimeType)) {
                    mimeType = isBlank(fallbackMimeType) ? "application/octet-stream" : fallbackMimeType;
                }

                String displayName = queryDisplayName(resolver, uri);
                String safeName = sanitizeOrGenerateFilename(displayName, mimeType, index);

                if (!shareDir.exists() && !shareDir.mkdirs()) {
                    warningsArray.put("Could not allocate temporary storage for " + safeName);
                    continue;
                }

                File outFile = new File(shareDir, index + "-" + safeName);
                long copied = copyUriBounded(resolver, uri, outFile, MAX_FILE_BYTES);
                if (copied < 0) {
                    // Exceeded 10 MiB cap
                    outFile.delete();
                    warningsArray.put(safeName + " exceeds the 10 MB attachment limit and was skipped.");
                    continue;
                }

                JSObject fileObj = new JSObject();
                fileObj.put("path", outFile.getAbsolutePath());
                fileObj.put("name", safeName);
                fileObj.put("mimeType", mimeType);
                fileObj.put("size", copied);
                filesArray.put(fileObj);
            } catch (Exception e) {
                Logger.warn(TAG, "Failed to read shared URI " + uri + ": " + e.getMessage());
                warningsArray.put("Could not read one shared file (" + e.getClass().getSimpleName() + ").");
            }
        }

        if (filesArray.length() == 0 && isBlank(subject) && isBlank(text) && warningsArray.length() == 0) {
            return null;
        }

        JSObject payload = new JSObject();
        payload.put("id", shareId);
        payload.put("receivedAt", System.currentTimeMillis());
        if (!isBlank(subject)) payload.put("title", subject.trim());
        if (!isBlank(text)) payload.put("text", text.trim());
        payload.put("files", filesArray);
        if (warningsArray.length() > 0) {
            payload.put("warnings", warningsArray);
        }
        return payload;
    }

    private static String queryDisplayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int col = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (col >= 0) {
                    return cursor.getString(col);
                }
            }
        } catch (Exception ignored) {
            // Fall back to URI last path segment
        }
        String segment = uri.getLastPathSegment();
        if (segment != null && segment.contains("/")) {
            segment = segment.substring(segment.lastIndexOf('/') + 1);
        }
        return segment;
    }

    static String sanitizeOrGenerateFilename(String rawName, String mimeType, int index) {
        String ext = extensionForMimeType(mimeType);
        String cleaned = rawName == null ? "" : rawName.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        while (cleaned.startsWith(".")) {
            cleaned = cleaned.substring(1);
        }

        if (cleaned.isEmpty() || "image".equalsIgnoreCase(cleaned) || "blob".equalsIgnoreCase(cleaned) || "file".equalsIgnoreCase(cleaned)) {
            String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
            String prefix = (mimeType != null && mimeType.startsWith("image/")) ? "shared-screenshot-" : "shared-file-";
            String suffix = index > 1 ? "-" + index : "";
            return prefix + stamp + suffix + ext;
        }

        if (!cleaned.contains(".") && !ext.isEmpty()) {
            cleaned = cleaned + ext;
        }
        return cleaned;
    }

    static String extensionForMimeType(String mimeType) {
        if (mimeType == null) return "";
        String lower = mimeType.toLowerCase(Locale.US);
        if ("image/png".equals(lower)) return ".png";
        if ("image/jpeg".equals(lower) || "image/jpg".equals(lower)) return ".jpg";
        if ("image/webp".equals(lower)) return ".webp";
        if ("image/gif".equals(lower)) return ".gif";
        if ("application/pdf".equals(lower)) return ".pdf";
        if ("text/plain".equals(lower)) return ".txt";
        if ("text/markdown".equals(lower)) return ".md";
        if ("text/csv".equals(lower)) return ".csv";
        if ("application/json".equals(lower)) return ".json";

        String guessed = MimeTypeMap.getSingleton().getExtensionFromMimeType(lower);
        return (guessed != null && !guessed.isEmpty()) ? "." + guessed : "";
    }

    private static long copyUriBounded(ContentResolver resolver, Uri uri, File dest, long maxBytes) throws IOException {
        try (InputStream in = resolver.openInputStream(uri); FileOutputStream out = new FileOutputStream(dest)) {
            if (in == null) {
                throw new IOException("ContentResolver returned null InputStream");
            }
            byte[] buffer = new byte[16 * 1024];
            long total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) {
                    return -1;
                }
                out.write(buffer, 0, read);
            }
            out.flush();
            return total;
        }
    }

    private static void cleanupShareDir(Context context, String shareId) {
        if (isBlank(shareId)) return;
        File dir = new File(new File(context.getCacheDir(), CACHE_SUBDIR), shareId);
        deleteRecursive(dir);
    }

    private static void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        target.delete();
    }

    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }
}
