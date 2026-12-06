import { validCenterLayout, type CenterLayout } from './center-layout';
import type { SpaceGenerationKind } from './space-generation';
import type { HostTextKey } from './i18n';

export const jobColumnMinimumWidths = { title: 128, source: 80, state: 76, time: 94 };
export type JobColumn = keyof typeof jobColumnMinimumWidths;
export type JobCenterLayout = CenterLayout<JobColumn>;
export const validJobCenterLayout = (v: unknown): v is JobCenterLayout =>
  validCenterLayout(v, jobColumnMinimumWidths, 'title');

export const jobGroups = ['all', 'attention', 'active', 'ended'] as const;
export type JobGroup = (typeof jobGroups)[number];
export type JobCommand =
  'cancel' | 'retry' | 'resume' | 'export' | 'space' | 'remove' | 'discard' | 'hide' | 'abandon';
export type JobCleanupCommand = 'remove' | 'discard' | 'hide' | 'abandon';
export const isJobCleanup = (command: JobCommand): command is JobCleanupCommand =>
  command === 'remove' || command === 'discard' || command === 'hide' || command === 'abandon';
export interface JobCleanupTarget {
  job: string;
  token: string;
  command: JobCleanupCommand;
}
export interface JobCleanupResult {
  done: number;
  remaining: number;
  firstTitle: string;
  problem?: 'jobs.stale' | 'jobs.cleanupFailed' | 'jobs.retiredCleanup';
}
export interface JobCenterRow {
  id: string;
  token: string;
  title: string;
  kindTitle: string;
  summary: string[];
  folder?: string;
  resumable: boolean;
  parametersReady?: boolean;
  failureNotificationId?: string;
  sourceId: string;
  sourceTitle: string;
  origin: 'space' | 'api' | 'other';
  group: Exclude<JobGroup, 'all'>;
  status: string;
  createdAt: string;
  saved: number;
  pending: number;
  preservedPending: number;
  issue?: string;
  actions: JobCommand[];
}
export const jobParameterLabels = {
  server: 'settings.generation.server',
  adapter: 'jobs.adapter',
  model: 'settings.aiConnectionDialog.model',
  size: 'imageAi.size',
  count: 'imageAi.count',
  quality: 'imageAi.quality',
  format: 'spaceGeneration.textFormat',
  background: 'imageAi.background',
  compression: 'imageAi.compression',
  moderation: 'imageAi.moderation',
  seed: 'jobs.seed',
  steps: 'jobs.steps',
  maxOutputTokens: 'jobs.maxOutputTokens',
  voice: 'settings.ttsSettings.voice',
} as const satisfies Record<string, HostTextKey>;
export type JobParameterValues = Partial<Record<keyof typeof jobParameterLabels, string | number>>;
export interface JobGenerationDetails {
  media: SpaceGenerationKind;
  values: JobParameterValues;
  prompt?: string;
  instructions?: string;
  destinations?: string[];
}
export interface JobCenterRequest {
  id: string;
  kind: 'jobs';
  route: 'system-management';
}
export type JobCenterAction = {
  id: string;
  type: 'jobs';
  action:
    | { type: 'layout'; layout: JobCenterLayout }
    | { type: 'parameters'; job: string }
    | { type: 'notification'; job: string }
    | { type: 'run'; job: string; token: string; command: JobCommand }
    | { type: 'prepare'; targets: JobCleanupTarget[]; bulk: boolean }
    | { type: 'confirm' | 'dismiss'; confirmation: string };
};
export interface JobCenterModel {
  schemaVersion: 1;
  kind: 'jobs';
  contextId: 'primary';
  id: string;
  revision: number;
  dark: boolean;
  content: {
    management: import('./system-management').ManagementCenterPresentation;
    items: JobCenterRow[];
    counts: Record<JobGroup, number>;
    layout: JobCenterLayout;
    layoutUnavailable: boolean;
  };
}
export const jobGroupLabels: Record<JobGroup, HostTextKey> = {
  all: 'jobs.group.all',
  active: 'jobs.group.active',
  attention: 'jobs.group.attention',
  ended: 'jobs.group.ended',
};
export const jobCommandLabels: Record<JobCommand, HostTextKey> = {
  cancel: 'jobs.cancel',
  retry: 'spaceGeneration.retrySave',
  resume: 'spaceGeneration.resume',
  export: 'jobs.export',
  remove: 'jobs.remove',
  discard: 'jobs.discard',
  hide: 'jobs.hide',
  abandon: 'jobs.abandon',
  space: 'jobs.openSpace',
};
export const jobMediaLabels: Record<SpaceGenerationKind, HostTextKey> = {
  text: 'spaceGeneration.text',
  image: 'spaceGeneration.image',
  sound: 'spaceGeneration.sound',
};
