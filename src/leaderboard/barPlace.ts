export interface BarRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Where the nickname bar should sit while the consent box is open.
 * A bottom-left compact box (short viewports) leaves the bar beside it.
 * A centered box leaves the bar just above it. `null` restores the stylesheet.
 */
export function nicknameBarShift(
  host: BarRect,
  consent: BarRect | null,
): { left: number; width: number } | { bottom: number } | null {
  if (!consent || consent.right - consent.left < 1 || consent.bottom - consent.top < 1) return null;
  const gap = 8;
  const compact = consent.left - host.left < (host.right - host.left) * 0.2;
  const beside = host.right - consent.right - gap - 8;
  if (compact && beside >= 220) {
    return { left: consent.right - host.left + gap, width: beside };
  }
  return { bottom: host.bottom - consent.top + gap };
}
