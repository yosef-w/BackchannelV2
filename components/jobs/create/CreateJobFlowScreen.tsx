import type { PromptAnswer } from "@/components/ui/PromptsIntake";
import { ScreenContainer } from "@/components/ui/ScreenContainer";
import { normalizeUrl } from "@/lib/validation";
import { Colors } from "@/constants/theme";
import { parseEmploymentType } from "@/types/jobs";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import React, { useEffect, useRef, useState } from "react";
import {
    KeyboardAvoidingView,
    Modal,
    Platform,
    SafeAreaView,
    StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
    CreateJobInsightsScreen,
    CreateJobSuccessScreen,
} from "./CreateJobInsightsScreen";
import { promptAnswersToInsights } from "./jobPromptInsights";
import {
    buildStructured,
    cleanListingText,
    decodeHtmlEntities,
    scrapedPay,
} from "./scrapedListing";
import { CreateJobFetchingScreen, type ScrapedJobData } from "./CreateJobFetchingScreen";
import { CreateJobReviewScreen, type EditableJobFields } from "./CreateJobReviewScreen";
import { CreateJobUrlScreen } from "./CreateJobUrlScreen";
import { confirmDiscard } from "../confirmDiscard";
import {
    checkListingCompany,
    type CompanySource,
    type ListingCompanyCheck,
} from "./listingCompany";

type Step = "url" | "fetching" | "review" | "insights";

export interface CreateJobPublishPayload {
  url: string;
  structured: Record<string, string | number | boolean | null> | null;
  /** Posting a role yourself says you can refer for it. */
  canRefer: boolean;
  rawText: string;
  insights: {
    dayToDay: string;
    teamCulture: string;
    idealCandidate: string;
    insiderInsights: string;
  };
}

interface CreateJobFlowScreenProps {
  visible: boolean;
  onClose: () => void;
  isPublishing: boolean;
  onPublish: (payload: CreateJobPublishPayload) => void;
  /** Parent flips this true once createJobFromUrl resolves — the flow shows
   * the success screen instead of managing its own "did it work" state, so
   * JobsView stays the single source of truth for the actual API call. */
  published: boolean;
  onDone: () => void;
}

const EMPTY_FIELDS: EditableJobFields = {
  title: "",
  company: "",
  location: "",
  salary: "",
  type: "",
  description: "",
};

const sameFields = (a: EditableJobFields, b: EditableJobFields) =>
  (Object.keys(a) as (keyof EditableJobFields)[]).every((k) => a[k] === b[k]);

/**
 * Create-a-job-from-URL, reimagined as a pushed full-screen flow (matching
 * the Account/Edit Profile family) instead of a chain of bottom sheets and
 * a full-screen browser. Three steps, as the sponsor counts them:
 *   1. Paste the link (CreateJobUrlScreen; the copied-link chip starts
 *      reading in one tap)
 *   2. Check the details — first the listing builds itself while we read
 *      the page (CreateJobFetchingScreen, which moves on by itself when
 *      done), then fix anything it got wrong (CreateJobReviewScreen)
 *   3. Add your take, then publish (CreateJobInsightsScreen)
 *
 * All the steps share this one Modal — no more three separate modals with
 * three different animation styles chained together.
 */
