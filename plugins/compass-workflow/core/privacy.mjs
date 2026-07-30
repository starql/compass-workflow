import { CompassError } from "./errors.mjs";

const patterns = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:ghp|github_pat)_[A-Za-z0-9_]{16,}\b/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bAuthorization\s*:\s*Bearer\s+\S+/i,
  /\bCookie\s*:\s*\S+/i,
  /(?:^|\n)\s*[A-Z][A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)\s*=\s*\S+/,
];

export function assertSafeContent(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (patterns.some((pattern) => pattern.test(text))) {
    throw new CompassError("sensitive_content", "内容疑似包含敏感凭据，未写入罗盘。");
  }
}
