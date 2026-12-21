import type { AvatarConfig } from '../../types';

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  preset: 'classic_navy',
  style: '3d',
  skin_tone: 'medium',
  hair_style: 'short',
  hair_color: 'black',
  expression: 'smile',
  clothing_style: 'blazer',
  clothing_color: 'navy',
  accessory: 'none',
  background: 'navy_glow',
};

export const SKIN_TONES: Record<AvatarConfig['skin_tone'], { label: string; base: string; shade: string; blush: string }> = {
  fair: { label: 'Fair', base: '#F9DFCE', shade: '#E5BEA8', blush: '#F2A89C' },
  light: { label: 'Light', base: '#F2CBB0', shade: '#D7A587', blush: '#E99B8E' },
  medium: { label: 'Medium', base: '#DDA782', shade: '#BE825E', blush: '#D67C6D' },
  tan: { label: 'Tan', base: '#C68860', shade: '#9E6440', blush: '#BA6656' },
  brown: { label: 'Brown', base: '#9B6544', shade: '#76462C', blush: '#93483A' },
  deep: { label: 'Deep', base: '#6D432C', shade: '#4D2C1B', blush: '#6E3228' },
};

export const HAIR_COLORS: Record<AvatarConfig['hair_color'], { label: string; base: string; hi: string; shade: string }> = {
  black: { label: 'Obsidian', base: '#1E2430', hi: '#3C465A', shade: '#10141C' },
  espresso: { label: 'Espresso', base: '#3B2820', hi: '#5C3F33', shade: '#231712' },
  chestnut: { label: 'Chestnut', base: '#6B422A', hi: '#946144', shade: '#482B1A' },
  auburn: { label: 'Auburn', base: '#8B3E2B', hi: '#B85C42', shade: '#5D2619' },
  blonde: { label: 'Honey', base: '#C8A15A', hi: '#E2C37E', shade: '#9C7838' },
  silver: { label: 'Silver', base: '#9BA5B4', hi: '#CBD3DE', shade: '#6E7888' },
  navy: { label: 'Navy Tint', base: '#1C355E', hi: '#355B96', shade: '#101F38' },
  violet: { label: 'Plum', base: '#4C336E', hi: '#73529E', shade: '#301E48' },
};

export const CLOTHING_COLORS: Record<AvatarConfig['clothing_color'], { label: string; base: string; shade: string; accent: string }> = {
  navy: { label: 'Navy', base: '#101C35', shade: '#091122', accent: '#2864B4' },
  royal: { label: 'Royal Blue', base: '#173B72', shade: '#0E264C', accent: '#6CA6EF' },
  slate: { label: 'Slate', base: '#475569', shade: '#2D3748', accent: '#94A3B8' },
  emerald: { label: 'Emerald', base: '#0F6259', shade: '#0A403A', accent: '#34D399' },
  burgundy: { label: 'Burgundy', base: '#6B2135', shade: '#451321', accent: '#E18DA3' },
  white: { label: 'Crisp White', base: '#EEF2F7', shade: '#CFD8E6', accent: '#173B72' },
  amber: { label: 'Warm Gold', base: '#9A6318', shade: '#6E440D', accent: '#FBBF24' },
  indigo: { label: 'Indigo', base: '#2D3A8C', shade: '#1D2660', accent: '#93C5FD' },
};

