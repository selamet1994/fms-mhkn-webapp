export type UserRole = 'admin' | 'user' | 'tamu';

export interface FmsUser {
  id: string;
  username: string;
  nama_lengkap: string;
  nik: string;
  role: UserRole;
  jabatan: string;
  status: 'Aktif' | 'Nonaktif';
  tim: string;
  avatar: string;
  updatedAt: string;
}

export interface BmkgWeather {
  ok?: boolean;
  live: boolean;
  condition: string;
  code: 'sunny' | 'partly-cloudy' | 'cloudy' | 'rain' | 'thunder';
  temp: number;
  humidity: number;
  windSpeed: number;
  windDir: string;
  uvIndex: number;
  recommendation: string;
  recommendationType: 'safe' | 'warning' | 'alert';
  updatedAt: string;
  bmkgSlotTime?: string;
  source: string;
  error?: string;
}

export interface DailyEmailConfig {
  enabled: boolean;
  triggerActive: boolean;
  telegramEnabled: boolean;
  telegramBotToken: string;
  hasTelegramBotToken?: boolean;
  maskedTelegramBotToken?: string;
  telegramChatId: string;
  tgNotifyNewPortal: boolean;
  tgNotifyAbnormal: boolean;
  tgNotifyLowStock: boolean;
  tgNotifyShiftReminder: boolean;
  tgWebhookActive: boolean;
  lastTelegramSentAt: string;
  hourWib: number;
  recipients: string;
  cc: string;
  includeDailyReports: boolean;
  includeDailyChecklist: boolean;
  includePortalTickets: boolean;
  includeChillerEnergy: boolean;
  includeBiomedisCalibration: boolean;
  lastSentAt: string;
  lastSentDate: string;
  lastSentRecipient: string;
}

export interface DailyEmailSendResult {
  ok: boolean;
  recipient: string;
  targetIso: string;
  todayIso: string;
  reportsCount: number;
  checklistsCount: number;
  openPortalCount: number;
  chillerKwh: number;
  chillerRp: number;
  message: string;
}

export interface SystemOpsStatus {
  ok: boolean;
  version: string;
  splitDb: boolean;
  requireLoginForRead: boolean;
  guestLoginEnabled?: boolean;
  sensitiveDocPrivateMode: boolean;
  geminiOcrConfigured: boolean;
  aiAgent?: AiAgentConfig;
  lastBackupAt: string;
  lastBackupUrl: string;
  dailyEmail?: DailyEmailConfig;
  remainingEmailQuota?: number;
  triggers: {
    gmailSync: boolean;
    dailyReminder: boolean;
    weeklyBackup: boolean;
    yearlyPpm: boolean;
    weeklyQuizAuto?: boolean;
    tgPolling?: boolean;
  };
}

export interface AiAgentConfig {
  enabledWeb: boolean;
  enabledTelegram: boolean;
  model: 'gemini-2.5-flash' | 'gemini-2.5-flash-lite' | 'gemini-3-flash-preview' | string;
  maxRepliesPerHourPerUser: number;
  hasApiKey: boolean;
  maskedApiKey: string;
  updatedAt?: string;
}

export interface AiAgentChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  time: string;
  sources?: string[];
  model?: string;
  isError?: boolean;
  code?: string;
}

export interface AiAgentAskResult {
  ok: boolean;
  answer?: string;
  model?: string;
  sourcesUsed?: string[];
  activeMonth?: string;
  generatedAt?: string;
  remainingQuotaHour?: number;
  code?: string;
  error?: string;
}

export interface AiAgentTestResult {
  ok: boolean;
  model?: string;
  reply?: string;
  message?: string;
  code?: string;
  error?: string;
}

export interface BackupDatabaseResult {
  ok: boolean;
  folderName: string;
  folderUrl: string;
  timestamp: string;
  backedUpCount: number;
  prunedCount: number;
  files: Array<{
    group: string;
    fileName: string;
    id: string;
    url: string;
  }>;
}

export interface ArchiveOperationalResult {
  ok: boolean;
  cutoffDate: string;
  daysKept: number;
  reportsArchived: number;
  checklistsArchived: number;
  totalArchived: number;
  archiveUrl: string;
}

export interface BmsPoint {
  id: string;
  name: string;
  path: string;
  system: string;
  floor: string;
  value: string;
  unit: string;
  status: string;
}

export interface BmsAlarm {
  id: string;
  source: string;
  message: string;
  state: string;
  priority: number;
  timestamp: string;
}

export interface BmsTelemetrySnapshot {
  ok: boolean;
  configured: boolean;
  online: boolean;
  staleMinutes: number | null;
  updatedAt: string;
  host: string;
  eboWebUrl?: string;
  summary: {
    fireAlarm: string;
    totalPowerKw: number;
    totalPoints: number;
    systemsCount: number;
    activeAlarms: number;
  };
  systems: Array<{ name: string; count: number }>;
  points: BmsPoint[];
  alarms: BmsAlarm[];
}

export interface BmsBridgeConfig {
  ok: boolean;
  hasToken: boolean;
  tokenPreview: string;
  telegramAlerts: boolean;
  eboWebUrl?: string;
  lastUpdatedAt: string;
  lastHost: string;
  pointCount: number;
  alarmCount: number;
  generatedToken?: string;
  message?: string;
}

