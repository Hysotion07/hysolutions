import React, { useMemo, useState } from 'react';
import type { AvatarConfig } from '../../types';
import { Icon } from '../ui/Icon';
import {
  ACCESSORY_OPTIONS,
  AVATAR_PRESETS,
  BACKGROUNDS,
  CLOTHING_COLORS,
  CLOTHING_STYLE_OPTIONS,
  EXPRESSION_OPTIONS,
  HAIR_COLORS,
  HAIR_STYLE_OPTIONS,
  normalizeAvatarConfig,
  randomizeAvatarConfig,
  SKIN_TONES,
} from './avatarConfig';
import { UserAvatar } from './UserAvatar';

type CategoryKey = 'presets' | 'look' | 'hair' | 'style' | 'accessories' | 'background';

const CATEGORIES: Array<{ key: CategoryKey; label: string; icon: string }> = [
  { key: 'presets', label: 'Presets', icon: 'auto_awesome' },
  { key: 'look', label: 'Face & Skin', icon: 'mood' },
  { key: 'hair', label: 'Hair', icon: 'content_cut' },
  { key: 'style', label: 'Clothing', icon: 'checkroom' },
  { key: 'accessories', label: 'Accessories', icon: 'eyeglasses' },
  { key: 'background', label: 'Backdrop', icon: 'palette' },
];

interface AvatarCreatorProps {
  initialConfig?: Partial<AvatarConfig> | null;
  saving?: boolean;
  onSave: (config: AvatarConfig) => Promise<void>;
  onCancel?: () => void;
}

