export class TravelError extends Error {
  readonly status: number;
  readonly fields?: Record<string, string>;

  constructor(status: number, code: string, fields?: Record<string, string>) {
    super(code);
    this.status = status;
    this.fields = fields;
  }
}

export function invalid(field: string, reason: string): never {
  throw new TravelError(400, "VALIDATION_FAILED", { [field]: reason });
}

export function tripMissing(): never {
  throw new TravelError(404, "TRIP_NOT_FOUND");
}
