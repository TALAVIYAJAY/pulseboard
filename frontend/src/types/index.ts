export type OnboardingStage =
  | "LINK_SENT"
  | "FORM_SUBMITTED"
  | "APP_LOGGED_IN"
  | "ONBOARDED"
  | "ESCALATED";

export interface Student {
  id: string;
  external_id: string | null;
  student_name: string;
  student_phone: string | null;
  parent_name: string;
  parent_phone: string;
  parent_email: string;
  grade: string | null;
  cro_name: string;
  cro_contact: string;
  trigger_source: string;
  stage: OnboardingStage;
  previous_stage: string | null;
  is_paused: boolean;
  reminder_count: number;
  next_reminder_at: string | null;
  next_reminder_ist: string | null;
  last_reminder_ist: string | null;
  last_reminder_note: string | null;
  stage_entered_ist: string;
  stuck_hours: number;
  parent_form_token: string;
  parent_form_expired: boolean;
  parent_form_expires_ist: string;
  parent_form_submitted_at: string | null;
  parent_form_data: Record<string, unknown>;
  student_app_token: string;
  first_login_at: string | null;
  onboarded_at: string | null;
  onboarding_answers: Record<string, string>;
  answered_count?: number;
  total_eligible?: number;
  ai_welcome_summary: string | null;
  ai_escalation_brief: string | null;
  created_ist: string;
}

export interface NotificationOutboxItem {
  id: string;
  student_id: string;
  student_name?: string;
  step: string;
  recipient_role: string;
  recipient_contact: string;
  channel: string;
  fallback_from: string | null;
  subject: string | null;
  body: string;
  status: "SENT" | "FAILED" | "RETRIED_SENT" | "FALLBACK_SENT";
  attempts: number;
  error_reason: string | null;
  created_ist: string;
  scheduled_ist?: string | null;
}

export interface EventLogItem {
  id: string;
  student_id: string;
  event_type: string;
  message: string;
  meta: Record<string, unknown>;
  created_ist: string;
}

export interface AttentionItem {
  id: string;
  student_id: string;
  student_name?: string;
  attention_type: string;
  title: string;
  details: string;
  ai_brief: string | null;
  resolved: boolean;
  created_ist: string;
}

export interface RuntimeInfo {
  mode: "vercel_serverless" | "local_auto_loop";
  poll_interval_seconds: number;
  database: "postgresql" | "sqlite";
  commit_sha: string;
  last_tick_ist: string | null;
  last_tick_source: string | null;
  last_tick_summary: string | null;
}

export interface OnboardingMetrics {
  form_completion_pct: number;
  install_completion_pct: number;
  onboarded_pct: number;
  escalation_pct: number;
  delivery_success_pct: number;
  fallback_pct: number;
}

export interface Overview {
  simulated_now_utc: string;
  simulated_now_ist: string;
  real_now_ist: string;
  is_clock_simulated: boolean;
  in_quiet_hours: boolean;
  quiet_hours_window: string;
  clock_offset_seconds: number;
  gemini_enabled: boolean;
  total_students: number;
  by_stage: Record<string, number>;
  paused_count: number;
  open_attention_count: number;
  total_notifications: number;
  failed_or_fallback_count: number;
  runtime: RuntimeInfo;
  metrics: OnboardingMetrics;
}

export interface SystemConfig {
  id: number;
  reminder_interval_hours: number;
  quiet_hours_start_hour: number;
  quiet_hours_end_hour: number;
  max_reminders: number;
  link_expiry_hours: number;
  stuck_threshold_hours: number;
  apk_download_url: string;
  default_cro_name: string;
  default_cro_contact: string;
  channel_priority: string[];
  message_templates: Record<string, string>;
  simulate_whatsapp_fail: boolean;
  simulate_sms_fail: boolean;
  simulate_email_bounce: boolean;
  clock_offset_seconds: number;
}

export interface QuestionCondition {
  question_key: string;
  equals?: string;
  not_equals?: string;
}

export interface QuestionNode {
  id?: string;
  key: string;
  order_index: number;
  prompt: string;
  question_type: string;
  options: string[];
  condition: QuestionCondition | null;
  is_active: boolean;
}

export interface StudentDetail {
  student: Student;
  notifications: NotificationOutboxItem[];
  events: EventLogItem[];
  attention_items: AttentionItem[];
}