export const BACKGROUNDS: Record<AvatarConfig['background'], { label: string; from: string; to: string; kind: 'gradient' | 'solid' }> = {
  navy_glow: { label: 'Navy Glow', from: '#101C35', to: '#2864B4', kind: 'gradient' },
  royal_mist: { label: 'Royal Mist', from: '#173B72', to: '#5A90D6', kind: 'gradient' },
  ice_blue: { label: 'Ice Blue', from: '#E2ECFA', to: '#BBD2F3', kind: 'gradient' },
  slate_soft: { label: 'Soft Slate', from: '#EBF0F6', to: '#CBD5E3', kind: 'gradient' },
  emerald_breeze: { label: 'Sea Breeze', from: '#0F4C5C', to: '#2A9D8F', kind: 'gradient' },
  sunset_warm: { label: 'Warm Dawn', from: '#FDE8D7', to: '#F5B895', kind: 'gradient' },
  lavender_pop: { label: 'Mist Blue', from: '#DDE6F7', to: '#A6BCE6', kind: 'gradient' },
  charcoal_pro: { label: 'Charcoal', from: '#1F2937', to: '#4B5563', kind: 'gradient' },
  solid_navy: { label: 'Deep Navy', from: '#101C35', to: '#101C35', kind: 'solid' },
  solid_royal: { label: 'Royal Blue', from: '#173B72', to: '#173B72', kind: 'solid' },
  solid_ice: { label: 'Cloud Grey', from: '#F1F4F9', to: '#F1F4F9', kind: 'solid' },
  solid_white: { label: 'Pure White', from: '#FFFFFF', to: '#FFFFFF', kind: 'solid' },
};

export const HAIR_STYLE_OPTIONS: Array<{ value: AvatarConfig['hair_style']; label: string }> = [
  { value: 'short', label: 'Short' },
  { value: 'fade', label: 'Fade' },
  { value: 'side_part', label: 'Side Part' },
  { value: 'wavy', label: 'Wavy' },
  { value: 'curly', label: 'Curly' },
  { value: 'long', label: 'Long' },
  { value: 'bob', label: 'Bob' },
  { value: 'bun', label: 'Top Bun' },
  { value: 'ponytail', label: 'Ponytail' },
  { value: 'none', label: 'Minimal' },
];

export const EXPRESSION_OPTIONS: Array<{ value: AvatarConfig['expression']; label: string }> = [
  { value: 'smile', label: 'Smile' },
  { value: 'grin', label: 'Bright' },
  { value: 'calm', label: 'Calm' },
  { value: 'confident', label: 'Confident' },
  { value: 'wink', label: 'Wink' },
  { value: 'curious', label: 'Curious' },
];

export const CLOTHING_STYLE_OPTIONS: Array<{ value: AvatarConfig['clothing_style']; label: string }> = [
  { value: 'blazer', label: 'Blazer' },
  { value: 'collar_shirt', label: 'Shirt' },
  { value: 'sweater', label: 'Sweater' },
  { value: 'hoodie', label: 'Hoodie' },
  { value: 'tshirt', label: 'Crew Tee' },
  { value: 'kurta', label: 'Kurta' },
];

export const ACCESSORY_OPTIONS: Array<{ value: AvatarConfig['accessory']; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'glasses', label: 'Classic' },
  { value: 'round_glasses', label: 'Round' },
  { value: 'sunglasses', label: 'Shades' },
  { value: 'headphones', label: 'Headphones' },
  { value: 'earrings', label: 'Earrings' },
  { value: 'cap', label: 'Cap' },
];

