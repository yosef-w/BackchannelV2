// OpenRoles — the "Open at {company}" half of My Roles, plus the first step
// a brand-new sponsor sees in its place (2026-12 redesign).
//
// Rows, not cards: these aren't the sponsor's yet, so they stay light — a
// title, a line of detail and an outlined Sponsor. No logo (it's always
// their company). Roles they already sponsor are left out; they're above.

import type { AtsOrganization } from "@/lib/api";
import { ChevronRight, Link2, Search, X } from "@/components/ui/icons";
import type { Job } from "@/types/jobs";
import React from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { CompanyLogo } from "@/components/ui/CompanyLogo";
import { PressableScale } from "@/components/ui/PressableScale";
import { AndroidInputFix, Colors, Fonts, Glass } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";

export function openRoleMeta(job: Job): string {
  const pay = job.salary || "";
  return [job.location, job.workArrangement === "Remote" && !/remote/i.test(job.location || "") ? "Remote" : "", pay]
    .filter(Boolean)
    .join(" · ");
}

export function OpenRoleRow({
  job,
  first,
  onSponsor,
  onOpen,
}: {
  job: Job;
  first?: boolean;
  onSponsor: () => void;
  onOpen: () => void;
}) {
  const meta = openRoleMeta(job);
  return (
    <View style={[styles.row, !first && styles.rowRule]}>
      <TouchableOpacity
        style={styles.rowText}
        onPress={onOpen}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={[job.title, meta].filter(Boolean).join(", ")}
        accessibilityHint="Opens the full posting"
      >
        <Text style={styles.rowTitle} numberOfLines={2}>
          {job.title}
        </Text>
        {!!meta && (
          <Text style={styles.rowMeta} numberOfLines={1}>
            {meta}
          </Text>
        )}
      </TouchableOpacity>
      <PressableScale
        onPress={onSponsor}
        pressedScale={0.95}
        style={styles.sponsorBtn}
        accessibilityRole="button"
        accessibilityLabel={`Sponsor ${job.title}`}
      >
        <Text style={styles.sponsorText}>Sponsor</Text>
      </PressableScale>
    </View>
  );
}

/** "Not listed? Paste a job link" — the create flow's front door. */
export function PasteLinkRow({ onPress }: { onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      pressedScale={0.98}
      style={styles.pasteRow}
      accessibilityRole="button"
      accessibilityLabel="Not listed? Paste a job link"
    >
      <View style={styles.pasteIcon}>
        <Link2 size={16} color={Colors.ink} strokeWidth={2.2} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.pasteTitle}>Not listed? Paste a job link</Text>
        <Text style={styles.pasteSub}>We&apos;ll read the posting and fill it in</Text>
      </View>
      <ChevronRight size={16} color={Colors.faint} />
    </PressableScale>
  );
}

/** A brand-new sponsor's first step, where their list would be. */
export function FirstRoleCard({
  suggestions,
  onSponsor,
  onOpen,
  onPasteLink,
}: {
  suggestions: Job[];
  onSponsor: (job: Job) => void;
  onOpen: (job: Job) => void;
  onPasteLink: () => void;
}) {
  return (
    <View>
      <View style={styles.firstCard}>
        <Text style={styles.eyebrow}>START HERE</Text>
        <Text style={styles.firstTitle} accessibilityRole="header">
          Put your name on a role you&apos;d refer for.
        </Text>
        <Text style={styles.firstBody}>
          Applicants who fit will ask you. You decide who you connect with,
          and nothing goes out without you.
        </Text>
        {suggestions.length > 0 && (
          <View style={styles.firstRows}>
            {suggestions.map((job, i) => (
              <OpenRoleRow
                key={job.id}
                job={job}
                first={i === 0}
                onSponsor={() => onSponsor(job)}
                onOpen={() => onOpen(job)}
              />
            ))}
          </View>
        )}
      </View>
      <PasteLinkRow onPress={onPasteLink} />
    </View>
  );
}

