import * as ImagePicker from "expo-image-picker";
import { Alert, Linking } from "react-native";

/**
 * Asks to use the camera; false after explaining how to turn it on.
 *
 * Only the camera needs permission. The photo library runs outside the app
 * and hands over just the photo that's picked, so asking for the whole
 * library only gave people a way to say no and get stuck.
 */
export async function requestCamera(): Promise<boolean> {
  const { status, canAskAgain } =
    await ImagePicker.requestCameraPermissionsAsync();
  if (status === "granted") return true;
  Alert.alert(
    "Allow camera access",
    "Turn on Camera for BackChannel in Settings to take a photo, or choose one from your library.",
    canAskAgain
      ? undefined
      : [
          { text: "Not now", style: "cancel" },
          {
            text: "Open Settings",
            onPress: () => {
              Linking.openSettings().catch(() => {});
            },
          },
        ],
  );
  return false;
}
