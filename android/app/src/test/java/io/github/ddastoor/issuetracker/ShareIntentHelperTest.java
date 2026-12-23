package io.github.ddastoor.issuetracker;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ShareIntentHelperTest {

    @Test
    public void sanitizesMeaningfulFilenameAndPreservesExtension() {
        String name = ShareIntentPlugin.sanitizeOrGenerateFilename("Screenshot 2026-12-23.png", "image/png", 1);
        assertEquals("Screenshot_2026-12-23.png", name);
    }

    @Test
    public void generatesTimestampedScreenshotNameWhenGenericOrMissing() {
        String generated = ShareIntentPlugin.sanitizeOrGenerateFilename("image", "image/png", 1);
        assertTrue(generated.startsWith("shared-screenshot-"));
        assertTrue(generated.endsWith(".png"));

        String generatedSecond = ShareIntentPlugin.sanitizeOrGenerateFilename(null, "image/jpeg", 2);
        assertTrue(generatedSecond.startsWith("shared-screenshot-"));
        assertTrue(generatedSecond.endsWith("-2.jpg"));
    }

    @Test
    public void mapsSupportedDocumentMimeTypesToExtensions() {
        assertEquals(".pdf", ShareIntentPlugin.extensionForMimeType("application/pdf"));
        assertEquals(".json", ShareIntentPlugin.extensionForMimeType("application/json"));
        assertEquals(".csv", ShareIntentPlugin.extensionForMimeType("text/csv"));
        assertEquals(".txt", ShareIntentPlugin.extensionForMimeType("text/plain"));
    }
}
