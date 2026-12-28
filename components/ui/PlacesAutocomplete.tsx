// PlacesAutocomplete — thin React Native UI over Google's Places API (New).
//
// Why this exists instead of a third-party library: the popular RN Places
// libraries target the legacy `maps.googleapis.com/maps/api` endpoints. The
// New API (`places.googleapis.com/v1`) has a much better pricing model
// (10K sessions/mo free per SKU, FieldMask billing) but no mature RN library,
// so we build the small piece of UI we need ourselves.
//
// Billing model: we use Autocomplete + Place Details with a shared session
// token. As long as the Details FieldMask only requests fields in the
// "Essentials" tier (e.g. addressComponents), the whole interaction bills
// as one "Autocomplete Session Usage" unit — first 10K/mo are free.

import Constants from "expo-constants";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  TouchableOpacity,
  View,
} from "react-native";
import { GOOGLE_PLACES_API_KEY } from "@/constants/config";
import {
  AddressComponent,
  ParsedAddress,
  parseAddressComponents,
} from "@/lib/addressParser";
import { AndroidInputFix, Colors, Fonts } from "@/constants/theme";
import {
  AUTOCOMPLETE_RADIUS,
  autocompleteDropdownShell,
} from "./autocompleteDropdownStyle";

const AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";
const DETAILS_URL_BASE = "https://places.googleapis.com/v1/places";
const DEBOUNCE_MS = 250;
const MIN_QUERY_LENGTH = 3;
const MAX_SUGGESTIONS = 5;
// Module-level default so the reference is stable across renders. If this
// were declared inline as `regionCodes = ["us"]`, every render would create a
// fresh array, the useEffect deps would change every render, and the effect
// would loop forever.
const DEFAULT_REGION_CODES: readonly string[] = ["us"];

// When an API key is restricted to iOS apps in GCP, Google's REST API expects
// the bundle ID in the `X-Ios-Bundle-Identifier` header. Google's native iOS
// SDK sets this automatically — plain fetch() does not, so we set it here.
// Same idea for Android (`X-Android-Package` + `X-Android-Cert`).
const IOS_BUNDLE_ID = Constants.expoConfig?.ios?.bundleIdentifier ?? "";
const ANDROID_PACKAGE = Constants.expoConfig?.android?.package ?? "";

const googleAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    "X-Goog-Api-Key": GOOGLE_PLACES_API_KEY,
  };
  if (Platform.OS === "ios" && IOS_BUNDLE_ID) {
    headers["X-Ios-Bundle-Identifier"] = IOS_BUNDLE_ID;
  } else if (Platform.OS === "android" && ANDROID_PACKAGE) {
    // Android key restrictions also require an SHA-1 cert fingerprint via
    // X-Android-Cert. Add that header alongside this one when the Android
    // restriction is set up in GCP.
    headers["X-Android-Package"] = ANDROID_PACKAGE;
  }
  return headers;
};

type Suggestion = {
  placeId: string;
  mainText: string;
  secondaryText: string;
};

type AutocompleteResponse = {
  suggestions?: {
    placePrediction?: {
      placeId: string;
      structuredFormat?: {
        mainText?: { text: string };
        secondaryText?: { text: string };
      };
    };
  }[];
};

type DetailsResponse = {
  addressComponents?: AddressComponent[];
};

const newSessionToken = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

/** What a parent that saves on the spot hands back: false (or a rejection)
 * means it didn't save. */
type SaveResult = void | boolean | Promise<void | boolean>;

