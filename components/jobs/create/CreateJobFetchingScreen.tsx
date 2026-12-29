import { ChevronLeft, ChevronRight, Eye, Globe } from "@/components/ui/icons";
import React, { useEffect, useRef, useState } from "react";
import {
    Platform,
    SafeAreaView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { WebView } from "react-native-webview";
import { CreateJobStepHeader } from "./CreateJobStepHeader";
import { decodeHtmlEntities, scrapedPay } from "./scrapedListing";
import { JobPreviewCard, type JobPreviewFields } from "./JobPreviewCard";
import { hitSlopTo44 } from "@/lib/responsive";
import { Colors, Fonts } from "@/constants/theme";
import { parseEmploymentType } from "@/types/jobs";

// iPadOS's WKWebView requests desktop-class sites by default (its default
// user agent identifies as macOS Safari on iPad), which can hand the
// scraper a different DOM than the phone gets — different JSON-LD
// placement, different lazy-render behavior, sometimes no JobPosting
// schema at all. Forcing a mobile Safari UA keeps the scrape (JSON-LD →
// OG tags → innerText fallback, all in JOB_SCRAPING_SCRIPT above)
// consistent across iPhone and iPad instead of iPad silently seeing a
// different page. iOS-only and undefined elsewhere: this is specifically
// working around WKWebView's iPad behavior, and Android's own default
// WebView UA already carries a "wv" marker some sites key off — replacing
// it with an iPhone Safari string would be a platform mismatch some
// bot-detection heuristics flag, with no upside on that platform.
const MOBILE_SAFARI_USER_AGENT =
  Platform.OS === "ios"
    ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
    : undefined;

export interface ScrapedJobData {
  url: string;
  structured: Record<string, string | null> | null;
  rawText: string;
}

interface CreateJobFetchingScreenProps {
  visible: boolean;
  url: string;
  onContinue: (data: ScrapedJobData) => void;
  onBack: () => void;
  onClose: () => void;
}

// Injected JS: tries JSON-LD JobPosting schema first, supplements with OG
// meta tags, then falls back to body.innerText. Unchanged from the original
// modal-based flow's scraper — only when it runs has changed (see below).
export const JOB_SCRAPING_SCRIPT = `
  (function() {
    try {
      var structured = null;
      // Schema.org lets most values be plain text or an object with a name.
      var text = function(v) {
        if (Array.isArray(v)) v = v[0];
        if (v && typeof v === 'object') v = v.name;
        return typeof v === 'string' && v.trim() ? v.trim() : null;
      };
      var isPosting = function(n) {
        var t = n && n['@type'];
        return Array.isArray(t) ? t.indexOf('JobPosting') !== -1 : t === 'JobPosting';
      };

      var ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (var i = 0; i < ldScripts.length; i++) {
        try {
          var parsed = JSON.parse(ldScripts[i].textContent || ldScripts[i].innerText || '');
          // Some sites (Yoast) wrap everything on the page in one @graph.
          var items = [];
          (Array.isArray(parsed) ? parsed : [parsed]).forEach(function(n) {
            if (n) items = items.concat(n, Array.isArray(n['@graph']) ? n['@graph'] : []);
          });
          for (var j = 0; j < items.length; j++) {
            var item = items[j];
            if (isPosting(item)) {
              var salaryNode = item.baseSalary;
              var salaryStr = null;
              var pay = { min: null, max: null, currency: null, unit: null };
              if (salaryNode && salaryNode.value) {
                var sv = salaryNode.value;
                var str = function(v) { return v || v === 0 ? String(v) : null; };
                pay.min = str(sv.minValue) || str(typeof sv === 'object' ? sv.value : sv);
                pay.max = str(sv.maxValue);
                pay.currency = salaryNode.currency || sv.currency || null;
                pay.unit = sv.unitText || salaryNode.unitText || null;
                salaryStr = [sv.minValue, sv.maxValue].filter(Boolean).join(' - ');
                // A currency on its own isn't pay.
                salaryStr = salaryStr ? salaryStr + (salaryNode.currency ? ' ' + salaryNode.currency : '') : null;
              }
              var locNode = item.jobLocation;
              var locStr = null;
              if (locNode) {
                var addr = Array.isArray(locNode) ? locNode[0] : locNode;
                if (addr && addr.address) {
                  locStr = typeof addr.address === 'string'
                    ? text(addr.address)
                    : [addr.address.addressLocality, addr.address.addressRegion, addr.address.addressCountry]
                        .map(text).filter(Boolean).join(', ') || null;
                }
              }
              structured = {
                title: item.title || null,
                company: text(item.hiringOrganization),
                companySource: 'posting',
                location: locStr,
                description: item.description || null,
                employmentType: Array.isArray(item.employmentType)
                  ? (item.employmentType[0] || null)
                  : (item.employmentType || null),
                salary: salaryStr,
                salaryMin: pay.min,
                salaryMax: pay.max,
                salaryCurrency: pay.currency,
                salaryUnit: pay.unit,
                remote: /TELECOMMUTE/i.test(String(item.jobLocationType || '')) ? 'true' : null,
                datePosted: item.datePosted || null,
              };
              break;
            }
          }
          if (structured) break;
        } catch(e) {}
      }

      if (!structured) {
        var getMeta = function(sel) {
          var el = document.querySelector(sel);
          return el ? (el.getAttribute('content') || null) : null;
        };
        var ogTitle = getMeta('meta[property="og:title"]') || getMeta('meta[name="title"]');
        var ogDesc  = getMeta('meta[property="og:description"]') || getMeta('meta[name="description"]');
        var ogSite  = getMeta('meta[property="og:site_name"]');
        if (ogTitle || ogDesc) {
          structured = {
            title: ogTitle,
            company: ogSite,
            companySource: 'site',
            location: null,
            description: ogDesc,
            employmentType: null,
            salary: null,
            datePosted: null,
          };
        }
      }

      var rawText = (document.body && document.body.innerText) || '';
      if (rawText.length > 60000) rawText = rawText.slice(0, 60000);

      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'JOB_CONTENT_SCRAPED',
        data: { url: window.location.href, structured: structured, rawText: rawText }
      }));
    } catch(err) {
      var fallbackText = '';
      try { fallbackText = (document.body && document.body.innerText.slice(0, 60000)) || ''; } catch(e2) {}
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'JOB_CONTENT_SCRAPED',
        data: { url: window.location.href, structured: null, rawText: fallbackText }
      }));
    }
    true;
  })();
`;

// Delay before each scrape attempt (measured from the previous one), after
// onLoadEnd. Client-rendered job boards can take several seconds past "load"
// to put JSON-LD in the DOM; ~12s of patience total before giving up.
const SCRAPE_DELAYS_MS = [900, 1500, 2200, 3000, 4200];

/**
 * Rough employment-type label from JSON-LD's SCREAMING_SNAKE_CASE enum.
 * Guards against non-string input on top of the array normalization in
 * JOB_SCRAPING_SCRIPT above — schema.org's employmentType is scraped from
 * arbitrary third-party job boards, so its shape can't be fully trusted even
 * with that normalization in place.
 */
function formatEmploymentType(raw: unknown): string {
  return typeof raw === "string" ? parseEmploymentType(raw) : "";
}

/**
 * Step 2 — the "magic import" screen. Loads the posting in a WebView kept
 * off-screen (not hidden from the user's understanding — a status line says
 * exactly what's happening) and auto-triggers the scrape once the page
 * settles, filling in a live JobPreviewCard field-by-field instead of
 * making the sponsor sit through a spinner or manually confirm a page.
 *
 * "Skip waiting" and "View original posting" are both one tap away, so a
 * sponsor never feels stuck behind the automation.
 */
export function CreateJobFetchingScreen({
  visible,
  url,
  onContinue,
  onBack,
  onClose,
}: CreateJobFetchingScreenProps) {
  const webviewRef = useRef<WebView>(null);
  const [pageLoaded, setPageLoaded] = useState(false);
  const [scraped, setScraped] = useState<ScrapedJobData | null>(null);
  const [attempted, setAttempted] = useState(0);
  const [showRawView, setShowRawView] = useState(false);
  const [rawCanGoBack, setRawCanGoBack] = useState(false);
  const [rawCanGoForward, setRawCanGoForward] = useState(false);

  // Reset per-open so re-entering the screen with a new URL scrapes fresh.
  useEffect(() => {
    if (!visible) return;
    setPageLoaded(false);
    setScraped(null);
    setAttempted(0);
    setShowRawView(false);
  }, [visible, url]);

  // Auto-scrape once the page has settled. SPAs (Greenhouse/Lever/Workday
  // often render client-side) may not have their JobPosting JSON-LD in the
  // DOM the instant onLoadEnd fires. The old modal flow waited for the
  // sponsor to manually tap "Confirm" — often 5-15s after load — so the
  // automatic version has to be patient too: keep retrying on a backoff
  // schedule until the scrape finds a title/company signal, and only then
  // (or after the last attempt) accept the result. "Skip waiting" stays one
  // tap away the whole time.
  useEffect(() => {
    if (!visible || !pageLoaded || scraped) return;
    if (attempted >= SCRAPE_DELAYS_MS.length) return;
    const timer = setTimeout(() => {
      webviewRef.current?.injectJavaScript(JOB_SCRAPING_SCRIPT);
    }, SCRAPE_DELAYS_MS[attempted]);
    return () => clearTimeout(timer);
  }, [visible, pageLoaded, scraped, attempted]);

  const handleMessage = (event: { nativeEvent: { data: string } }) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type !== "JOB_CONTENT_SCRAPED") return;
      const payload = msg.data as ScrapedJobData;
      const hasSignal = !!(payload.structured?.title || payload.structured?.company);
      if (!hasSignal && attempted < SCRAPE_DELAYS_MS.length - 1) {
        // Came back empty — the retry effect above schedules the next pass.
        setAttempted((a) => a + 1);
        return;
      }
      setScraped(payload);
    } catch {
      // Non-JSON messages from the page itself — ignore.
    }
  };

  const previewFields: JobPreviewFields = {
    title: decodeHtmlEntities(scraped?.structured?.title || ""),
    company: decodeHtmlEntities(scraped?.structured?.company || ""),
    location: decodeHtmlEntities(scraped?.structured?.location || ""),
    salary: scrapedPay(scraped?.structured),
    type: formatEmploymentType(scraped?.structured?.employmentType || null),
    logoUrl: null,
  };
  const finishWithRef = useRef<(data: ScrapedJobData | null) => void>(() => {});
  const stillReading = !scraped;
  const foundNothing = !!scraped && !scraped.structured;

  const finishWith = (data: ScrapedJobData | null) => {
    onContinue(
      data ?? {
        url,
        structured: null,
        rawText: "",
      },
    );
  };

  useEffect(() => {
    finishWithRef.current = finishWith;
  });

  // No Continue to tap: once the read finishes, a short "Got it" beat and
  // straight on to the details (a touch longer when nothing was found, so
  // the line explaining it can be read). Held while the original posting
  // is open.
  useEffect(() => {
    if (!visible || !scraped || showRawView) return;
    const t = setTimeout(() => finishWithRef.current(scraped), scraped.structured ? 900 : 1800);
    return () => clearTimeout(t);
  }, [visible, scraped, showRawView]);

  if (!visible) return null;

  return (
    <View style={styles.screen}>
      {/* Header names the USER's job on this screen (review the extracted
          fields) — the transient machine action is narrated by the status
          line below, not the title. */}
      <CreateJobStepHeader
        title="Check the details"
        step={2}
        totalSteps={3}
        onBack={onBack}
        onClose={onClose}
      />

      <View style={styles.content}>
        <JobPreviewCard
          fields={previewFields}
          pending={{
            title: stillReading,
            company: stillReading,
            location: stillReading,
            salary: stillReading,
            type: stillReading,
          }}
        />

        <View style={styles.statusRow}>
          {stillReading ? (
            <>
              <Text style={styles.statusText}>
                Reading the posting. This takes a few seconds…
              </Text>
            </>
          ) : foundNothing ? (
            <Text style={styles.statusText}>
              Couldn&apos;t auto-read this page. No problem, you can fill in the
              details on the next screen.
            </Text>
          ) : (
            <Text style={styles.statusTextDone}>Got it.</Text>
          )}
        </View>

        <TouchableOpacity
          style={styles.rawLinkRow}
          onPress={() => setShowRawView(true)}
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <Eye size={14} color={Colors.muted} />
          <Text style={styles.rawLinkText}>View original posting</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.footer}>
        {stillReading ? (
          <TouchableOpacity
            style={styles.skipBtn}
            accessibilityRole="button"
            onPress={() => finishWith(scraped)}
            activeOpacity={0.7}
          >
            <Text style={styles.skipBtnText}>Skip the wait and fill it in myself</Text>
          </TouchableOpacity>
        ) : showRawView ? null : (
          <TouchableOpacity
            style={styles.continueBtn}
            accessibilityRole="button"
            onPress={() => finishWith(scraped)}
            activeOpacity={0.85}
          >
            <Text style={styles.continueBtnText}>
              {foundNothing ? "Fill in details" : "Continue"}
            </Text>
            <ChevronRight color={Colors.paper} size={18} />
          </TouchableOpacity>
        )}
      </View>

      {/* The WebView never unmounts once created — toggling visibility
          keeps the page (and anything scraped) alive whether the sponsor
          is looking at the preview or the raw posting. While "hidden" it
          keeps a full-screen frame (invisible, non-interactive) rather than
          a 1x1 box: job boards that lazy-render based on viewport size
          never mount their content in a 1px viewport, which made scrapes
          come back empty. */}
      <View
        style={showRawView ? styles.rawViewContainer : styles.hiddenWebview}
        pointerEvents={showRawView ? "auto" : "none"}
      >
        {showRawView && (
          <SafeAreaView style={styles.rawViewSafeArea}>
            <View style={styles.rawViewHeader}>
              <TouchableOpacity
                onPress={() => setShowRawView(false)}
                style={styles.rawViewNavBtn}
                activeOpacity={0.7}
                hitSlop={hitSlopTo44(36, 36)}
                accessibilityRole="button"
                accessibilityLabel="Close original posting"
              >
                <ChevronLeft color={Colors.ink} size={22} />
              </TouchableOpacity>
              <View style={styles.rawViewUrlWrap}>
                <Globe color={Colors.muted} size={13} />
                <Text style={styles.rawViewUrlText} numberOfLines={1}>
                  {url}
                </Text>
              </View>
              <View style={styles.rawViewNavGroup}>
                <TouchableOpacity
                  onPress={() => webviewRef.current?.goBack()}
                  disabled={!rawCanGoBack}
                  style={styles.rawViewNavBtn}
                  activeOpacity={0.7}
                  hitSlop={hitSlopTo44(36, 36)}
                  accessibilityRole="button"
                  accessibilityLabel="Previous page"
                  accessibilityState={{ disabled: !rawCanGoBack }}
                >
                  <ChevronLeft
                    color={rawCanGoBack ? Colors.ink : Colors.faint}
                    size={20}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => webviewRef.current?.goForward()}
                  disabled={!rawCanGoForward}
                  style={styles.rawViewNavBtn}
                  activeOpacity={0.7}
                  hitSlop={hitSlopTo44(36, 36)}
                  accessibilityRole="button"
                  accessibilityLabel="Next page"
                  accessibilityState={{ disabled: !rawCanGoForward }}
                >
                  <ChevronRight
                    color={rawCanGoForward ? Colors.ink : Colors.faint}
                    size={20}
                  />
                </TouchableOpacity>
              </View>
            </View>
          </SafeAreaView>
        )}
        <WebView
          ref={webviewRef}
          source={{ uri: url }}
          style={styles.webview}
          onLoadEnd={() => setPageLoaded(true)}
          onNavigationStateChange={(nav) => {
            setRawCanGoBack(nav.canGoBack);
            setRawCanGoForward(nav.canGoForward);
          }}
          // Security: the initial URL is validated (isValidUrl) before this
          // screen ever mounts, but the loaded page can still navigate itself
          // — a redirect, an ad, or a compromised page — to a non-http(s)
          // scheme (intent://, custom app schemes, etc.). originWhitelist
          // alone only restricts the *initial* load on Android; this handler
          // is what actually blocks in-page navigation on both platforms.
          onShouldStartLoadWithRequest={(request) =>
            /^https?:\/\//i.test(request.url)
          }
          originWhitelist={["https://*", "http://*"]}
          onMessage={handleMessage}
          userAgent={MOBILE_SAFARI_USER_AGENT}
          javaScriptEnabled
          domStorageEnabled
          // No third-party cookies — this WebView only scrapes public job
          // postings, it never needs cross-site session state.
          thirdPartyCookiesEnabled={false}
          allowsBackForwardNavigationGestures={Platform.OS === "ios"}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.paper },
  content: { flex: 1, paddingHorizontal: 24, paddingTop: 24 },
  statusRow: { marginTop: 20, alignItems: "center", paddingHorizontal: 8 },
  statusText: {
    fontSize: 14,
    color: Colors.muted,
    fontFamily: Fonts.sansMedium,
    textAlign: "center",
    lineHeight: 20,
  },
  statusTextDone: {
    fontSize: 14,
    color: Colors.ink,
    fontFamily: Fonts.sansBold,
    textAlign: "center",
  },
  rawLinkRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 24,
    paddingVertical: 8,
  },
  rawLinkText: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
    paddingTop: 12,
  },
  continueBtn: {
    flexDirection: "row",
    backgroundColor: Colors.ink,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  continueBtnText: { color: Colors.paper, fontSize: 15.5, fontFamily: Fonts.sansBold },
  skipBtn: {
    paddingVertical: 14,
    alignItems: "center",
  },
  // Quiet link — the house secondary voice (no underline).
  skipBtnText: {
    fontSize: 13.5,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
  },
  hiddenWebview: {
    ...StyleSheet.absoluteFill,
    opacity: 0,
  },
  webview: { flex: 1 },
  rawViewContainer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.paper,
  },
  rawViewSafeArea: { backgroundColor: Colors.paper },
  rawViewHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: 8,
  },
  rawViewNavBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: Colors.surface,
  },
  rawViewUrlWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rawViewUrlText: {
    flex: 1,
    fontSize: 12,
    color: Colors.body,
    fontFamily: Fonts.sansMedium,
  },
  rawViewNavGroup: { flexDirection: "row", alignItems: "center" },
});
