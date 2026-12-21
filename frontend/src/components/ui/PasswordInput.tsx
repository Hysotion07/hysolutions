import React, { useState } from 'react';
import { Icon } from './Icon';

export function evaluatePasswordStrength(password: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  tone: '' | 'weak' | 'fair' | 'good' | 'strong';
} {
  if (!password) return { score: 0, label: '', tone: '' };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-zA-Z]/.test(password) && /\d/.test(password)) score += 1;
  if (/[^a-zA-Z0-9]/.test(password)) score += 1;
  const clamped = Math.min(4, Math.max(1, score)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, { label: string; tone: 'weak' | 'fair' | 'good' | 'strong' }> = {
    1: { label: 'Weak', tone: 'weak' },
    2: { label: 'Fair', tone: 'fair' },
    3: { label: 'Good', tone: 'good' },
    4: { label: 'Strong', tone: 'strong' },
  };
  return { score: clamped, ...labels[clamped] };
}

interface PasswordInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  required?: boolean;
  disabled?: boolean;
  minLength?: number;
  placeholder?: string;
  showStrength?: boolean;
}

export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  required,
  disabled,
  minLength,
  placeholder,
  showStrength = false,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const strength = showStrength ? evaluatePasswordStrength(value) : null;

  return (
    <div>
      <div className="input-group">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required={required}
          disabled={disabled}
          minLength={minLength}
          placeholder={placeholder}
          className="input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="input-suffix-btn"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          disabled={disabled}
          onClick={() => setVisible((prev) => !prev)}
        >
          <Icon name={visible ? 'visibility_off' : 'visibility'} size={19} />
        </button>
      </div>
      {strength && strength.score > 0 && (
        <div>
          <div className="pw-strength-bars" aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <div
                key={step}
                className={`pw-strength-bar ${step <= strength.score ? strength.tone : ''}`}
              />
            ))}
          </div>
          <span className="field-hint">Password strength: <strong>{strength.label}</strong></span>
        </div>
      )}
    </div>
  );
}
