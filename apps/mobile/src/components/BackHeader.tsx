import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { space, touch } from '@/theme/layout';

import { Icon } from './Icon';
import { PressableScale } from './PressableScale';
import { TaraText } from './TaraText';

/** Freccia indietro e titolo, per le schermate del Profilo senza intestazione nativa. */
export function BackHeader({ title, testID }: { title: string; testID: string }) {
  const router = useRouter();
  return (
    <View style={styles.bar}>
      <PressableScale
        onPress={() => router.back()}
        accessibilityLabel="Indietro"
        testID={testID}
        style={styles.button}
      >
        <Icon name="chevronLeft" color="text" />
      </PressableScale>
      <TaraText variant="section" accessibilityRole="header">
        {title}
      </TaraText>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  button: {
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
