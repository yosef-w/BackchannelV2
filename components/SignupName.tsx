import React, { useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { AndroidInputFix, Colors, Fonts, Type } from "@/constants/theme";
import { FIELD_LIMITS } from "@/lib/validation";
import { useAuthStore } from "@/stores/useAuthStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";

/** null until the person types in that field (or a draft brings it back). */
export interface TypedName {
  first: string | null;
  last: string | null;
}

/**
 * The name this sign-up will save. Apple gives a name only the first time
 * ever and Google may have no last name, so whatever neither the sign-in nor
 * the account already has is asked for on the questionnaire's first step.
 */
export function useSignupName(signup: {
  firstName?: string;
  lastName?: string;
}) {
  const [typed, setTyped] = useState<TypedName>({ first: null, last: null });
  const signedIn = useAuthStore((state) => state.isAuthenticated);
  const account = useUserProfileStore((state) => state.data.personal);
  // Signed out, the stored profile could still be someone else's.
  const knownFirst =
    signup.firstName?.trim() || (signedIn && account.firstName?.trim()) || "";
  const knownLast =
    signup.lastName?.trim() || (signedIn && account.lastName?.trim()) || "";
  const first = (typed.first ?? knownFirst).trim();
  const last = (typed.last ?? knownLast).trim();
  return {
    first,
    last,
    complete: !!first && !!last,
    typed,
    setTyped,
    // A field they've typed in stays, even once the account has the name.
    askFirst: !knownFirst || typed.first !== null,
    askLast: !knownLast || typed.last !== null,
  };
}

/** The missing name fields, above the first question. Nothing when we have both. */
export function SignupNameFields({
  name,
  audience,
}: {
  name: ReturnType<typeof useSignupName>;
  audience: "sponsors" | "applicants";
}) {
  const lastRef = useRef<TextInput>(null);
  const { askFirst, askLast, typed, setTyped } = name;
  if (!askFirst && !askLast) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>
        {askFirst && askLast
          ? "What's your name?"
          : askFirst
            ? "What's your first name?"
            : "What's your last name?"}
      </Text>
      {askFirst && (
        <TextInput
          placeholder="First name"
          accessibilityLabel="First name"
          placeholderTextColor={Colors.muted}
          value={typed.first ?? ""}
          onChangeText={(first) => setTyped((t) => ({ ...t, first }))}
          maxLength={FIELD_LIMITS.name}
          autoCapitalize="words"
          autoCorrect={false}
          textContentType="givenName"
          autoComplete="given-name"
          returnKeyType={askLast ? "next" : "done"}
          submitBehavior={askLast ? "submit" : "blurAndSubmit"}
          onSubmitEditing={() => lastRef.current?.focus()}
          style={styles.input}
        />
      )}
      {askLast && (
        <TextInput
          ref={lastRef}
          placeholder="Last name"
          accessibilityLabel="Last name"
          placeholderTextColor={Colors.muted}
          value={typed.last ?? ""}
          onChangeText={(last) => setTyped((t) => ({ ...t, last }))}
          maxLength={FIELD_LIMITS.name}
          autoCapitalize="words"
          autoCorrect={false}
          textContentType="familyName"
          autoComplete="family-name"
          returnKeyType="done"
          style={styles.input}
        />
      )}
      <Text style={styles.helper}>
        Add your {askFirst && askLast ? "first and last name" : askFirst ? "first name" : "last name"}{" "}
        to continue. It&apos;s how {audience} will know you.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12, marginBottom: 40 },
  heading: { ...Type.title, color: Colors.ink, marginBottom: 8 },
  input: {
    ...AndroidInputFix,
    height: 64,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.offWhite,
    fontSize: 18,
    color: Colors.ink,
    fontFamily: Fonts.sansMedium,
  },
  helper: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    fontFamily: Fonts.sansMedium,
    paddingHorizontal: 4,
  },
});
