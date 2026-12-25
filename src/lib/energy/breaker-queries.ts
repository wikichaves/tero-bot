import { operationTypes } from "./breaker-operations";

// Keep operations separate: a DP filter can hide restart, signal and online events.
const codes = [
  "phase_a",
  "phase_b",
  "phase_c",
  "fault",
  "switch",
  "switch_1",
  "leakage_current",
  "total_forward_energy",
  "balance_energy",
  "charge_energy",
  "reverse_energy_total",
  "temp_current",
  "frequency",
  "power_factor",
  "cycle_time",
  "countdown_1",
  "energy_reset",
  "clear_energy",
  "switch_prepayment",
  "leakagecurr_test",
  "breaker_number",
  "breaker_id",
];
export function archiveQueries(compact: boolean) {
  if (!compact) return [{ type: operationTypes + ",7", codes: undefined }];
  return [
    { type: "7", codes: codes.join(",") },
    { type: operationTypes, codes: undefined },
  ];
}