interface PlacesAutocompleteProps {
  onSelect: (address: ParsedAddress) => SaveResult;
  /**
   * Fires on every keystroke with the raw typed text. Lets the parent
   * treat what the user typed as a value in its own right — previously
   * only `onSelect` (tapping a suggestion) ever reached the parent, so
   * when the Places API was down and no suggestions appeared, a form's
   * "can continue" check never saw the text and the user was stuck with
   * no explanation of why.
   */
  onChangeText?: (text: string) => void;
  /**
   * Fires when the user leaves the field with text they typed but didn't
   * pick from the list, so a typed city can be saved instead of silently
   * dropped. Leaving it empty restores the last value (and still fires,
   * with "", so the parent can say why).
   */
  onCommitText?: (text: string) => SaveResult;
  onSwitchToManual?: () => void;
  onError?: (message: string) => void;
  /**
   * Fires once, on the rising edge only (no suggestions → some suggestions),
   * never again while the list stays non-empty. Suggestions render IN FLOW
   * now (see the comment below), so on a screen near the bottom of its
   * scroll content — this component has no way to know that on its own —
   * the newly-revealed list can land below the visible viewport with
   * nothing to scroll it into view. The caller (which owns the scroll
   * container) uses this to scroll the dropdown into view; not fired again
   * per keystroke since the list re-populating on every fetch would
   * otherwise fight the user's own scroll position while they're reading it.
   */
  onSuggestionsExpand?: () => void;
  initialValue?: string;
  placeholder?: string;
  inputStyle?: TextStyle;
  autoFocus?: boolean;
  /** ISO 3166-1 alpha-2 lowercase. Defaults to ["us"]. Pass a stable reference. */
  regionCodes?: readonly string[];
  /**
   * "address" (default) → full street-address autocomplete; requires a street
   * on selection. "city" → restrict suggestions to cities and resolve to a
   * standardized city + state (no street), so a free-text city gets normalized.
   */
  mode?: "address" | "city";
}

