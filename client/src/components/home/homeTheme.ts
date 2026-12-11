/**
 * Shared design tokens and geometry for the redesigned Home panel.
 * Kept in its own module so the card and artwork never import each other.
 */

export const HOME_COLORS = {
  coral: '#F36380',
  cream: '#FDFCE9',
  creamMuted: '#EDE9CF',
  amber: '#FBB036',
  amberSoft: 'rgba(251, 176, 54, 0.28)',
  teal: '#429386',
  deepTeal: '#1D5B52',
  ink: '#1A1206',
  inkMuted: '#5A5140',
  white: '#FFFFFF',
  trackDotted: 'rgba(253, 252, 232, 0.55)',
  frosted: 'rgba(253, 252, 232, 0.18)',
  frostedStrong: 'rgba(253, 252, 232, 0.32)',
  surround: '#B9B5AB',
};

export type CardStatus = 'loading' | 'error' | 'empty' | 'ready';
export type CardActionMode = 'sprint' | 'review-path' | 'view-path' | 'none';

export interface GaugeGeometry {
  trackPath: string;
  progressPath: string | null;
  tipX: number;
  tipY: number;
}

/**
 * Builds a top-half semicircular arc. Coordinates are in the artwork viewBox
 * (0 0 360 390) so the same fraction drives both the summary and the gauge.
 */
export function buildGaugeGeometry(
  fraction: number,
  cx = 180,
  cy = 245,
  radius = 130
): GaugeGeometry {
  const startX = cx - radius;
  const startY = cy;
  const endX = cx + radius;
  const endY = cy;
  const trackPath = `M ${startX} ${startY} A ${radius} ${radius} 0 0 1 ${endX} ${endY}`;

  if (fraction <= 0) {
    return { trackPath, progressPath: null, tipX: startX, tipY: startY };
  }

  const theta = Math.PI * (1 - fraction);
  const tipX = Number((cx + radius * Math.cos(theta)).toFixed(2));
  const tipY = Number((cy - radius * Math.sin(theta)).toFixed(2));
  const progressPath =
    fraction >= 1
      ? trackPath
      : `M ${startX} ${startY} A ${radius} ${radius} 0 0 1 ${tipX} ${tipY}`;

  return { trackPath, progressPath, tipX, tipY };
}
