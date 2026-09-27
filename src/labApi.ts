import { request } from "./api";

export type ProgrammingConfig = { kind: "programming"; challenge: "delivery" | "stairs"; code: string };
export type EngineeringConfig = { kind: "engineering"; span_cm: number; width_cm: number; layers: number; load_g: number; orientation: "flat" | "edge" };
export type LabConfig = ProgrammingConfig | EngineeringConfig;
export type LabMetric = { label: string; value: string };
export type RobotDirection = "north" | "east" | "south" | "west";
export type RobotFrame = { x: number; y: number; direction: RobotDirection; command: string; line: number };
type ReportBase = { success: boolean; summary: string; metrics: LabMetric[] };
export type ProgrammingReport = ReportBase & {
  kind: "programming"; config: ProgrammingConfig;
  grid: { size: number; start: { x: number; y: number; direction: RobotDirection }; goal: { x: number; y: number }; obstacles: { x: number; y: number }[] };
  trace: RobotFrame[]; steps: number; reason: "goal" | "collision" | "incomplete" | "limit";
};
export type EngineeringReport = ReportBase & {
  kind: "engineering"; config: EngineeringConfig;
  deflection_mm: number; deflection_limit_mm: number; stress_mpa: number;
  strength_limit_mpa: number; max_load_g: number; material_cm3: number; goal_met: boolean;
};
export type LabReport = ProgrammingReport | EngineeringReport;
export const labApi = {
  run: (config: LabConfig) => request<LabReport>("/labs/run", config),
};
