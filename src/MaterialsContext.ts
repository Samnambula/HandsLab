import { createContext } from "react";
import type { Material } from "./types";
export const MaterialsContext = createContext<Material[]>([]);
