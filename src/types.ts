export type Material = { id: string; label: string };

export type QuizQuestion = { q: string; options: string[]; correct?: number };

export type Experiment = {
  id: string;
  title: string;
  subject: string;
  emoji: string;
  color: string;
  age: [number, number];
  materials: string[];
  duration: number;
  level: string;
  phenomenon: string;
  description: string;
  predict: string;
  safety: string;
  steps: string[];
  explanation: string;
  quiz: QuizQuestion[];
  lab?: "programming" | "engineering";
};

export type ExperimentPhase = "predict" | "steps" | "explain" | "quiz" | "done";
