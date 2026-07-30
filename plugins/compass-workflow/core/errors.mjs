import { ERROR_CODES, SCHEMA_VERSION } from "./constants.mjs";

export class CompassError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "CompassError";
    this.code = ERROR_CODES.has(code) ? code : "internal_error";
    this.details = details;
  }
}

export function success(data, warnings = [], meta = {}) {
  return { ok: true, data, warnings, meta: { schemaVersion: SCHEMA_VERSION, truncated: false, ...meta } };
}

export function failure(error) {
  const safe = error instanceof CompassError
    ? error
    : new CompassError("internal_error", "罗盘内部错误。");
  return {
    ok: false,
    error: { code: safe.code, message: safe.message, details: safe.details },
    warnings: [],
    meta: { schemaVersion: SCHEMA_VERSION },
  };
}
