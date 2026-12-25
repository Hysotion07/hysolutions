import React from 'react';
import { availableIcons } from '../../data/availableIcons';

interface IconProps {
  name: string;
  size?: number;
  className?: string;
  filled?: boolean;
  label?: string;
}

export function Icon({ name, size = 20, className = '', filled = false, label }: IconProps) {
  return (
    <span
      className={`material-symbols-rounded ${className}`}
      style={{
        fontSize: `${size}px`,
        fontVariationSettings: `'FILL' ${filled ? 1 : 0}`,
      }}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      {availableIcons.has(name) ? name : 'apps'}
    </span>
  );
}
