import { supabase } from './supabase';
import { ENV } from '../config/env';
import { BrowserNotificationService } from '../utils/notifications';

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

export class PushNotificationsService {
  static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    );
  }

  static hasVapidKey(): boolean {
    return Boolean(ENV.webPushPublicKey && ENV.webPushPublicKey.trim().length > 0);
  }

  static async getExistingSubscription(): Promise<PushSubscription | null> {
    if (!this.isSupported()) return null;
    try {
      const registration = await navigator.serviceWorker.ready;
      return await registration.pushManager.getSubscription();
    } catch {
      return null;
    }
  }

  static async subscribeWebPush(): Promise<{
    subscribed: boolean;
    permission: NotificationPermission | 'unsupported';
    endpoint?: string;
    message?: string;
  }> {
    const permission = await BrowserNotificationService.requestPermission();
    if (permission !== 'granted') {
      return {
        subscribed: false,
        permission,
        message:
          permission === 'denied'
            ? 'Notifications are blocked by browser settings.'
            : 'Notification permission was not granted.',
      };
    }

    if (!this.isSupported()) {
      return {
        subscribed: false,
        permission,
        message: 'Browser notifications enabled locally (Service Worker Push unavailable).',
      };
    }

    if (!this.hasVapidKey()) {
      return {
        subscribed: false,
        permission,
        message: 'Browser notifications enabled (VAPID key not configured for background Web Push).',
      };
    }

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const appKey = urlBase64ToUint8Array(ENV.webPushPublicKey.trim());
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKey.buffer as ArrayBuffer,
      });
    }

    const subJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : null;
    const { error } = await supabase.rpc('upsert_push_subscription', {
      p_platform: 'web',
      p_token_or_endpoint: subscription.endpoint,
      p_subscription_json: subJson,
      p_user_agent: navigator.userAgent,
    });

    if (error) {
      throw error;
    }

    return {
      subscribed: true,
      permission,
      endpoint: subscription.endpoint,
      message: 'Web Push notifications registered for background updates.',
    };
  }

  static async unsubscribeWebPush(): Promise<void> {
    const existing = await this.getExistingSubscription();
    if (!existing) return;

    try {
      await supabase.rpc('remove_push_subscription', {
        p_token_or_endpoint: existing.endpoint,
      });
    } catch {
      // Non-fatal DB cleanup during sign-out or revocation
    }

    try {
      await existing.unsubscribe();
    } catch {
      // Ignore browser unsubscribe errors
    }
  }
}
