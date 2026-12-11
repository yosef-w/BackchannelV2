import type { PromptAnswer } from "@/components/ui/PromptsIntake";
import { cleanJobText } from "@/components/jobs/jobTransforms";
import { ScreenContainer } from "@/components/ui/ScreenContainer";
import { normalizeUrl } from "@/lib/validation";
import { Colors } from "@/constants/theme";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import React, { useEffect, useState } from "react";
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
import { CreateJobFetchingScreen, type ScrapedJobData } from "./CreateJobFetchingScreen";
import { CreateJobReviewScreen, type EditableJobFields } from "./CreateJobReviewScreen";
import { CreateJobUrlScreen } from "./CreateJobUrlScreen";
import {
    checkListingCompany,
    type CompanySource,
    type ListingCompanyCheck,
} from "./listingCompany";

type Step = "url" | "fetching" | "review" | "insights";

export interface CreateJobPublishPayload {
  url: string;
  structured: Record<string, string | null> | null;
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
    }
  }, [visible]);

  if (!visible) return null;

  const handleUrlContinue = (link?: string) => {
    const next = link ?? url;
    setUrl(next);
    setNormalizedUrl(normalizeUrl(next.trim()));
    setStep("fetching");
  };

  const handleScraped = (data: ScrapedJobData) => {
    setScraped(data);
    const source = data.structured?.companySource;
    setCompanyCheck(
      checkListingCompany({
        ownCompany: ownCompany || "",
        workEmail,
        url: data.url || normalizedUrl,
        scrapedCompany: data.structured?.company,
        scrapedCompanySource:
          source === "posting" || source === "site" ? (source as CompanySource) : null,
      }),
    );
    setFields({
      title: data.structured?.title || "",
      // Never the page's company: the listing is for the sponsor's own.
      company: (ownCompany || "").trim(),
      location: data.structured?.location || "",
      salary: data.structured?.salary || "",
      type: formatEmploymentType(data.structured?.employmentType ?? null),
      // JSON-LD descriptions often arrive with inline HTML — strip it before
      // the sponsor sees it in the review editor.
      description: cleanJobText(data.structured?.description),
    });
    setStep("review");
  };

  const handleReviewContinue = (edited: EditableJobFields) => {
    setFields(edited);
    setStep("insights");
  };

  const handlePublish = () => {
    onPublish({
      url: scraped?.url ?? normalizedUrl,
      structured: {
        title: fields.title || null,
        // The sponsor's company, whatever the page said. The server
        // enforces the same rule.
        company: (ownCompany || "").trim() || null,
        location: fields.location || null,
        description: fields.description || null,
        employmentType: fields.type || null,
        salary: fields.salary || null,
        datePosted: scraped?.structured?.datePosted ?? null,
      },
      rawText: scraped?.rawText ?? "",
      insights: promptAnswersToInsights(insightAnswers),
    });
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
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
              onClose={onClose}
            />
            <CreateJobFetchingScreen
              visible={step === "fetching"}
              url={normalizedUrl}
              onContinue={handleScraped}
              onBack={() => setStep("url")}
              onClose={onClose}
            />
            <CreateJobReviewScreen
              visible={step === "review"}
              initial={fields}
              wasAutoFilled={!!scraped?.structured}
              companyCheck={companyCheck}
              onContinue={handleReviewContinue}
              onBack={() => setStep("url")}
              onClose={onClose}
            />
            <CreateJobInsightsScreen
              visible={step === "insights"}
              jobTitle={fields.title}
              answers={insightAnswers}
              onChangeAnswers={setInsightAnswers}
              isPublishing={isPublishing}
              onPublish={handlePublish}
              onBack={() => setStep("review")}
              onClose={onClose}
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

/** Rough employment-type label from JSON-LD's SCREAMING_SNAKE_CASE enum. */
function formatEmploymentType(raw: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
