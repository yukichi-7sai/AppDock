import { defaultCenterLayout, validCenterLayout, type CenterLayout } from './center-layout';

export const notificationColumnMinimumWidths = { title: 128, source: 80, level: 72, time: 92 };
export type NotificationColumn = keyof typeof notificationColumnMinimumWidths;
export type NotificationCenterLayout = CenterLayout<NotificationColumn>;
export const defaultNotificationCenterLayout: NotificationCenterLayout = defaultCenterLayout;
export function validNotificationCenterLayout(value: unknown): value is NotificationCenterLayout {
  return validCenterLayout(value, notificationColumnMinimumWidths, 'title');
}
