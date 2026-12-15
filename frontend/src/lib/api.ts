import axios from "axios";
import type {
  AttentionItem,
  NotificationOutboxItem,
  Overview,
  QuestionNode,
  Student,
  StudentDetail,
  SystemConfig,
} from "@/types";

const client = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
  timeout: 20000,
});

export function getErrorMessage(err: unknown, fallback = "Request failed. Please try again."): string {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === "string" && detail) return detail;
    if (detail && typeof detail === "object") return JSON.stringify(detail);
    if (err.message) return err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export const api = {
  getOverview: async (): Promise<Overview> => (await client.get("/admin/overview")).data,
  getStudents: async (stage = "ALL"): Promise<Student[]> =>
    (await client.get("/admin/students", { params: { stage } })).data,
  getStudentDetail: async (id: string): Promise<StudentDetail> =>
    (await client.get(`/admin/students/${id}`)).data,
  pauseStudent: async (id: string): Promise<Student> =>
    (await client.post(`/admin/students/${id}/pause`)).data,
  resumeStudent: async (id: string): Promise<Student> =>
    (await client.post(`/admin/students/${id}/resume`)).data,
  resendStudent: async (id: string) => (await client.post(`/admin/students/${id}/resend`)).data,
  sendStage6Nudge: async (id: string, nudge_type: "missed_study_log" | "missed_mentor_session") =>
    (await client.post(`/admin/students/${id}/nudge`, { nudge_type })).data,
  runSchedulerNow: async () => (await client.post("/admin/tick")).data,
  resetDemoData: async () => (await client.post("/admin/demo/reset")).data,

  triggerRazorpayWebhook: async (payload: {
    event_id: string;
    payment_id?: string;
    student_name: string;
    parent_name: string;
    parent_phone: string;
    parent_email: string;
    student_phone?: string;
    grade?: string;
  }) => (await client.post("/webhooks/razorpay", payload)).data,

  grantTrial: async (payload: {
    idempotency_key?: string;
    student_name: string;
    parent_name: string;
    parent_phone: string;
    parent_email: string;
    student_phone?: string;
    grade?: string;
  }) => (await client.post("/admin/trials", payload)).data,

  getOutbox: async (): Promise<NotificationOutboxItem[]> => (await client.get("/admin/outbox")).data,
  getAttention: async (includeResolved = false): Promise<AttentionItem[]> =>
    (await client.get("/admin/attention", { params: { include_resolved: includeResolved } })).data,
  resolveAttention: async (id: string) => (await client.post(`/admin/attention/${id}/resolve`)).data,

  getConfig: async (): Promise<SystemConfig> => (await client.get("/admin/config")).data,
  updateConfig: async (payload: Partial<SystemConfig>): Promise<SystemConfig> =>
    (await client.put("/admin/config", payload)).data,

  getQuestions: async (): Promise<QuestionNode[]> => (await client.get("/admin/questions")).data,
  createQuestion: async (payload: QuestionNode): Promise<QuestionNode> =>
    (await client.post("/admin/questions", payload)).data,
  updateQuestion: async (id: string, payload: QuestionNode): Promise<QuestionNode> =>
    (await client.put(`/admin/questions/${id}`, payload)).data,
  deleteQuestion: async (id: string) => (await client.delete(`/admin/questions/${id}`)).data,

  advanceClock: async (payload: { hours?: number; minutes?: number; set_ist_hour?: number; set_ist_minute?: number }) =>
    (await client.post("/admin/clock/advance", payload)).data,
  resetClock: async () => (await client.post("/admin/clock/reset")).data,

  getParentForm: async (token: string) => (await client.get(`/onboard/${token}`)).data,
  submitParentForm: async (
    token: string,
    payload: {
      student_phone?: string;
      school_name?: string;
      city?: string;
      preferred_mentor_topic?: string;
      consent_accepted: boolean;
    }
  ) => (await client.post(`/onboard/${token}`, payload)).data,

  getStudentApp: async (token: string) => (await client.get(`/student-app/${token}`)).data,
  firstLogin: async (token: string) => (await client.post(`/student-app/${token}/first-login`)).data,
  submitAnswer: async (token: string, question_key: string, answer: string) =>
    (await client.post(`/student-app/${token}/answer`, { question_key, answer })).data,
};
