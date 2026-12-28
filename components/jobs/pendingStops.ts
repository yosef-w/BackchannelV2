// Roles the sponsor just stopped, still inside their Undo window: the server
// hasn't been told yet, so its list still includes them. Shared, because Home
// reads that same list and must not bring one back.

export const pendingStops = new Map<
  string,
  { timer: ReturnType<typeof setTimeout>; atsJobId: string; restore: () => void }
>();
