import { Alert } from "react-native";

/** Ask before throwing away edits; nothing edited closes without a word. */
export function confirmDiscard(edited: boolean, title: string, onDiscard: () => void): void {
  if (!edited) {
    onDiscard();
    return;
  }
  Alert.alert(title, "What you've changed won't be saved.", [
    { text: "Keep editing", style: "cancel" },
    { text: "Discard", style: "destructive", onPress: onDiscard },
  ]);
}
