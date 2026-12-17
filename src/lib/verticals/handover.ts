import { LAUNDRY_STATES, nextLaundryState, type LaundryState } from "./wave2";

const fashionStages = ["received", "in_progress", "ready", "collected"] as const;
export type HandoverKind = "laundry" | "fashion";
export type HandoverState = LaundryState | typeof fashionStages[number];

export function activeHandoverStates(kind: HandoverKind) {
  return (kind === "fashion" ? fashionStages : LAUNDRY_STATES).filter(state => state !== "collected");
}

export function nextHandoverState(kind: HandoverKind, state: string): HandoverState | null {
  if (kind === "laundry") return nextLaundryState(state as LaundryState);
  const index = fashionStages.findIndex(stage => stage === state);
  return index < 0 ? null : fashionStages[index + 1] ?? null;
}
