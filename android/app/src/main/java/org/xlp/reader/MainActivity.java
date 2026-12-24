package org.xlp.reader;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(XlpBiometricPlugin.class);
        super.onCreate(savedInstanceState);
        handleShareOrViewIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        Intent normalized = normalizeIncomingIntent(intent);
        super.onNewIntent(normalized);
        setIntent(normalized);
    }

    private void handleShareOrViewIntent(Intent intent) {
        Intent normalized = normalizeIncomingIntent(intent);
        if (normalized != intent) {
            setIntent(normalized);
        }
    }

    private Intent normalizeIncomingIntent(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_SEND.equals(action)) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        } else if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        }
        if (uri == null || !"content".equalsIgnoreCase(uri.getScheme())) {
            return intent;
        }
        try {
            String fileName = queryFileName(uri);
            File dir = new File(getCacheDir(), "xlp-inbox");
            if (!dir.exists()) dir.mkdirs();
            File dest = new File(dir, fileName);
            try (InputStream in = getContentResolver().openInputStream(uri);
                 FileOutputStream out = new FileOutputStream(dest)) {
                if (in == null) return intent;
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
            }
            Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.fromFile(dest));
            return viewIntent;
        } catch (Exception ignored) {
            return intent;
        }
    }

    private String queryFileName(Uri uri) {
        String fallback = "shared-book.epub";
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.replaceAll("[\\\\/]", "_");
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }

    @CapacitorPlugin(name = "XlpBiometric")
    public static class XlpBiometricPlugin extends Plugin {

        @PluginMethod
        public void isAvailable(PluginCall call) {
            KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
            boolean secure = km != null && km.isDeviceSecure();
            JSObject ret = new JSObject();
            ret.put("available", secure);
            ret.put("biometryType", secure ? "deviceCredential" : "none");
            call.resolve(ret);
        }

        @PluginMethod
        public void authenticate(PluginCall call) {
            KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
            if (km == null || !km.isDeviceSecure()) {
                JSObject ret = new JSObject();
                ret.put("success", false);
                ret.put("error", "设备未设置生物识别或锁屏密码");
                call.resolve(ret);
                return;
            }
            String reason = call.getString("reason", "验证指纹/人脸或密码以解锁 Xlp Reader");
            Intent intent = km.createConfirmDeviceCredentialIntent("Xlp Reader 安全锁", reason);
            if (intent == null) {
                JSObject ret = new JSObject();
                ret.put("success", false);
                ret.put("error", "当前系统不支持设备锁验证");
                call.resolve(ret);
                return;
            }
            startActivityForResult(call, intent, "handleAuthResult");
        }

        @ActivityCallback
        private void handleAuthResult(PluginCall call, ActivityResult result) {
            if (call == null) return;
            JSObject ret = new JSObject();
            if (result.getResultCode() == Activity.RESULT_OK) {
                ret.put("success", true);
            } else {
                ret.put("success", false);
                ret.put("error", "验证已取消或未通过");
            }
            call.resolve(ret);
        }
    }
}
