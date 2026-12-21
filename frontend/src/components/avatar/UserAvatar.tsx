import React, { useId } from 'react';
import type { AvatarConfig } from '../../types';
import {
  BACKGROUNDS,
  CLOTHING_COLORS,
  HAIR_COLORS,
  normalizeAvatarConfig,
  SKIN_TONES,
} from './avatarConfig';

interface UserAvatarProps {
  config?: Partial<AvatarConfig> | null;
  size?: number;
  name?: string;
  className?: string;
}

export function UserAvatar({ config, size = 40, name = 'User avatar', className = '' }: UserAvatarProps) {
  const uid = useId().replace(/:/g, '');
  const c = normalizeAvatarConfig(config);
  const skin = SKIN_TONES[c.skin_tone] || SKIN_TONES.medium;
  const hair = HAIR_COLORS[c.hair_color] || HAIR_COLORS.black;
  const cloth = CLOTHING_COLORS[c.clothing_color] || CLOTHING_COLORS.navy;
  const bg = BACKGROUNDS[c.background] || BACKGROUNDS.navy_glow;
  const is3D = c.style === '3d';

  const bgGradId = `bg-${uid}`;
  const skinGradId = `skin-${uid}`;
  const clothGradId = `cloth-${uid}`;
  const hairGradId = `hair-${uid}`;
  const clipId = `clip-${uid}`;

  const skinFill = is3D ? `url(#${skinGradId})` : skin.base;
  const clothFill = is3D ? `url(#${clothGradId})` : cloth.base;
  const hairFill = is3D ? `url(#${hairGradId})` : hair.base;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={name}
      className={className}
      style={{
        display: 'block',
        flexShrink: 0,
        borderRadius: '50%',
      }}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="60" cy="60" r="60" />
        </clipPath>
        <linearGradient id={bgGradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={bg.from} />
          <stop offset="100%" stopColor={bg.to} />
        </linearGradient>
        <radialGradient id={skinGradId} cx="38%" cy="32%" r="72%">
          <stop offset="0%" stopColor={skin.base} />
          <stop offset="100%" stopColor={skin.shade} />
        </radialGradient>
        <linearGradient id={clothGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={cloth.base} />
          <stop offset="100%" stopColor={cloth.shade} />
        </linearGradient>
        <linearGradient id={hairGradId} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor={hair.hi} />
          <stop offset="55%" stopColor={hair.base} />
          <stop offset="100%" stopColor={hair.shade} />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        {/* Background */}
        <rect width="120" height="120" fill={`url(#${bgGradId})`} />
        {is3D && (
          <>
            <circle cx="28" cy="24" r="34" fill="#ffffff" opacity="0.1" />
            <circle cx="96" cy="100" r="40" fill="#000000" opacity="0.08" />
          </>
        )}

        {/* Back hair layers (long / ponytail / bun) */}
        {c.hair_style === 'long' && (
          <path d="M29 52 C26 78, 25 95, 34 108 L86 108 C95 95, 94 78, 91 52 Z" fill={hair.shade} />
        )}
        {c.hair_style === 'bob' && (
          <path d="M28 50 C26 68, 29 82, 37 86 L83 86 C91 82, 94 68, 92 50 Z" fill={hair.shade} />
        )}
        {c.hair_style === 'ponytail' && (
          <>
            <path d="M84 44 C102 48, 108 70, 96 88 C92 78, 90 66, 82 54 Z" fill={hairFill} />
            <ellipse cx="86" cy="48" rx="5" ry="7" fill={cloth.accent} />
          </>
        )}
        {c.hair_style === 'bun' && <circle cx="60" cy="22" r="14" fill={hairFill} />}

        {/* Torso / Clothing */}
        <path d="M18 124 C20 94, 38 84, 60 84 C82 84, 100 94, 102 124 Z" fill={clothFill} />
        {c.clothing_style === 'blazer' && (
          <>
            <path d="M46 86 L60 118 L74 86 Z" fill="#FFFFFF" />
            <path d="M45 86 L55 110 L41 102 Z" fill={cloth.accent} opacity="0.92" />
            <path d="M75 86 L65 110 L79 102 Z" fill={cloth.accent} opacity="0.92" />
            <path d="M60 95 L57 108 L60 118 L63 108 Z" fill={cloth.accent} />
          </>
        )}
        {c.clothing_style === 'collar_shirt' && (
          <>
            <path d="M47 85 L60 98 L73 85 L68 82 L60 91 L52 82 Z" fill="#FFFFFF" />
            <circle cx="60" cy="105" r="2" fill={cloth.accent} />
            <circle cx="60" cy="113" r="2" fill={cloth.accent} />
          </>
        )}
        {c.clothing_style === 'hoodie' && (
          <>
            <path d="M42 87 C46 98, 74 98, 78 87 L82 95 C72 106, 48 106, 38 95 Z" fill={cloth.shade} />
            <line x1="53" y1="98" x2="53" y2="116" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="67" y1="98" x2="67" y2="116" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
          </>
        )}
        {c.clothing_style === 'sweater' && (
          <path d="M44 86 Q60 100 76 86" fill="none" stroke={cloth.accent} strokeWidth="5" strokeLinecap="round" />
        )}
        {c.clothing_style === 'tshirt' && (
          <path d="M45 86 Q60 98 75 86" fill="none" stroke={cloth.shade} strokeWidth="3.5" strokeLinecap="round" />
        )}
        {c.clothing_style === 'kurta' && (
          <>
            <path d="M48 85 L60 93 L72 85" fill="none" stroke={cloth.accent} strokeWidth="3" strokeLinecap="round" />
            <rect x="57" y="92" width="6" height="24" rx="2" fill={cloth.accent} opacity="0.88" />
            <circle cx="60" cy="99" r="1.4" fill="#FFFFFF" />
            <circle cx="60" cy="106" r="1.4" fill="#FFFFFF" />
          </>
        )}

        {/* Neck */}
        <rect x="51" y="72" width="18" height="20" rx="9" fill={skin.shade} />
        <rect x="51" y="72" width="18" height="14" rx="9" fill={skinFill} />

        {/* Ears */}
        <circle cx="32" cy="57" r="7" fill={skinFill} />
        <circle cx="88" cy="57" r="7" fill={skinFill} />
        {c.accessory === 'earrings' && (
          <>
            <circle cx="31" cy="64" r="3.2" fill="none" stroke="#FBBF24" strokeWidth="2.2" />
            <circle cx="89" cy="64" r="3.2" fill="none" stroke="#FBBF24" strokeWidth="2.2" />
          </>
        )}

        {/* Head */}
        <ellipse cx="60" cy="56" rx="27" ry="31" fill={skinFill} />
        {is3D && <ellipse cx="50" cy="44" rx="10" ry="12" fill="#FFFFFF" opacity="0.16" />}

        {/* Cheeks */}
        <ellipse cx="43" cy="64" rx="5.5" ry="3" fill={skin.blush} opacity="0.35" />
        <ellipse cx="77" cy="64" rx="5.5" ry="3" fill={skin.blush} opacity="0.35" />

        {/* Nose */}
        <path d="M60 55 Q62 61 59 63" fill="none" stroke={skin.shade} strokeWidth="2" strokeLinecap="round" />

        {/* Eyes & Eyebrows */}
        {c.expression === 'wink' ? (
          <>
            <circle cx="49" cy="55" r="3.3" fill="#141B29" />
            <circle cx="50" cy="54" r="1.1" fill="#FFFFFF" />
            <path d="M67 55 Q71 52 75 55" fill="none" stroke="#141B29" strokeWidth="2.6" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="49" cy="55" r="3.3" fill="#141B29" />
            <circle cx="71" cy="55" r="3.3" fill="#141B29" />
            <circle cx="50.1" cy="53.9" r="1.1" fill="#FFFFFF" />
            <circle cx="72.1" cy="53.9" r="1.1" fill="#FFFFFF" />
          </>
        )}

        {c.expression === 'curious' ? (
          <>
            <path d="M43 47 Q49 44 55 47" fill="none" stroke={hair.base} strokeWidth="2.4" strokeLinecap="round" />
            <path d="M65 44 Q71 40 77 45" fill="none" stroke={hair.base} strokeWidth="2.4" strokeLinecap="round" />
          </>
        ) : c.expression === 'confident' ? (
          <>
            <path d="M43 47 L55 49" fill="none" stroke={hair.base} strokeWidth="2.6" strokeLinecap="round" />
            <path d="M65 49 L77 47" fill="none" stroke={hair.base} strokeWidth="2.6" strokeLinecap="round" />
          </>
        ) : (
          <>
            <path d="M43 48 Q49 45 55 48" fill="none" stroke={hair.base} strokeWidth="2.4" strokeLinecap="round" />
            <path d="M65 48 Q71 45 77 48" fill="none" stroke={hair.base} strokeWidth="2.4" strokeLinecap="round" />
          </>
        )}

        {/* Mouth */}
        {c.expression === 'grin' && (
          <>
            <path d="M50 68 Q60 79 70 68 Z" fill="#FFFFFF" stroke="#7A3636" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M52 70.5 Q60 74.5 68 70.5" fill="none" stroke="#DDE4EE" strokeWidth="1" />
          </>
        )}
        {c.expression === 'smile' && (
          <path d="M51 69 Q60 76 69 69" fill="none" stroke="#6E3530" strokeWidth="2.6" strokeLinecap="round" />
        )}
        {c.expression === 'calm' && (
          <path d="M53 70 Q60 72.5 67 70" fill="none" stroke="#6E3530" strokeWidth="2.4" strokeLinecap="round" />
        )}
        {c.expression === 'wink' && (
          <path d="M52 69 Q60 75 68 68" fill="none" stroke="#6E3530" strokeWidth="2.5" strokeLinecap="round" />
        )}
        {c.expression === 'confident' && (
          <path d="M52 70 Q61 74 70 67" fill="none" stroke="#6E3530" strokeWidth="2.6" strokeLinecap="round" />
        )}
        {c.expression === 'curious' && (
          <ellipse cx="60" cy="71" rx="4.2" ry="3.4" fill="#6E3530" opacity="0.85" />
        )}

        {/* Top Hair */}
        {c.hair_style === 'short' && (
          <path d="M32 50 C31 28, 44 21, 60 21 C76 21, 89 28, 88 50 C84 37, 74 34, 60 34 C46 34, 36 37, 32 50 Z" fill={hairFill} />
        )}
        {c.hair_style === 'fade' && (
          <path d="M33 48 C34 25, 45 20, 60 20 C75 20, 86 25, 87 48 C84 40, 82 32, 60 31 C38 32, 36 40, 33 48 Z" fill={hairFill} />
        )}
        {c.hair_style === 'side_part' && (
          <path d="M31 50 C30 27, 45 20, 61 20 C77 20, 90 28, 89 50 C85 37, 74 35, 58 32 C49 30, 39 36, 31 50 Z" fill={hairFill} />
        )}
        {c.hair_style === 'wavy' && (
          <path d="M29 52 C28 28, 42 19, 60 20 C78 19, 92 28, 91 52 C85 37, 75 40, 66 34 C56 28, 47 41, 37 36 C33 38, 31 44, 29 52 Z" fill={hairFill} />
        )}
        {c.hair_style === 'curly' && (
          <g fill={hairFill}>
            <circle cx="40" cy="31" r="11" />
            <circle cx="53" cy="24" r="12" />
            <circle cx="67" cy="24" r="12" />
            <circle cx="80" cy="31" r="11" />
            <circle cx="33" cy="43" r="8" />
            <circle cx="87" cy="43" r="8" />
          </g>
        )}
        {(c.hair_style === 'long' || c.hair_style === 'bob') && (
          <path d="M28 56 C27 28, 42 20, 60 20 C78 20, 93 28, 92 56 C86 38, 76 34, 60 33 C44 34, 34 38, 28 56 Z" fill={hairFill} />
        )}
        {(c.hair_style === 'bun' || c.hair_style === 'ponytail') && (
          <path d="M32 52 C31 28, 44 23, 60 23 C76 23, 89 28, 88 52 C82 37, 71 33, 60 33 C49 33, 38 37, 32 52 Z" fill={hairFill} />
        )}
        {is3D && c.hair_style !== 'none' && (
          <path d="M44 29 Q60 24 76 30" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" opacity="0.18" />
        )}

        {/* Accessories */}
        {c.accessory === 'glasses' && (
          <g fill="none" stroke="#182236" strokeWidth="2.4">
            <rect x="40" y="49" width="17" height="12" rx="3" fill="#ffffff" fillOpacity="0.12" />
            <rect x="63" y="49" width="17" height="12" rx="3" fill="#ffffff" fillOpacity="0.12" />
            <line x1="57" y1="54" x2="63" y2="54" />
          </g>
        )}
        {c.accessory === 'round_glasses' && (
          <g fill="none" stroke="#1F2A44" strokeWidth="2.2">
            <circle cx="49" cy="55" r="8.5" fill="#ffffff" fillOpacity="0.14" />
            <circle cx="71" cy="55" r="8.5" fill="#ffffff" fillOpacity="0.14" />
            <line x1="57.5" y1="55" x2="62.5" y2="55" />
          </g>
        )}
        {c.accessory === 'sunglasses' && (
          <g>
            <rect x="39" y="49" width="19" height="12" rx="4" fill="#0F172A" />
            <rect x="62" y="49" width="19" height="12" rx="4" fill="#0F172A" />
            <line x1="58" y1="54" x2="62" y2="54" stroke="#0F172A" strokeWidth="2.6" />
            <line x1="42" y1="52" x2="47" y2="57" stroke="#FFFFFF" strokeWidth="1.5" opacity="0.35" strokeLinecap="round" />
            <line x1="65" y1="52" x2="70" y2="57" stroke="#FFFFFF" strokeWidth="1.5" opacity="0.35" strokeLinecap="round" />
          </g>
        )}
        {c.accessory === 'headphones' && (
          <g>
            <path d="M29 53 C28 19, 92 19, 91 53" fill="none" stroke="#173B72" strokeWidth="6" strokeLinecap="round" />
            <rect x="24" y="46" width="11" height="22" rx="5" fill="#101C35" />
            <rect x="85" y="46" width="11" height="22" rx="5" fill="#101C35" />
            <rect x="26.5" y="51" width="3" height="12" rx="1.5" fill="#6CA6EF" />
            <rect x="90.5" y="51" width="3" height="12" rx="1.5" fill="#6CA6EF" />
          </g>
        )}
        {c.accessory === 'cap' && (
          <g>
            <path d="M29 44 C30 22, 90 22, 91 44 Z" fill={cloth.base} />
            <rect x="25" y="40" width="70" height="8" rx="4" fill={cloth.shade} />
            <path d="M40 43 L98 46 Q99 49 90 50 L40 48 Z" fill={cloth.accent} />
          </g>
        )}
      </g>

      {/* Subtle crisp ring */}
      <circle cx="60" cy="60" r="59" fill="none" stroke="#FFFFFF" strokeOpacity={is3D ? '0.28' : '0.16'} strokeWidth="2" />
    </svg>
  );
}
