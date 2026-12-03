// Places in a video, as people write them: 1:05 or 1:02:30.

export const toSeconds = (s: string): number | null => {
  const parts = s.trim().split(":").map(Number);
  if (!s.trim() || parts.length > 3 || parts.some((p) => !Number.isInteger(p) || p < 0)) return null;
  return Math.min(86_400, parts.reduce((total, p) => total * 60 + p, 0));
};
export const toClock = (s: number | null) => {
  if (s === null) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};
