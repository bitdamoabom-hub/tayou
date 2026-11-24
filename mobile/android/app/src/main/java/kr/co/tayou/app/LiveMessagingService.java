package kr.co.tayou.app;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/** FCM delivers to one service only: this one takes the lock-screen `live` data messages and hands everything else to the push plugin unchanged. */
public class LiveMessagingService extends MessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage m) {
        Map<String, String> d = m.getData();
        // Alerts (lib/fcm.ts fcmMessage) carry url/again, never payload; live carries the LivePayload JSON in payload.
        if ("live".equals(d.get("type")) || d.containsKey("payload")) LiveNotifier.handle(this, d.get("payload"));
        else super.onMessageReceived(m);
    }
}
