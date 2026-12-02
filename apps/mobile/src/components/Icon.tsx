/** Значки (линейные, как в прототипе). */
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors } from '@/theme';

export type IconName =
  | 'flame'
  | 'heart'
  | 'heartFilled'
  | 'bag'
  | 'chat'
  | 'user'
  | 'search'
  | 'sliders'
  | 'back'
  | 'chevron'
  | 'check'
  | 'clock'
  | 'shield'
  | 'star'
  | 'plane'
  | 'send'
  | 'paperclip'
  | 'close'
  | 'minus'
  | 'plus'
  | 'hotel'
  | 'file'
  | 'location';

export function Icon({ name, size = 24, color = colors.text, strokeWidth = 1.8 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const p = { stroke: color, strokeWidth, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {name === 'flame' && <Path {...p} d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.4 1.2-4 2.5-5 .2 1.6 1 2.6 2 3 0-3 .5-5.5.5-8Z" />}
      {name === 'heart' && <Path {...p} d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />}
      {name === 'heartFilled' && <Path {...p} fill={color} d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />}
      {name === 'bag' && (
        <>
          <Rect {...p} x={4} y={7} width={16} height={13} rx={2.5} />
          <Path {...p} d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
        </>
      )}
      {name === 'chat' && <Path {...p} d="M5 18.5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8.5L5 18.5Z" />}
      {name === 'user' && (
        <>
          <Circle {...p} cx={12} cy={8.5} r={3.5} />
          <Path {...p} d="M5 20c.8-3.5 3.5-5.5 7-5.5s6.2 2 7 5.5" />
        </>
      )}
      {name === 'search' && (
        <>
          <Circle {...p} cx={11} cy={11} r={6} />
          <Path {...p} d="m20 20-4.5-4.5" />
        </>
      )}
      {name === 'sliders' && <Path {...p} d="M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4" />}
      {name === 'back' && <Path {...p} d="M15 5l-7 7 7 7" />}
      {name === 'chevron' && <Path {...p} d="M9 5l7 7-7 7" />}
      {name === 'check' && <Path {...p} d="M5 12.5l4.5 4.5L19 7.5" />}
      {name === 'clock' && (
        <>
          <Circle {...p} cx={12} cy={12} r={8} />
          <Path {...p} d="M12 8v4.5l3 2" />
        </>
      )}
      {name === 'shield' && (
        <>
          <Path {...p} d="M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6l-7-2.5Z" />
          <Path {...p} d="m9 12 2 2 4-4" />
        </>
      )}
      {name === 'star' && <Path {...p} d="m12 4 2.4 5 5.4.7-4 3.7 1 5.4L12 16.2 7.2 18.8l1-5.4-4-3.7 5.4-.7L12 4Z" />}
      {name === 'plane' && <Path {...p} d="M10.5 13.5 4 11l1.5-1.5 7 1L17 6c.8-.8 2.2-.8 3 0s.8 2.2 0 3l-4.5 4.5 1 7L15 22l-2.5-6.5L9 19v2.5L7.5 23 6 18l-5-1.5L2.5 15H5l3.5-3.5" />}
      {name === 'send' && <Path {...p} d="M4 12 20 4l-6 16-2.5-6.5L4 12Z" />}
      {name === 'paperclip' && <Path {...p} d="m19 11-7.5 7.5a4.6 4.6 0 0 1-6.5-6.5L12.5 4.5a3 3 0 0 1 4.3 4.3L9.5 16a1.5 1.5 0 0 1-2.1-2.1l6.6-6.6" />}
      {name === 'close' && <Path {...p} d="M6 6l12 12M18 6 6 18" />}
      {name === 'minus' && <Path {...p} d="M6 12h12" />}
      {name === 'plus' && <Path {...p} d="M12 6v12M6 12h12" />}
      {name === 'hotel' && (
        <>
          <Path {...p} d="M3 20V9l9-5 9 5v11" />
          <Path {...p} d="M9 20v-5h6v5M8 11h.01M12 11h.01M16 11h.01" />
        </>
      )}
      {name === 'file' && (
        <>
          <Path {...p} d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
          <Path {...p} d="M14 3v5h5" />
        </>
      )}
      {name === 'location' && (
        <>
          <Path {...p} d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11Z" />
          <Circle {...p} cx={12} cy={10} r={2.3} />
        </>
      )}
    </Svg>
  );
}
