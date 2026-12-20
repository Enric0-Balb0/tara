import { type ComponentRef, type ReactNode, useRef, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';

/**
 * Schermata con campi di testo sotto un'intestazione nativa: con l'edge-to-edge di Android la
 * finestra non si ridimensiona per la tastiera, e KeyboardAvoidingView deve sapere a che altezza
 * comincia. Dentro va una ScrollView, che porta in vista il campo attivo.
 */
export function KeyboardScreen({ children }: { children: ReactNode }) {
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0);
  return (
    <View
      ref={frame}
      style={styles.fill}
      onLayout={() => frame.current?.measureInWindow((_x, y) => setTop(y))}
    >
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={styles.fill}>
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
