import React from 'react';
import type { UniverseNodeKind } from '../data/universeLayout';

/**
 * Crisp inline SVG glyphs mirroring both 3D geometries and 2D representations
 * so users immediately recognize every entity type in either mode.
 */
export const EntityShapeGlyph: React.FC<{
  kind: UniverseNodeKind;
  color?: string;
  size?: number;
}> = ({ kind, color = 'currentColor', size = 13 }) => {
  switch (kind) {
    case 'funder':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <polygon
            points="8,1 14,8 8,15 2,8"
            fill={color}
            fillOpacity={0.88}
            stroke="#ffffff"
            strokeOpacity={0.5}
            strokeWidth={0.8}
          />
          <line x1="2" y1="8" x2="14" y2="8" stroke="#ffffff" strokeOpacity={0.38} strokeWidth={0.7} />
        </svg>
      );
    case 'scientist':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="3.3" r="2.2" fill={color} />
          <path
            d="M4.2 6.9C4.2 6.1 5 5.7 8 5.7C11 5.7 11.8 6.1 11.8 6.9V9.8H10.3V14.5H8.5V10.6H7.5V14.5H5.7V9.8H4.2V6.9Z"
            fill={color}
          />
        </svg>
      );
    case 'institution':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect
            x="2.6"
            y="2.6"
            width="10.8"
            height="10.8"
            rx="0.9"
            fill={color}
            fillOpacity={0.88}
            stroke="#ffffff"
            strokeOpacity={0.4}
            strokeWidth={0.8}
          />
        </svg>
      );
    case 'project':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" fill={color} />
        </svg>
      );
    case 'opportunity':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="5.1" stroke={color} strokeWidth="2.4" />
        </svg>
      );
    case 'publication':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="4" fill="#E2E8F0" />
        </svg>
      );
    case 'question':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <polygon
            points="8,1.5 14,5 14,11 8,14.5 2,11 2,5"
            stroke="#67E8F9"
            strokeWidth="1.2"
            fill="none"
          />
        </svg>
      );
  }
};