export function PlacesAutocomplete({
  onSelect,
  onChangeText,
  onCommitText,
  onSwitchToManual,
  onError,
  onSuggestionsExpand,
  initialValue = "",
  placeholder = "Start typing your address",
  inputStyle,
  autoFocus,
  regionCodes = DEFAULT_REGION_CODES,
  mode = "address",
}: PlacesAutocompleteProps) {
  // Stable string key for the deps array — guards against callers passing
  // a fresh array every render, which would otherwise loop the effect.
  const regionCodesKey = regionCodes.join(",");
  const [query, setQuery] = useState(initialValue);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  // The suggestions request itself failed (network down, bad key, quota).
  // Surfaced inline so the user knows why nothing is appearing instead of
  // watching an input that silently does nothing.
  const [serviceError, setServiceError] = useState(false);
  const sessionTokenRef = useRef<string>(newSessionToken());
  const requestIdRef = useRef(0);
  const justSelectedRef = useRef(false);
  // What the field last held for real: the saved value, a picked city or
  // committed text. `selectingRef` covers a tap on a suggestion, which drops
  // the keyboard (a blur) before its city is known.
  const committedRef = useRef(initialValue);
  const selectingRef = useRef(false);
  // Set when the parent says a save didn't go through: leaving the field
  // again repeats it, even though the text hasn't changed since.
  const retryRef = useRef<(() => void) | null>(null);
  const report = (send: () => SaveResult) => {
    retryRef.current = null;
    const attempt = () => report(send);
    Promise.resolve(send()).then(
      (saved) => {
        if (saved === false) retryRef.current = attempt;
      },
      () => {
        retryRef.current = attempt;
      },
    );
  };
  // Editing an existing value (e.g. Edit Profile prefilling the user's saved
  // city) sets `query` to a non-empty `initialValue` on mount. Without this
  // guard that non-empty value alone would trigger the suggestions fetch
  // below and pop the dropdown open over the rest of the form before the
  // user has touched anything.
  const skipNextFetchRef = useRef(true);
  // Rising-edge tracker for onSuggestionsExpand — see its doc comment above.
  const prevSuggestionCountRef = useRef(0);
  useEffect(() => {
    if (prevSuggestionCountRef.current === 0 && suggestions.length > 0) {
      onSuggestionsExpand?.();
    }
    prevSuggestionCountRef.current = suggestions.length;
  }, [suggestions.length, onSuggestionsExpand]);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    if (justSelectedRef.current) {
      // Skip the fetch triggered by our own setQuery() after a selection.
      justSelectedRef.current = false;
      return;
    }
    if (query.trim().length < MIN_QUERY_LENGTH) {
      // Guard: only update state if it actually needs to change. Calling
      // setSuggestions([]) creates a new array reference and would re-render
      // even when the list is already empty.
      setSuggestions((prev) => (prev.length === 0 ? prev : []));
      setLoading((prev) => (prev ? false : prev));
      return;
    }

    const myRequestId = ++requestIdRef.current;
    setLoading(true);
    const handle = setTimeout(async () => {
      try {
        const res = await fetch(AUTOCOMPLETE_URL, {
          method: "POST",
          headers: {
            ...googleAuthHeaders(),
            "Content-Type": "application/json",
            "X-Goog-FieldMask":
              "suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat",
          },
          body: JSON.stringify({
            input: query,
            sessionToken: sessionTokenRef.current,
            // Reconstruct from the stable key so we don't depend on the
            // (possibly unstable) regionCodes array reference.
            includedRegionCodes: regionCodesKey ? regionCodesKey.split(",") : [],
            // City mode: restrict predictions to cities so the user can't pick
            // a street/business — the "(cities)" type collection covers
            // localities and their administrative equivalents.
            ...(mode === "city"
              ? { includedPrimaryTypes: ["(cities)"] }
              : {}),
          }),
        });

        // Bail if a newer request has been issued.
        if (myRequestId !== requestIdRef.current) return;

        if (!res.ok) {
          console.warn(
            "Places autocomplete failed:",
            res.status,
            await res.text().catch(() => ""),
          );
          setSuggestions([]);
          setServiceError(true);
          return;
        }

        const data: AutocompleteResponse = await res.json();
        const parsed: Suggestion[] = (data.suggestions ?? [])
          .map((s) => s.placePrediction)
          .filter((p): p is NonNullable<typeof p> => !!p)
          .slice(0, MAX_SUGGESTIONS)
          .map((p) => ({
            placeId: p.placeId,
            mainText: p.structuredFormat?.mainText?.text ?? "",
            secondaryText: p.structuredFormat?.secondaryText?.text ?? "",
          }));
        setSuggestions(parsed);
        setServiceError(false);
      } catch (err) {
        if (myRequestId !== requestIdRef.current) return;
        console.warn("Places autocomplete error:", err);
        setSuggestions([]);
        setServiceError(true);
      } finally {
        if (myRequestId === requestIdRef.current) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(handle);
  }, [query, regionCodesKey, mode]);

  /** Put text in the field without fetching suggestions for it. */
  const setQuietly = (text: string) => {
    if (text !== query) justSelectedRef.current = true;
    setQuery(text);
    requestIdRef.current += 1; // drop any fetch still in flight
    setSuggestions([]);
    setLoading(false);
  };

  const handleBlur = () => {
    if (!onCommitText || selectingRef.current) return;
    const text = query.trim();
    if (text === committedRef.current.trim()) {
      retryRef.current?.();
      return;
    }
    if (text) committedRef.current = text;
    setQuietly(committedRef.current);
    report(() => onCommitText(text));
  };

  // The city's details couldn't be read, but its name was on the row they
  // tapped: that's enough to save it.
  const failSelection = (suggestion: Suggestion, message: string) => {
    if (onCommitText && mode === "city") {
      const text = [suggestion.mainText, suggestion.secondaryText]
        .filter(Boolean)
        .join(", ");
      committedRef.current = text;
      setQuietly(text);
      report(() => onCommitText(text));
      return;
    }
    onError?.(message);
  };

  const handleSelect = async (suggestion: Suggestion) => {
    selectingRef.current = true;
    Keyboard.dismiss();
    setResolving(true);
    try {
      const url = `${DETAILS_URL_BASE}/${encodeURIComponent(suggestion.placeId)}?sessionToken=${encodeURIComponent(sessionTokenRef.current)}`;
      const res = await fetch(url, {
        method: "GET",
        headers: {
          ...googleAuthHeaders(),
          "X-Goog-FieldMask": "addressComponents",
        },
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        console.warn("Places details failed:", res.status, text);
        failSelection(
          suggestion,
          "Couldn't fetch that address. Please try another or enter manually.",
        );
        return;
      }

      const data: DetailsResponse = await res.json();
      const parsed = parseAddressComponents(data.addressComponents);
      // Cities have no street — validate on the field that matters per mode.
      if (mode === "city" ? !parsed.city : !parsed.street) {
        failSelection(
          suggestion,
          mode === "city"
            ? "Couldn't read that city. Please try another or enter manually."
            : "Couldn't read that address. Please try another or enter manually.",
        );
        return;
      }

      // Reflect the selection in the input visually, but suppress the next
      // autocomplete fetch (we don't want a fresh suggestions list popping up
      // right as the parent swaps this component out for the saved display).
      const picked = `${suggestion.mainText}, ${suggestion.secondaryText}`;
      justSelectedRef.current = true;
      committedRef.current = picked;
      setQuery(picked);
      setSuggestions([]);
      report(() => onSelect(parsed));
    } catch (err) {
      console.warn("Places details error:", err);
      failSelection(
        suggestion,
        "Network error fetching address. Please try again.",
      );
    } finally {
      setResolving(false);
      selectingRef.current = false;
      // Selection ends the session per Google's billing model — rotate.
      sessionTokenRef.current = newSessionToken();
    }
  };

  return (
    <View style={styles.container}>
      {/* Suggestions render IN NORMAL FLOW below the input (mirroring
          CompanyAutocomplete's working pattern) instead of absolutely
          positioned over the rest of the screen — that let the surrounding
          ScrollView actually push the rest of the form down and scroll to
          reveal the dropdown, instead of clipping it in a short/landscape
          viewport where the absolute box had nowhere to draw. */}
      <View style={styles.inputRow}>
        <TextInput
          style={[styles.input, inputStyle]}
          value={query}
          onChangeText={(text) => {
            setQuery(text);
            onChangeText?.(text);
          }}
          onBlur={handleBlur}
          placeholder={placeholder}
          placeholderTextColor={Colors.muted}
          autoFocus={autoFocus}
          autoCorrect={false}
          autoCapitalize="words"
          editable={!resolving}
        />
        {(loading || resolving) && (
          <ActivityIndicator
            size="small"
            color={Colors.body}
            style={styles.spinner}
          />
        )}
      </View>

      {suggestions.length > 0 && (
        <View style={styles.suggestionsContainer}>
          {suggestions.map((s) => (
            <TouchableOpacity
              key={s.placeId}
              style={styles.suggestionItem}
              onPress={() => handleSelect(s)}
              disabled={resolving}
            >
              <Text style={styles.suggestionMain} numberOfLines={1}>
                {s.mainText}
              </Text>
              {!!s.secondaryText && (
                <Text style={styles.suggestionSecondary} numberOfLines={1}>
                  {s.secondaryText}
                </Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      )}

      {serviceError && (
        <Text style={styles.serviceNotice}>
          Can’t load suggestions right now. You can type it in manually.
        </Text>
      )}

      {onSwitchToManual && (
        <TouchableOpacity
          onPress={onSwitchToManual}
          style={styles.manualLink}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={styles.manualLinkText}>Or enter manually</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: Colors.offWhite,
    ...AndroidInputFix,
    borderRadius: AUTOCOMPLETE_RADIUS,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  spinner: {
    marginLeft: 8,
  },
  suggestionsContainer: {
    marginTop: 4,
    overflow: "hidden",
    ...autocompleteDropdownShell,
  },
  suggestionItem: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  suggestionMain: {
    fontSize: 15,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
  },
  suggestionSecondary: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.body,
    marginTop: 2,
  },
  serviceNotice: {
    marginTop: 8,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.body,
  },
  manualLink: {
    marginTop: 8,
    alignSelf: "flex-start",
  },
  manualLinkText: {
    color: Colors.body,
    fontFamily: Fonts.sans,
    fontSize: 12,
    textDecorationLine: "underline",
  },
});
