import { request } from "./api";
import type { MediaAttachment } from "./mediaApi";
import type { LabReport } from "./labApi";

export type SchoolStudent = { id: string; display_name: string; username: string };
export type Classroom = { id: string; name: string; age: number; join_code: string; students: SchoolStudent[]; created_at: string };
export type Assignment = { id: string; classroom_id: string; classroom_name: string; experiment_id: string; title: string; instructions: string; due_at: string | null; closed: boolean; created_at: string };
export type AssignmentResult = { assignment_id: string; student_id: string; display_name: string; username: string; attempt_id: string | null; score: number | null; total: number | null; submitted_at: string | null; prediction: string; observation: string; feedback: string; reviewed_at: string | null; lab_result?: LabReport | null; media?: MediaAttachment[] };
export type LessonPlan = { id: string; title: string; objective: string; notes: string; duration_minutes: number; experiment_ids: string[]; created_at: string };
export type TeacherDashboard = { classes: Classroom[]; assignments: Assignment[]; results: AssignmentResult[]; plans: LessonPlan[] };
export type StudentClass = { id: string; name: string; age: number; teacher_name: string };
export type StudentAssignment = Assignment & { attempt_id: string | null; score: number | null; total: number | null; submitted_at: string | null; feedback: string; lab_result?: LabReport | null; media?: MediaAttachment[] };
export type StudentDashboard = { classes: StudentClass[]; assignments: StudentAssignment[] };
export type AssignmentInput = Pick<Assignment, "classroom_id" | "experiment_id" | "title" | "instructions" | "due_at">;
export type PlanInput = Pick<LessonPlan, "title" | "objective" | "notes" | "duration_minutes" | "experiment_ids">;
const pathId = (value: string) => encodeURIComponent(value);

export const schoolApi = {
  teacher: () => request<TeacherDashboard>("/school/teacher"),
  student: () => request<StudentDashboard>("/school/student"),
  createClass: (name: string, age: number) => request<Classroom>("/school/classes", { name, age }),
  rotateCode: (id: string) => request<Classroom>(`/school/classes/${pathId(id)}/rotate-code`, {}),
  createAssignment: (input: AssignmentInput) => request<Assignment>("/school/assignments", input),
  setAssignmentState: (id: string, closed: boolean) => request<Assignment>(`/school/assignments/${pathId(id)}/state`, { closed }),
  feedback: (attempt_id: string, feedback: string) => request<{ ok: boolean }>("/school/feedback", { attempt_id, feedback }),
  createPlan: (input: PlanInput) => request<LessonPlan>("/school/plans", input),
  deletePlan: (id: string) => request<void>(`/school/plans/${pathId(id)}/delete`, {}),
  join: (code: string) => request<StudentClass>("/school/join", { code }),
};

export function schoolDate(value: string | null) {
  return value ? new Date(value).toLocaleString("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Без срока";
}
