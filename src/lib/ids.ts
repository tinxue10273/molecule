import { randomBytes } from "node:crypto";

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("base64url")}`;
}

export function newVisitorId(): string {
  return randomBytes(24).toString("base64url");
}

export function newShareToken(): string {
  return randomBytes(18).toString("base64url");
}
