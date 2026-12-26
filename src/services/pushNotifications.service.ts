import { apiClient } from '../lib/apiClient';
import { ENV } from '../config/env';
import { AuthService } from './auth.service';
import { TeamSyncBroadcaster, SyncSlice } from './teamSyncBroadcaster';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const PUSH_SW_PATH = '/push-sw.js';
const PUSH_SW_SCOPE = '/push/';

let swMessageListenerAttached = false;

function ensureSwMessageListener(): void {
  if (swMessageListenerAttached || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  swMessageListenerAttached = true;
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as
      | { type?: string; teamId?: number; slice?: SyncSlice }
      | undefined;
    if (data?.type === 'TRACKMENT_PUSH_SYNC') {
      const teamId = Number(data.teamId || 0);
      const slice = data.slice || 'all';
      TeamSyncBroadcaster.emit(teamId, slice, 'push');
    }
  });
}

async function resolvePushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  ensureSwMessageListener();

  try {
    const existing = await navigator.serviceWorker.getRegistration(PUSH_SW_SCOPE);
    if (existing) return existing;
    return await navigator.serviceWorker.register(PUSH_SW_PATH, { scope: PUSH_SW_SCOPE });
  } catch {
    try {
      return await navigator.serviceWorker.ready;
    } catch {
      return null;
    }
  }
}

export class PushNotificationsService {
  static isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window &&
      (window.isSecureContext || window.location.hostname === 'localhost')
    );
  }

  static hasVapidKey(): boolean {
    return Boolean(ENV.webPushPublicKey && ENV.webPushPublicKey.trim().length > 0);
  }

  static initForegroundListener(): void {
    ensureSwMessageListener();
  }

  static async getExistingSubscription(): Promise<PushSubscription | null> {
    if (!this.isSupported()) return null;
    try {
      const reg = await resolvePushRegistration();
      if (!reg) return null;
      return await reg.pushManager.getSubscription();
    } catch {
      return null;
    }
  }

  static async subscribeWebPush(): Promise<{
    subscribed: boolean;
    permission: NotificationPermission;
    reason?: string;
    message?: string;
  }> {
    if (!this.isSupported()) {
      const reason = 'Web push notifications require HTTPS and a modern browser.';
      return {
        subscribed: false,
        permission: 'denied',
        reason,
        message: reason,
      };
    }

    if (!this.hasVapidKey()) {
      const reason = 'Web Push VAPID public key is not configured for this deployment.';
      return {
        subscribed: false,
        permission: Notification.permission,
        reason,
        message: reason,
      };
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      const reason =
        permission === 'denied'
          ? 'Browser notifications are blocked. Re-enable notifications in site permissions to receive live updates.'
          : 'Notification prompt was dismissed before granting permission.';
      return {
        subscribed: false,
        permission,
        reason,
        message: reason,
      };
    }

    const registration = await resolvePushRegistration();
    if (!registration) {
      const reason = 'Service worker registration for push notifications is unavailable.';
      return {
        subscribed: false,
        permission,
        reason,
        message: reason,
      };
    }

    let sub = await registration.pushManager.getSubscription();
    if (!sub) {
      const appKey = urlBase64ToUint8Array(ENV.webPushPublicKey.trim());
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKey.buffer as ArrayBuffer,
      });
    }

    const json = sub.toJSON();
    await apiClient.putJson('/api/v1/me/push-token', {
      platform: 'web',
      token_or_endpoint: sub.endpoint,
      subscription_json: {
        endpoint: sub.endpoint,
        p256dh: json.keys?.p256dh || '',
        auth: json.keys?.auth || '',
        keys: json.keys || {},
      },
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : 'PWA',
    });

    return { subscribed: true, permission };
  }

  static async unsubscribeWebPush(): Promise<void> {
    if (!this.isSupported()) return;
    try {
      const sub = await this.getExistingSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await apiClient
          .deleteJson('/api/v1/me/push-token', {
            queryParameters: { token_or_endpoint: endpoint },
          })
          .catch(() => {});
      }
    } catch (err) {
      console.warn('[PushNotifications] Error unsubscribing:', err);
    }
  }
}

// Register pre-signout hook so push tokens are cleaned up before Supabase session clears
AuthService.setPreSignOutHook(() => PushNotificationsService.unsubscribeWebPush());
