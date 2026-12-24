/** Wiesbaden floor, plan 6.1. T7 and T14 are 15 because the column takes a seat. */
export const floorTables = [
  { id: 1, seats: 10 },
  { id: 2, seats: 12 },
  { id: 3, seats: 10 },
  { id: 4, seats: 18 },
  { id: 5, seats: 18 },
  { id: 6, seats: 18 },
  { id: 7, seats: 15 },
  { id: 8, seats: 12 },
  { id: 9, seats: 12 },
  { id: 10, seats: 12 },
  { id: 11, seats: 12 },
  { id: 12, seats: 12 },
  { id: 13, seats: 12 },
  { id: 14, seats: 15 },
] as const;

export function floorModules(): Array<{ table: number; module: number; seats: number; name: string }> {
  return floorTables.map((seat) => ({
    table: seat.id,
    module: 1,
    seats: seat.seats,
    name: `Tisch ${seat.id}`,
  }));
}

/** People on a booking divided by the seats of the tables assigned to it. */
export function seatFill(tables: readonly number[], people: number): { seats: number; ratio: number | null } {
  const seats = tables.reduce((sum, id) => sum + (floorTables.find((table) => table.id === id)?.seats ?? 0), 0);
  if (seats <= 0) return { seats: 0, ratio: null };
  return { seats, ratio: people / seats };
}
