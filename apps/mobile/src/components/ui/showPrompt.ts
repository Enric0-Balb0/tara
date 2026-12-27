import { Alert } from 'react-native';

import type { Prompt, PromptAction } from '@/domain/privacyPrompts';

/** Mostra una conferma di `privacyPrompts` con un Alert; ogni pulsante chiama la sua azione. */
export function showPrompt(
  prompt: Prompt,
  actions: Partial<Record<PromptAction, () => void>>,
): void {
  Alert.alert(
    prompt.title,
    prompt.message,
    prompt.buttons.map(({ text, style, action }) => ({ text, style, onPress: actions[action] })),
  );
}