export function OpenRolesSection({
  jobs,
  totalOpen,
  company,
  searchQuery,
  onSetSearchQuery,
  displayLimit,
  onLoadMore,
  onSponsor,
  onOpen,
  onPasteLink,
  companySuggestions,
  applyingCompany,
  onApplyCompany,
  eyebrow,
  hidePasteLink = false,
  hasMore = false,
  searching = false,
  allSponsored = false,
}: {
  /** Open roles not yet sponsored by this sponsor, already filtered by search. */
  jobs: Job[];
  /** How many are open before search, for the header. */
  totalOpen: number;
  company: string;
  searchQuery: string;
  onSetSearchQuery: (q: string) => void;
  displayLimit: number;
  onLoadMore: () => void;
  onSponsor: (job: Job) => void;
  onOpen: (job: Job) => void;
  onPasteLink: () => void;
  companySuggestions: AtsOrganization[];
  applyingCompany: string | null;
  onApplyCompany: (organization: string) => void;
  /** Overrides "OPEN AT X" (first run says "MORE OPEN AT X"). */
  eyebrow?: string;
  /** First run already offers the paste link in its own card. */
  hidePasteLink?: boolean;
  /** The company has more open roles than were loaded; search still finds
   * them, so the count reads "200+". */
  hasMore?: boolean;
  /** A search for those is still running. */
  searching?: boolean;
  /** Roles were found here, and every one is already the sponsor's. */
  allSponsored?: boolean;
}) {
  const at = company.trim() || "your company";
  const label = eyebrow ?? `OPEN AT ${at.toUpperCase()}`;

  // Nothing listed for their company name: likely a typo or a naming
  // mismatch — offer one-tap corrections before anything else.
  if (totalOpen === 0) {
    return (
      <View style={styles.section}>
        <Text style={styles.eyebrow}>{label}</Text>
        {allSponsored ? (
          <Text style={styles.quiet}>You&apos;re sponsoring every open role at {at}.</Text>
        ) : companySuggestions.length > 0 ? (
          <View style={styles.didYouMean}>
            <Text style={styles.dymTitle}>
              We can&apos;t find open roles for &ldquo;{at}&rdquo;. Did you mean one of these?
            </Text>
            {companySuggestions.map((org, i) => {
              const applying = applyingCompany === org.organization;
              return (
                <TouchableOpacity
                  key={org.organization}
                  style={[styles.dymRow, i > 0 && styles.rowRule]}
                  activeOpacity={0.7}
                  disabled={!!applyingCompany}
                  onPress={() => onApplyCompany(org.organization)}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${org.organization}`}
                >
                  <CompanyLogo
                    logoUrl={org.logo_url ?? undefined}
                    name={org.organization}
                    size={34}
                    borderRadius={10}
                    initialFontSize={15}
                  />
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {org.organization}
                    </Text>
                    {org.job_count > 0 && (
                      <Text style={styles.rowMeta}>
                        {org.job_count} open {org.job_count === 1 ? "role" : "roles"}
                      </Text>
                    )}
                  </View>
                  {applying ? (
                    <ActivityIndicator size="small" color={Colors.ink} />
                  ) : (
                    <ChevronRight size={16} color={Colors.faint} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        ) : (
          <Text style={styles.quiet}>
            We can&apos;t see open roles at {at} yet. Paste a link from its
            careers page and we&apos;ll add it.
          </Text>
        )}
        {!hidePasteLink && <PasteLinkRow onPress={onPasteLink} />}
      </View>
    );
  }

  return (
    <View style={styles.section}>
      <View style={styles.headRow}>
        <Text style={styles.eyebrow} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.headCount}>{hasMore ? `${totalOpen}+` : totalOpen}</Text>
      </View>
      <View style={styles.searchWrap}>
        <Search size={15} color={Colors.muted} />
        <TextInput
          style={styles.searchInput}
          placeholder={
            hasMore
              ? "Search every role by title or city"
              : `Search ${totalOpen} ${totalOpen === 1 ? "role" : "roles"} by title or city`
          }
          placeholderTextColor={Colors.muted}
          value={searchQuery}
          onChangeText={onSetSearchQuery}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search open roles"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity
            onPress={() => onSetSearchQuery("")}
            hitSlop={hitSlopTo44(16, 16)}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <X size={15} color={Colors.muted} />
          </TouchableOpacity>
        )}
      </View>

      {jobs.length === 0 ? (
        <Text style={styles.quiet}>
          {searchQuery.trim()
            ? searching
              ? "Searching…"
              : "No open roles match that."
            : `You're sponsoring every open role at ${at}.`}
        </Text>
      ) : (
        jobs.slice(0, displayLimit).map((job, i) => (
          <OpenRoleRow
            key={job.id}
            job={job}
            first={i === 0}
            onSponsor={() => onSponsor(job)}
            onOpen={() => onOpen(job)}
          />
        ))
      )}
      {jobs.length > displayLimit && (
        <TouchableOpacity
          style={styles.more}
          onPress={onLoadMore}
          accessibilityRole="button"
        >
          <Text style={styles.moreText}>
            Show more · {jobs.length - displayLimit} left
          </Text>
        </TouchableOpacity>
      )}
      <View style={styles.pasteGap} />
      {!hidePasteLink && <PasteLinkRow onPress={onPasteLink} />}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  section: { marginTop: 22 },
  headRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  eyebrow: {
    flexShrink: 1,
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 2,
    color: Colors.muted,
  },
  headCount: { fontFamily: Fonts.serif, fontSize: 17, color: Colors.muted },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 44,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    marginTop: 4,
  },
  searchInput: {
    flex: 1,
    fontFamily: Fonts.sansMedium,
    fontSize: 15,
    color: Colors.ink,
    paddingVertical: 0,
    ...AndroidInputFix,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 15, lineHeight: 20, color: Colors.ink },
  rowMeta: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted },
  sponsorBtn: {
    minHeight: 34,
    paddingHorizontal: 15,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  sponsorText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
  more: { alignItems: "center", paddingVertical: 14 },
  moreText: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.body },
  quiet: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.body,
    paddingVertical: 16,
  },
  pasteGap: { height: 10 },
  pasteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginTop: 10,
  },
  pasteIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Glass.onPaper,
    alignItems: "center",
    justifyContent: "center",
  },
  pasteTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 14.5, color: Colors.ink },
  pasteSub: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted, marginTop: 1 },
  firstCard: {
    backgroundColor: Glass.group,
    borderRadius: 24,
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 6,
    marginTop: 16,
  },
  firstTitle: { fontFamily: Fonts.serif, fontSize: 25, lineHeight: 29, color: Colors.ink, marginTop: 8 },
  firstBody: { fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20, color: Colors.body, marginTop: 6 },
  firstRows: { marginTop: 8 },
  didYouMean: { backgroundColor: Glass.group, borderRadius: 20, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, marginTop: 10 },
  dymTitle: { fontFamily: Fonts.sansMedium, fontSize: 14, lineHeight: 20, color: Colors.body, marginBottom: 6 },
  dymRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
});
