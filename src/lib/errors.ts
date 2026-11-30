export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** A required setting is missing. Safe to show: names the setting, never its value. */
export class ConfigError extends HttpError {
  constructor(message: string) {
    super(503, message);
  }
}
