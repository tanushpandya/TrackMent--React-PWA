// Matches Studio lib/core/services/notifications/browser_notification_service.dart

export const BrowserNotificationService = {
  isSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  },

  permissionStatus(): NotificationPermission | 'unsupported' {
    if (!this.isSupported()) return 'unsupported';
    return Notification.permission;
  },

  async requestPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (!this.isSupported()) return 'unsupported';
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  },

  showNotification(title: string, body: string, tag?: string): void {
    if (!this.isSupported() || Notification.permission !== 'granted') return;
    try {
      new Notification(title, {
        body,
        tag,
        icon: '/icons/icon-192.png',
      });
    } catch {
      // Ignore environments where Notification constructor is restricted (e.g. mobile webview)
    }
  },
};
