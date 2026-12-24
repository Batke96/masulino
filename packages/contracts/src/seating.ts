export type SeatModule = { table: number; module: number };

export type SeatParty = {
  id: string;
  children: number;
  start: string;
  end: string;
  modules: SeatModule[];
  revise: boolean;
  /** Stable key for seating ties. Website requests keep the request id after they become bookings. */
  seatKey?: string;
};

export type SeatCorner = "T6–T7" | "T1–T14";

export type SeatPlanInput = {
  serviceDate: string;
  timeZone: string;
  now: string;
  parties: SeatParty[];
};

export type SeatPlan = {
  assignments: Array<{ id: string; modules: SeatModule[] }>;
  suggestions: SeatCorner[];
  unplaced: string[];
};

export type PlanFloor = (input: SeatPlanInput) => SeatPlan;
