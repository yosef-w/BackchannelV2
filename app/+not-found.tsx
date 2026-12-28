// A link to a page this version doesn't have. Without this file the router
// shows its own developer page ("Unmatched Route", with a site map).

import { LogoHeader } from "@/components/brand/LogoHeader";
import { ScreenContainer } from "@/components/ui/ScreenContainer";
import { Colors, Fonts, Type } from "@/constants/theme";
import { useRouter } from "expo-router";
import React from "react";
import {
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

export default function NotFoundRoute() {
  const router = useRouter();
  return (
    <View style={styles.container}>
      <LogoHeader />
      <SafeAreaView style={styles.container}>
        <ScreenContainer variant="form" style={styles.content}>
          <Text style={styles.title}>We can&apos;t open that link</Text>
          <Text style={styles.body}>
            The page may have moved, or the link may be incomplete.
          </Text>
          <TouchableOpacity
            style={styles.button}
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/")
            }
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>Back to app</Text>
          </TouchableOpacity>
        </ScreenContainer>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  title: { ...Type.title, color: Colors.ink, textAlign: "center" },
  body: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.body,
    textAlign: "center",
    marginTop: 10,
    marginBottom: 28,
  },
  button: {
    backgroundColor: Colors.ink,
    borderRadius: 27,
    paddingVertical: 16,
    paddingHorizontal: 36,
  },
  buttonText: { color: Colors.paper, fontSize: 16, fontFamily: Fonts.sansBold },
});
