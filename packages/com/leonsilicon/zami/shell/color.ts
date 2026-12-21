// The page's colours (CSS ones), as the shell needs them.
import { processColor } from "react-native";

/** A colour as 0xAARRGGBB, or null if it isn't a plain one. */
export function argb(color: string): number | null {
  const value = processColor(color.trim());
  return typeof value === "number" ? value >>> 0 : null;
}

/** Whether a colour is light, so that what's on it is dark. */
export function isLight(color: string): boolean {
  const value = argb(color);
  if (value === null) return false;
  const [red, green, blue] = [16, 8, 0].map((shift) => (value >>> shift) & 0xff);
  return 0.299 * red! + 0.587 * green! + 0.114 * blue! > 160;
}