export const AVATAR_PRESETS: Array<{ id: AvatarConfig['preset']; label: string; config: AvatarConfig }> = [
  {
    id: 'classic_navy',
    label: 'Classic Navy',
    config: {
      preset: 'classic_navy',
      style: '3d',
      skin_tone: 'medium',
      hair_style: 'side_part',
      hair_color: 'black',
      expression: 'smile',
      clothing_style: 'blazer',
      clothing_color: 'navy',
      accessory: 'none',
      background: 'navy_glow',
    },
  },
  {
    id: 'studio_creator',
    label: 'Studio Creator',
    config: {
      preset: 'studio_creator',
      style: '3d',
      skin_tone: 'light',
      hair_style: 'bob',
      hair_color: 'espresso',
      expression: 'grin',
      clothing_style: 'sweater',
      clothing_color: 'royal',
      accessory: 'round_glasses',
      background: 'ice_blue',
    },
  },
  {
    id: 'tech_builder',
    label: 'Tech Builder',
    config: {
      preset: 'tech_builder',
      style: '3d',
      skin_tone: 'tan',
      hair_style: 'fade',
      hair_color: 'black',
      expression: 'confident',
      clothing_style: 'hoodie',
      clothing_color: 'slate',
      accessory: 'headphones',
      background: 'royal_mist',
    },
  },
  {
    id: 'creative_spark',
    label: 'Creative Spark',
    config: {
      preset: 'creative_spark',
      style: '2d',
      skin_tone: 'fair',
      hair_style: 'wavy',
      hair_color: 'auburn',
      expression: 'wink',
      clothing_style: 'tshirt',
      clothing_color: 'white',
      accessory: 'earrings',
      background: 'sunset_warm',
    },
  },
  {
    id: 'minimal_pro',
    label: 'Minimal Pro',
    config: {
      preset: 'minimal_pro',
      style: '2d',
      skin_tone: 'brown',
      hair_style: 'short',
      hair_color: 'espresso',
      expression: 'calm',
      clothing_style: 'collar_shirt',
      clothing_color: 'white',
      accessory: 'glasses',
      background: 'slate_soft',
    },
  },
  {
    id: 'warm_mentor',
    label: 'Warm Mentor',
    config: {
      preset: 'warm_mentor',
      style: '3d',
      skin_tone: 'deep',
      hair_style: 'curly',
      hair_color: 'black',
      expression: 'smile',
      clothing_style: 'kurta',
      clothing_color: 'emerald',
      accessory: 'earrings',
      background: 'emerald_breeze',
    },
  },
  {
    id: 'bold_designer',
    label: 'Bold Designer',
    config: {
      preset: 'bold_designer',
      style: '3d',
      skin_tone: 'light',
      hair_style: 'bun',
      hair_color: 'chestnut',
      expression: 'curious',
      clothing_style: 'blazer',
      clothing_color: 'burgundy',
      accessory: 'sunglasses',
      background: 'lavender_pop',
    },
  },
  {
    id: 'calm_strategist',
    label: 'Strategist',
    config: {
      preset: 'calm_strategist',
      style: '2d',
      skin_tone: 'tan',
      hair_style: 'ponytail',
      hair_color: 'silver',
      expression: 'confident',
      clothing_style: 'blazer',
      clothing_color: 'navy',
      accessory: 'glasses',
      background: 'charcoal_pro',
    },
  },
];

export function normalizeAvatarConfig(raw?: Partial<AvatarConfig> | null): AvatarConfig {
  return { ...DEFAULT_AVATAR_CONFIG, ...(raw || {}) };
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function randomizeAvatarConfig(current: AvatarConfig): AvatarConfig {
  const skinKeys = Object.keys(SKIN_TONES) as AvatarConfig['skin_tone'][];
  const hairKeys = HAIR_STYLE_OPTIONS.map((o) => o.value);
  const hairColors = Object.keys(HAIR_COLORS) as AvatarConfig['hair_color'][];
  const expressions = EXPRESSION_OPTIONS.map((o) => o.value);
  const clothes = CLOTHING_STYLE_OPTIONS.map((o) => o.value);
  const clothColors = Object.keys(CLOTHING_COLORS) as AvatarConfig['clothing_color'][];
  const accessories = ACCESSORY_OPTIONS.map((o) => o.value);
  const bgs = Object.keys(BACKGROUNDS) as AvatarConfig['background'][];

  return {
    preset: current.preset,
    style: pickRandom(['2d', '3d'] as const),
    skin_tone: pickRandom(skinKeys),
    hair_style: pickRandom(hairKeys),
    hair_color: pickRandom(hairColors),
    expression: pickRandom(expressions),
    clothing_style: pickRandom(clothes),
    clothing_color: pickRandom(clothColors),
    accessory: pickRandom(accessories),
    background: pickRandom(bgs),
  };
}
