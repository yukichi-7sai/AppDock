import {
  defaultNotificationCenterLayout,
  validNotificationCenterLayout,
  type NotificationCenterLayout,
} from '../../../shared/notification-center-layout';
import { CenterLayoutState } from '../workspace/center-layout-state';
import type { StateStorage } from '../storage/state-storage';

export class NotificationCenterState extends CenterLayoutState<NotificationCenterLayout> {
  constructor(storage: StateStorage) {
    super(storage, defaultNotificationCenterLayout, validNotificationCenterLayout);
  }
}
