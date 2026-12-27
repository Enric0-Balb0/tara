import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { Milestone } from '@/domain/achievements';
import { plateDrawing, plateMark } from '@/theme/plates';
import { DRAWING_GRID } from '@/theme/shapes';
import { useTheme } from '@/theme/useTheme';

const CENTER = DRAWING_GRID / 2;

interface Props {
  milestone: Milestone;
  reached: boolean;
  size: number;
}

/**
 * Disco dei traguardi (RF-163): pieno se raggiunto, contorno se è il prossimo. Decorativo: la
 * soglia e lo stato li dice il testo accanto.
 */
export function PlateMark({ milestone, reached, size }: Props) {
  const { colors } = useTheme();
  const drawing = plateDrawing(milestone);
  const outline = { stroke: colors[plateMark.nextColor], strokeWidth: plateMark.outline };
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox={`0 0 ${DRAWING_GRID} ${DRAWING_GRID}`}>
        {reached ? (
          <Path d={drawing.reached} fill={colors[plateMark.reachedColor]} fillRule="evenodd" />
        ) : (
          <>
            <Circle cx={CENTER} cy={CENTER} r={drawing.radius} fill="none" {...outline} />
            <Circle cx={CENTER} cy={CENTER} r={drawing.hole} fill="none" {...outline} />
          </>
        )}
      </Svg>
    </View>
  );
}
