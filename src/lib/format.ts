const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function shanghaiParts(timestamp: number): {
  year: number;
  month: number;
  day: number;
  hour: string;
  minute: string;
} {
  const date = new Date(timestamp + SHANGHAI_OFFSET_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: String(date.getUTCHours()).padStart(2, "0"),
    minute: String(date.getUTCMinutes()).padStart(2, "0"),
  };
}

export function formatShortDate(timestamp: number): string {
  const parts = shanghaiParts(timestamp);
  return `${parts.month}月${parts.day}日`;
}

export function formatDateTime(timestamp: number): string {
  const parts = shanghaiParts(timestamp);
  return `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}`;
}

export function formatTime(timestamp: number): string {
  const parts = shanghaiParts(timestamp);
  return `${parts.hour}:${parts.minute}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