export function CreateJobFlowScreen({
  visible,
  onClose,
  isPublishing,
  onPublish,
  published,
  onDone,
}: CreateJobFlowScreenProps) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>("url");
  const [url, setUrl] = useState("");
  const [normalizedUrl, setNormalizedUrl] = useState("");
  const [scraped, setScraped] = useState<ScrapedJobData | null>(null);
  const [fields, setFields] = useState<EditableJobFields>(EMPTY_FIELDS);
  const [insightAnswers, setInsightAnswers] = useState<PromptAnswer[]>([]);
  const [companyCheck, setCompanyCheck] = useState<ListingCompanyCheck>({ status: "ok" });
  // The fields as the page gave them, and as they stand now (the review step
  // holds its own copy while they type).
  const readRef = useRef<EditableJobFields>(EMPTY_FIELDS);
  const draftRef = useRef<EditableJobFields>(EMPTY_FIELDS);
  /** The link those fields came from: a newer one may have been typed since. */
  const readUrlRef = useRef<string | null>(null);
  // A listing is always for the sponsor's own company (listingCompany.ts).
  const ownCompany = useUserProfileStore(
    (state) => state.data.professional.company,
  );
  const workEmail = useUserProfileStore(
    (state) => state.data.personal.workEmail,
  );

  // Reset to a clean slate every time the flow is (re)opened.
  useEffect(() => {
    if (visible) {
      setStep("url");
      setUrl("");
      setNormalizedUrl("");
      setScraped(null);
      setFields(EMPTY_FIELDS);
      setInsightAnswers([]);
      setCompanyCheck({ status: "ok" });
      readRef.current = EMPTY_FIELDS;
      draftRef.current = EMPTY_FIELDS;
      readUrlRef.current = null;
    }
  }, [visible]);

  if (!visible) return null;

  const edited = () => !sameFields(draftRef.current, readRef.current);

  const handleClose = () =>
    confirmDiscard(
      // A publish on its way isn't lost by closing.
      !published &&
        !isPublishing &&
        (edited() || insightAnswers.some((a) => a.answer.trim().length > 0)),
      "Discard this role?",
      onClose,
    );

  const handleUrlContinue = (link?: string) => {
    const next = link ?? url;
    const nextUrl = normalizeUrl(next.trim());
    setUrl(next);
    // Same link, already fixed up: reading it again would undo their edits.
    if (scraped && nextUrl === readUrlRef.current && edited()) {
      setStep("review");
      return;
    }
    setNormalizedUrl(nextUrl);
    setStep("fetching");
  };

  const handleScraped = (data: ScrapedJobData) => {
    setScraped(data);
    readUrlRef.current = normalizedUrl;
    const source = data.structured?.companySource;
    setCompanyCheck(
      checkListingCompany({
        ownCompany: ownCompany || "",
        workEmail,
        url: data.url || normalizedUrl,
        scrapedCompany: decodeHtmlEntities(data.structured?.company || ""),
        scrapedCompanySource:
          source === "posting" || source === "site" ? (source as CompanySource) : null,
      }),
    );
    const read: EditableJobFields = {
      title: decodeHtmlEntities(data.structured?.title || "").trim(),
      // Never the page's company: the listing is for the sponsor's own.
      company: (ownCompany || "").trim(),
      // A remote posting with no place says so in the field, where it can
      // be seen and changed.
      location:
        decodeHtmlEntities(data.structured?.location || "") ||
        (data.structured?.remote === "true" ? "Remote" : ""),
      salary: scrapedPay(data.structured),
      type: parseEmploymentType(data.structured?.employmentType),
      // JSON-LD descriptions often arrive with inline HTML — strip it before
      // the sponsor sees it in the review editor.
      description: cleanListingText(data.structured?.description),
    };
    readRef.current = read;
    draftRef.current = read;
    setFields(read);
    setStep("review");
  };

  const handleReviewContinue = (next: EditableJobFields) => {
    draftRef.current = next;
    setFields(next);
    setStep("insights");
  };

  const handlePublish = () => {
    onPublish({
      url: scraped?.url ?? normalizedUrl,
      // The sponsor's company, whatever the page said. The server
      // enforces the same rule.
      structured: buildStructured(fields, ownCompany || "", scraped?.structured),
      canRefer: true,
      rawText: scraped?.rawText ?? "",
      insights: promptAnswersToInsights(insightAnswers),
    });
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={published ? onDone : handleClose}>
      <SafeAreaView style={styles.safeArea}>
        {/* One keyboard-avoider for the whole flow, sitting exactly
            insets.top below the real screen top — KAV measures its frame
            relative to its parent, so it needs that offset to compute the
            true keyboard overlap. Individual steps must NOT nest their own
            KeyboardAvoidingView or the padding doubles up. */}
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={insets.top}
        >
        {published ? (
          <CreateJobSuccessScreen
            visible
            jobTitle={fields.title}
            onDone={onDone}
          />
        ) : (
          // One cap for the whole flow — every step below is a full-screen
          // `flex:1` view that otherwise stretches to the Modal's full
          // width (~984pt on an iPad Pro 13"). Capping here, at the flow
          // root, covers all four steps (URL input, the scraping preview
          // card, the review fields, insights) in one place instead of
          // each step wrapping itself.
          <ScreenContainer variant="form" style={styles.flex}>
            <CreateJobUrlScreen
              visible={step === "url"}
              url={url}
              onSetUrl={setUrl}
              onContinue={handleUrlContinue}
              onClose={handleClose}
            />
            <CreateJobFetchingScreen
              visible={step === "fetching"}
              url={normalizedUrl}
              onContinue={handleScraped}
              onBack={() => setStep("url")}
              onClose={handleClose}
            />
            <CreateJobReviewScreen
              visible={step === "review"}
              initial={fields}
              wasAutoFilled={!!scraped?.structured}
              companyCheck={companyCheck}
              onChange={(next) => {
                draftRef.current = next;
              }}
              onContinue={handleReviewContinue}
              onBack={() => {
                setFields(draftRef.current);
                setStep("url");
              }}
              onClose={handleClose}
            />
            <CreateJobInsightsScreen
              visible={step === "insights"}
              jobTitle={fields.title}
              answers={insightAnswers}
              onChangeAnswers={setInsightAnswers}
              isPublishing={isPublishing}
              onPublish={handlePublish}
              onBack={() => setStep("review")}
              onClose={handleClose}
            />
          </ScreenContainer>
        )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.paper },
  flex: { flex: 1 },
});