export function AvatarCreator({ initialConfig, saving = false, onSave, onCancel }: AvatarCreatorProps) {
  const baseline = useMemo(() => normalizeAvatarConfig(initialConfig), [initialConfig]);
  const [draft, setDraft] = useState<AvatarConfig>(baseline);
  const [category, setCategory] = useState<CategoryKey>('presets');

  const hasChanges = JSON.stringify(draft) !== JSON.stringify(baseline);

  const update = <K extends keyof AvatarConfig>(key: K, value: AvatarConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="avatar-creator-grid">
      {/* Live Preview Panel */}
      <div className="card avatar-preview-card">
        <div className="flex items-center justify-between mb-4">
          <span className="chip chip-primary">Live Preview</span>
          <div className="flex gap-2">
            <button
              type="button"
              className={`tab-pill ${draft.style === '3d' ? 'active' : ''}`}
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onClick={() => update('style', '3d')}
            >
              3D Soft
            </button>
            <button
              type="button"
              className={`tab-pill ${draft.style === '2d' ? 'active' : ''}`}
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onClick={() => update('style', '2d')}
            >
              2D Flat
            </button>
          </div>
        </div>

        <div className="avatar-preview-stage">
          <UserAvatar config={draft} size={184} name="Live avatar preview" />
        </div>

        <div className="flex items-center justify-center gap-4 mt-4 mb-5">
          <div className="flex-col items-center gap-1" style={{ alignItems: 'center' }}>
            <UserAvatar config={draft} size={52} name="Dashboard size preview" />
            <span className="text-xs text-muted">Profile</span>
          </div>
          <div className="flex-col items-center gap-1" style={{ alignItems: 'center' }}>
            <UserAvatar config={draft} size={36} name="Header size preview" />
            <span className="text-xs text-muted">Header</span>
          </div>
        </div>

        <div className="flex gap-2 wrap justify-center mb-4">
          <button
            type="button"
            className="btn btn-outlined btn-sm"
            onClick={() => setDraft((prev) => randomizeAvatarConfig(prev))}
          >
            <Icon name="shuffle" size={16} />
            Randomize
          </button>
          <button
            type="button"
            className="btn btn-outlined btn-sm"
            onClick={() => setDraft(baseline)}
            disabled={!hasChanges}
          >
            <Icon name="restart_alt" size={16} />
            Reset
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-filled w-full"
            disabled={saving || !hasChanges}
            onClick={() => void onSave(draft)}
          >
            <Icon name="save" size={18} />
            {saving ? 'Saving...' : 'Save Avatar'}
          </button>
          {onCancel && (
            <button type="button" className="btn btn-outlined" disabled={saving} onClick={() => {
              setDraft(baseline);
              onCancel();
            }}>
              Cancel
            </button>
          )}
        </div>
        {!hasChanges && (
          <p className="text-xs text-muted mt-3 mb-0" style={{ textAlign: 'center' }}>
            Customize any trait or pick a preset, then save.
          </p>
        )}
      </div>

      {/* Categorized Options Panel */}
      <div className="card">
        <div className="tabs-bar" role="tablist" aria-label="Avatar customization categories">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.key}
              type="button"
              role="tab"
              aria-selected={category === cat.key}
              className={`tab-pill flex items-center gap-2 ${category === cat.key ? 'active' : ''}`}
              onClick={() => setCategory(cat.key)}
            >
              <Icon name={cat.icon} size={17} />
              <span>{cat.label}</span>
            </button>
          ))}
        </div>

        {category === 'presets' && (
          <div>
            <h3 style={{ fontSize: '1.05rem' }}>Curated Illustrated Presets</h3>
            <p className="text-sm text-muted">Start from a studio preset and fine-tune every detail.</p>
            <div className="avatar-preset-grid">
              {AVATAR_PRESETS.map((preset) => {
                const selected = draft.preset === preset.id && draft.hair_style === preset.config.hair_style && draft.background === preset.config.background;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`avatar-option-tile ${selected ? 'selected' : ''}`}
                    onClick={() => setDraft({ ...preset.config })}
                  >
                    <UserAvatar config={preset.config} size={64} name={preset.label} />
                    <span className="text-xs font-semibold">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {category === 'look' && (
          <div className="flex-col gap-6">
            <div>
              <h3 style={{ fontSize: '1rem' }}>Skin Tone</h3>
              <div className="avatar-swatch-row">
                {(Object.keys(SKIN_TONES) as AvatarConfig['skin_tone'][]).map((key) => {
                  const tone = SKIN_TONES[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`avatar-swatch ${draft.skin_tone === key ? 'selected' : ''}`}
                      onClick={() => update('skin_tone', key)}
                      aria-label={tone.label}
                      title={tone.label}
                    >
                      <span style={{ background: tone.base }} />
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 style={{ fontSize: '1rem' }}>Facial Expression</h3>
              <div className="avatar-pill-grid">
                {EXPRESSION_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`avatar-choice-btn ${draft.expression === opt.value ? 'selected' : ''}`}
                    onClick={() => update('expression', opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {category === 'hair' && (
          <div className="flex-col gap-6">
            <div>
              <h3 style={{ fontSize: '1rem' }}>Hairstyle</h3>
              <div className="avatar-pill-grid">
                {HAIR_STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`avatar-choice-btn ${draft.hair_style === opt.value ? 'selected' : ''}`}
                    onClick={() => update('hair_style', opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 style={{ fontSize: '1rem' }}>Hair Color</h3>
              <div className="avatar-swatch-row">
                {(Object.keys(HAIR_COLORS) as AvatarConfig['hair_color'][]).map((key) => {
                  const clr = HAIR_COLORS[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`avatar-swatch ${draft.hair_color === key ? 'selected' : ''}`}
                      onClick={() => update('hair_color', key)}
                      aria-label={clr.label}
                      title={clr.label}
                    >
                      <span style={{ background: clr.base }} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {category === 'style' && (
          <div className="flex-col gap-6">
            <div>
              <h3 style={{ fontSize: '1rem' }}>Clothing Style</h3>
              <div className="avatar-pill-grid">
                {CLOTHING_STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`avatar-choice-btn ${draft.clothing_style === opt.value ? 'selected' : ''}`}
                    onClick={() => update('clothing_style', opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 style={{ fontSize: '1rem' }}>Clothing Color</h3>
              <div className="avatar-swatch-row">
                {(Object.keys(CLOTHING_COLORS) as AvatarConfig['clothing_color'][]).map((key) => {
                  const clr = CLOTHING_COLORS[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`avatar-swatch ${draft.clothing_color === key ? 'selected' : ''}`}
                      onClick={() => update('clothing_color', key)}
                      aria-label={clr.label}
                      title={clr.label}
                    >
                      <span style={{ background: clr.base }} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {category === 'accessories' && (
          <div>
            <h3 style={{ fontSize: '1rem' }}>Accessories</h3>
            <p className="text-sm text-muted">Choose optional eyewear, headwear, or studio gear.</p>
            <div className="avatar-pill-grid">
              {ACCESSORY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`avatar-choice-btn ${draft.accessory === opt.value ? 'selected' : ''}`}
                  onClick={() => update('accessory', opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {category === 'background' && (
          <div>
            <h3 style={{ fontSize: '1rem' }}>Background Colors &amp; Gradients</h3>
            <div className="avatar-preset-grid">
              {(Object.keys(BACKGROUNDS) as AvatarConfig['background'][]).map((key) => {
                const bg = BACKGROUNDS[key];
                return (
                  <button
                    key={key}
                    type="button"
                    className={`avatar-option-tile ${draft.background === key ? 'selected' : ''}`}
                    onClick={() => update('background', key)}
                  >
                    <span
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: '50%',
                        background: `linear-gradient(135deg, ${bg.from}, ${bg.to})`,
                        border: '1px solid var(--md-outline-variant)',
                        display: 'block',
                      }}
                    />
                    <span className="text-xs font-medium">{bg.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
