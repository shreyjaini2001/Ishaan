import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { View, ScrollView, useWindowDimensions } from "react-native";
import {
  C,
  ui,
  Txt,
  Brand,
  Button,
  Field,
  Select,
  Pill,
  Sheet,
  Check,
  Empty,
} from "./ui";
import { ProfileForm } from "./forms";
import { ConnectedMedia, ConnectedPortrait } from "./connected-media";
import { ConnectedFamily } from "./connected-family";
import { ConnectedCatalogues } from "./catalogue-ui";
import { catalogueTr } from "./catalogue-i18n";
import { catalogueLabel, INITIAL_PARIVAARS, resolveParivaar } from "./catalogue.mjs";
import { familyTr } from "./family-i18n";
import { connectedTr } from "./connected-i18n";
import { relationshipLabel } from "./i18n";
import { ageAt } from "./domain.mjs";
import { displayText, formatNumber, formatHeight, formatPhone } from "./display.mjs";
import { ageFilterOptions, heightFilterOptions, setFilterBound } from "./filter-options.mjs";
import { ProfileExtrasDetails } from "./profile-extras-ui";
import { candidateDisplayName, ProfileDetailsSummary } from "./profile-details-ui";
import { profileDetailFieldLabel } from "./profile-details-i18n";
import { galleryFieldLabel } from "./gallery-ui";
import { profileExtraFieldLabel } from "./profile-extras-i18n";
import { groupInterestPings, pingDirection } from "./inbox.mjs";
import { InterestGroupHeader, InterestDirection, InterestPrivacyHelp } from "./inbox-ui";
import { ConnectedNotifications } from "./notification-center";
import { ConnectedShortReplySheet } from "./short-replies";
import { replyTr } from "./short-reply-i18n";
import { AdminWorkspace, SupportWorkspace } from "./staff-ui";
import { staffTr } from "./staff-i18n";

const levels = ["reader", "restricted", "full"];
const managerRelations = [
  "father",
  "mother",
  "brother",
  "sister",
  "mama",
  "mausi",
  "relative",
];
const templates = ["interest", "call", "contact"];

function profileParivaarLabel(profile: any, branch: string, entries: any[], lang: string) {
  const value = branch === "dada" ? profile.family : profile.branches?.[branch];
  if (!value || value === "Unknown") return catalogueTr(lang, "unknown");
  const entry = profile.familyIds && Object.hasOwn(profile.familyIds, branch)
    ? entries.find(item => item.id === profile.familyIds[branch])
    : resolveParivaar(entries, value);
  return entry ? catalogueLabel(entry, lang) : value;
}

/** Server projections are the only authority in connected mode; drafts stay in this component's memory. */
export default function ConnectedApp({
  session,
  lang,
  onLanguage,
  onExit,
}: any) {
  const state: any = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  const t = (key: string) => connectedTr(lang, key);
  const d = (value: any) => displayText(value, lang);
  const n = (value: any) => formatNumber(value, lang);
  const { width } = useWindowDimensions();
  const wide = width >= 860;
  const [tab, setTab] = useState("discover");
  const [familyCandidateId, setFamilyCandidateId] = useState("");
  const [catalogueName, setCatalogueName] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [prepared, setPrepared] = useState<any>(null);
  const [editDrafts, setEditDrafts] = useState<Record<string, any>>({});
  const [form, setForm] = useState<any>(null);
  const [fileSelection, setFileSelection] = useState<{
    candidateId: string;
    scope: number;
  } | null>(null);
  const [query, setQuery] = useState<any>({ q: "" });
  const [filterOpen, setFilterOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [request, setRequest] = useState({
    candidateId: "",
    relation: "father",
    level: "restricted",
    relationDetails: "",
  });
  const [grantLevels, setGrantLevels] = useState<Record<string, string>>({});
  const [publishWithGrant, setPublishWithGrant] = useState<
    Record<string, boolean>
  >({});
  const [recipientId, setRecipientId] = useState("");
  const [templateId, setTemplateId] = useState("interest");
  const [replyPing, setReplyPing] = useState<any>(null);
  const lastAction = useRef<null | (() => Promise<any>)>(null);
  const previousAccount = useRef<string | null>(null);
  const busy = !!state.busy;
  const isReady = state.phase === "ready";
  const isMember = isReady && state.membership === "member";
  const staffRoles: string[] = (state.staffRoles ?? []).filter((role: string) => ["catalogue_reviewer", "matchmaker"].includes(role));
  const staffRoleKey = [...staffRoles].sort().join("|");
  const isStaff = isReady && staffRoles.length > 0;
  const mediaScope = state.mediaScope;
  const represented = state.represented ?? [];
  const current = represented.find(
    (entry: any) => entry.profile.id === state.selectedCandidateId,
  );
  const formIsCurrent =
    !!form &&
    form.ownerAccountId === (state.account?.id ?? null) &&
    (!form.id ||
      represented.some(
        (entry: any) => entry.profile.id === form.id && entry.permissions.edit,
      ));
  const formProfile = represented.find((entry: any) => entry.profile.id === form?.id)?.profile;
  const fileEntry = isMember && fileSelection?.scope === mediaScope
    ? represented.find((entry: any) =>
        entry.profile.id === fileSelection?.candidateId && entry.permissions.edit
      )
    : null;
  const canReviewBiodata = () => {
    const live = session.getSnapshot();
    if (!form || live.phase !== "ready" || live.mediaScope !== mediaScope || live.account?.id !== form.ownerAccountId)
      return false;
    return form.id ? live.account.candidateId === form.id : !live.account.candidateId;
  };
  const options = (keys: string[], allowEmpty = false) => [
    ...(allowEmpty ? [{ value: "", label: t("any") }] : []),
    ...keys.map((value) => ({ value, label: d(t(value)) })),
  ];
  const label = (person: any) =>
    relationshipLabel(
      lang,
      person.name,
      person.relation,
      person.candidateName,
      person.relationDetails,
    );
  const chosenRecipient = state.interest?.recipients?.find(
    (person: any) => person.id === recipientId,
  );

  function clearPrivateUi() {
    setPrepared(null);
    setEditDrafts({});
    setForm(null);
    setFileSelection(null);
    setQuery({ q: "" });
    setRequestOpen(false);
    setRequest({
      candidateId: "",
      relation: "father",
      level: "restricted",
      relationDetails: "",
    });
    setGrantLevels({});
    setPublishWithGrant({});
    setRecipientId("");
    setTemplateId("interest");
    setCode("");
    setPhone("");
    setName("");
    setNotice("");
    setFilterOpen(false);
    setTab("discover");
    setFamilyCandidateId("");
    setCatalogueName("");
    setReplyPing(null);
    lastAction.current = null;
  }
  useEffect(() => {
    const next = state.account?.id ?? null;
    if (previousAccount.current && previousAccount.current !== next)
      clearPrivateUi();
    previousAccount.current = next;
    if (next && isStaff && represented.length === 0) setTab("staff");
    else if (next && state.membership === "setup") setTab("profiles");
    else setTab(previous => previous === "staff" && !isStaff ? "discover" : previous);
  }, [state.account?.id, state.membership, staffRoleKey, represented.length]);
  useEffect(() => {
    if (form && !formIsCurrent) setForm(null);
    setEditDrafts((old) => {
      const allowed = Object.fromEntries(
        Object.entries(old).filter(([id]) =>
          represented.some(
            (entry: any) => entry.profile.id === id && entry.permissions.edit,
          ),
        ),
      );
      return Object.keys(allowed).length === Object.keys(old).length
        ? old
        : allowed;
    });
  }, [state.account?.id, state.represented, formIsCurrent]);
  useEffect(() => {
    setRecipientId(state.interest?.recipients?.[0]?.id ?? "");
    setTemplateId("interest");
  }, [state.interest?.fromCandidateId, state.interest?.toCandidateId]);

  async function run(action: () => Promise<any>, success?: string) {
    if (busy) return null;
    lastAction.current = () => run(action, success);
    setNotice("");
    const result = await action();
    if (result)
      lastAction.current =
        session.getSnapshot().error?.code === "refresh_failed"
          ? () => run(() => session.refresh())
          : null;
    if (result && success) setNotice(t(success));
    return result;
  }
  async function leave(exit = false) {
    clearPrivateUi();
    await session.logout();
    if (exit) onExit();
  }
  function startEdit(profile?: any) {
    session.clearError();
    setForm(
      profile
        ? {
            initial: editDrafts[profile.id] ?? {
              ...profile,
              primaryDemo: true,
            },
            id: profile.id,
            ownerAccountId: state.account?.id ?? null,
          }
        : { initial: prepared, ownerAccountId: state.account?.id ?? null },
    );
  }
  async function submitForm(draft: any) {
    if (!isReady) {
      setPrepared(draft);
      setForm(null);
      setNotice(t("draftReady"));
      return;
    }
    const result = await run(
      () => session.saveProfile(draft, form?.id),
      form?.id ? "changesSaved" : "pausedCreated",
    );
    if (result) {
      if (form?.id)
        setEditDrafts((old) => {
          const next = { ...old };
          delete next[form.id];
          return next;
        });
      else setPrepared(null);
      setForm(null);
      setTab("profiles");
    }
  }
  function errorMessage() {
    if (!state.error) return "";
    const localized = t(state.error.code);
    return localized === state.error.code ? t("errorGeneric") : localized;
  }
  function ErrorNotice() {
    return state.error ? (
      <View
        accessibilityRole="alert"
        style={{
          backgroundColor: "#FFF0EE",
          borderRadius: 12,
          padding: 16,
          gap: 10,
        }}
      >
        <Txt style={{ color: C.error }}>{errorMessage()}</Txt>
        {!!state.error.fields?.length && (
          <Txt style={ui.small}>
            {t("fixFields")}:{" "}
            {state.error.fields
              .map((field: string) => {
                const extraLabel = profileExtraFieldLabel(lang, field) ?? profileDetailFieldLabel(lang, field) ?? galleryFieldLabel(lang, field);
                if (extraLabel) return extraLabel;
                const key =
                  field.split(".").find((part) => !/^\d+$/.test(part)) ??
                  "invalid";
                return t(key) === key ? t("invalid") : t(key);
              })
              .join(", ")}
          </Txt>
        )}
        <View style={ui.wrap}>
          {!!lastAction.current && (
            <Button
              variant="outline"
              disabled={busy}
              onPress={() => lastAction.current?.()}
            >
              {t("retry")}
            </Button>
          )}
          <Button variant="soft" onPress={() => session.clearError()}>
            {t("close")}
          </Button>
        </View>
      </View>
    ) : null;
  }
  function renderProfileCard(profile: any, managed?: any) {
    const saved = state.saved?.some((p: any) => p.id === profile.id);
    const contact =
      profile.contacts?.find((c: any) => c.preferred) ?? profile.contacts?.[0];
    return (
      <View
        key={profile.id}
        style={[
          ui.card,
          {
            gap: 16,
            padding: width < 500 ? 16 : 22,
            width: wide && !managed ? "49%" : "100%",
          },
        ]}
      >
        <View style={[ui.row, { alignItems: "flex-start", gap: 16 }]}>
          <ConnectedPortrait
            lang={lang}
            session={session}
            scope={mediaScope}
            profile={profile}
            fileId={profile.primaryPhotoId}
            width={width < 500 ? 90 : 114}
            height={width < 500 ? 112 : 140}
            label={`${candidateDisplayName(profile, lang)} · ${t(profile.primaryPhotoId ? "mainPhoto" : profile.primaryDemo === true ? "sampleLabel" : "servicePhoto")}`}
          />
          <View style={{ flex: 1, gap: 5 }}>
            <Txt style={ui.small}>
              {profile.id}
              {managed ? ` · ${t(profile.status)}` : ""}
            </Txt>
            <Txt accessibilityRole="header" style={ui.h2}>
              {candidateDisplayName(profile, lang)}
            </Txt>
            <Txt style={ui.label}>
              {[
                ageAt(profile.dob) === null
                  ? ""
                  : `${n(ageAt(profile.dob))} ${t("years")}`,
                profile.height ? formatHeight(profile.height, lang) : "",
                d(profile.city),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Txt>
            <Txt style={ui.small}>
              {t("father")}: {candidateDisplayName(profile, lang, "father") || t("unknown")}
            </Txt>
            <Txt style={ui.small}>
              {t("mother")}: {candidateDisplayName(profile, lang, "mother") || t("unknown")}
            </Txt>
            <Txt style={ui.label}>
              {d(profile.job) || t(profile.work)} ·{" "}
              {profileParivaarLabel(profile, "dada", state.parivaars ?? [], lang)}
            </Txt>
          </View>
        </View>
        {contact && (
          <View style={{ gap: 2 }}>
            <Txt style={ui.small}>
              {relationshipLabel(
                lang,
                contact.name,
                contact.relation,
                profile.name,
                contact.relationDetails,
              )}
            </Txt>
            <Txt>
              {formatPhone(contact.phone, lang)}
              {contact.whatsapp ? " · WhatsApp" : ""}
            </Txt>
          </View>
        )}
        <View style={ui.wrap}>
          <Button
            variant="outline"
            disabled={busy}
            onPress={() => run(() => session.openProfile(profile.id))}
          >
            {t("viewProfile")}
          </Button>
          {!managed && (
            <Button
              variant="soft"
              disabled={busy}
              onPress={() => run(() => session.toggleSaved(profile.id, !saved))}
            >
              {t(saved ? "unsave" : "save")}
            </Button>
          )}
          {managed?.permissions.edit && (
            <>
              <Button variant="soft" disabled={busy} onPress={() => startEdit(profile)}>
                {t("edit")}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onPress={() => setFileSelection({ candidateId: profile.id, scope: mediaScope })}
              >
                {t("manageProfileFiles")}
              </Button>
            </>
          )}
          {managed?.permissions.publish && (
            <Button
              disabled={busy || (profile.status !== "active" && !profile.primaryPhotoId && profile.primaryDemo !== true)}
              onPress={() =>
                run(
                  () =>
                    session.setStatus(
                      profile.id,
                      profile.status === "active" ? "paused" : "active",
                    ),
                  "changesSaved",
                )
              }
            >
              {t(profile.status === "active" ? "pause" : "publishProfile")}
            </Button>
          )}
        </View>
        {managed?.permissions.publish && profile.status !== "active" && !profile.primaryPhotoId && profile.primaryDemo !== true && <Txt style={ui.small}>{t("addPersonalBeforePublish")}</Txt>}
        {managed && (
          <Txt style={ui.small}>
            {relationshipLabel(
              lang,
              state.account.name,
              managed.relation,
              profile.name,
              managed.relationDetails,
            )}{" "}
            · {t(managed.level === "candidate" ? "self" : managed.level)}
          </Txt>
        )}
      </View>
    );
  }

  const grantsView = (
    <View style={{ gap: 16 }}>
      <Txt accessibilityRole="header" style={ui.h2}>
        {t("accessRequests")}
      </Txt>
      {!state.grants?.length && <Txt style={ui.body}>{t("noGrants")}</Txt>}
      {(state.grants ?? []).map((grant: any) => {
        const target = represented.find(
          (entry: any) => entry.profile.id === grant.candidateId,
        );
        const canApprove = !!target?.permissions.approve;
        const level = grantLevels[grant.id] ?? grant.level;
        return (
          <View key={grant.id} style={[ui.card, { gap: 12 }]}>
            <Txt style={ui.h3}>
              {relationshipLabel(
                lang,
                grant.memberName,
                grant.relation,
                target?.profile.name ?? grant.candidateId,
                grant.relationDetails,
              )}
            </Txt>
            <Txt style={ui.label}>
              {grant.candidateId} · {t(grant.level)} · {t(grant.status)}
            </Txt>
            {canApprove && ["pending", "approved"].includes(grant.status) && (
              <>
                <Select
                  label={t("requestedLevel")}
                  value={level}
                  options={options(levels)}
                  onChange={(v: string) =>
                    setGrantLevels({ ...grantLevels, [grant.id]: v })
                  }
                />
                {target.profile.status === "paused" && (!!target.profile.primaryPhotoId || target.profile.primaryDemo === true) && (
                  <Check
                    label={t("publishWithApproval")}
                    value={!!publishWithGrant[grant.id]}
                    onChange={(v: boolean) =>
                      setPublishWithGrant({
                        ...publishWithGrant,
                        [grant.id]: v,
                      })
                    }
                  />
                )}
                {target.profile.status === "paused" && !target.profile.primaryPhotoId && target.profile.primaryDemo !== true && <Txt style={ui.small}>{t("addPersonalBeforePublish")}</Txt>}
                <View style={ui.wrap}>
                  <Button
                    disabled={busy}
                    onPress={() =>
                      run(
                        () =>
                          session.decideGrant(grant.id, {
                            status: "approved",
                            level,
                            publish: !!publishWithGrant[grant.id],
                          }),
                        "grantUpdated",
                      )
                    }
                  >
                    {t(grant.status === "approved" ? "saveChanges" : "approve")}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onPress={() =>
                      run(
                        () =>
                          session.decideGrant(grant.id, {
                            status:
                              grant.status === "pending"
                                ? "declined"
                                : "revoked",
                            level,
                          }),
                        "grantUpdated",
                      )
                    }
                  >
                    {t(grant.status === "pending" ? "decline" : "revoke")}
                  </Button>
                </View>
              </>
            )}
          </View>
        );
      })}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View
        style={{
          backgroundColor: C.white,
          borderBottomWidth: 1,
          borderColor: C.line,
          paddingHorizontal: wide ? 32 : 18,
          paddingVertical: 16,
          gap: 14,
        }}
      >
        <View
          style={[
            ui.row,
            { justifyContent: "space-between", flexWrap: "wrap" },
          ]}
        >
          <Brand small lang={lang} />
          <View style={ui.wrap}>
            {isReady && <ConnectedNotifications key={`${state.account.id}:${state.mediaScope}`} lang={lang} session={session} onOpen={async (item: any) => {
              const loaded = await run(() => session.loadPing(item.pingId));
              if (loaded) {
                setTab("interests");
                if (item.type === "message") setReplyPing(loaded.ping);
              }
            }} />}
            <Pill active={lang === "en"} onPress={() => onLanguage("en")}>
              English
            </Pill>
            <Pill active={lang === "hi"} onPress={() => onLanguage("hi")}>
              हिन्दी
            </Pill>
            <Button variant="outline" onPress={() => leave(true)}>
              {t("exitConnected")}
            </Button>
          </View>
        </View>
        {isReady && (
          <View
            style={[
              ui.row,
              { justifyContent: "space-between", flexWrap: "wrap" },
            ]}
          >
            <View style={{ gap: 3 }}>
              <Txt style={ui.label}>{t("signedInAs")}</Txt>
              <Txt style={ui.h3}>{d(state.account?.name)}</Txt>
            </View>
            <Button variant="outline" onPress={() => leave()}>
              {t("signOut")}
            </Button>
          </View>
        )}
        {isReady && (
          <View style={ui.wrap}>
            {[...(isMember
              ? ["discover", "saved", "family", "interests", "profiles", "catalogue"]
              : ["profiles", "interests", "catalogue"]
            ), "support", ...(isStaff ? ["staff"] : [])].map((key) => (
              <Pill
                key={key}
                active={tab === key}
                onPress={() => {
                  setTab(key);
                  if (key === "family") setFamilyCandidateId("");
                  if (key === "catalogue") setCatalogueName("");
                  setNotice("");
                  if (key === "interests") run(() => session.loadPings());
                }}
              >
                {key === "catalogue" ? catalogueTr(lang, "title") : key === "staff" ? staffTr(lang, "admin") : key === "support" ? staffTr(lang, "help") : t(key)}
              </Pill>
            ))}
          </View>
        )}
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          alignItems: "center",
          padding: wide ? 32 : 18,
          paddingBottom: 60,
        }}
      >
        <View style={{ width: "100%", maxWidth: 1120, gap: 22 }}>
          <View
            style={{
              padding: 18,
              borderRadius: 14,
              backgroundColor: C.soft,
              gap: 6,
            }}
          >
            <Txt style={ui.h3}>{t("connectedTitle")}</Txt>
            <Txt style={ui.body}>{t("connectedHelp")}</Txt>
          </View>
          <ErrorNotice />
          {!!notice && (
            <Txt
              accessibilityLiveRegion="polite"
              style={{
                padding: 14,
                backgroundColor: C.accentLight,
                borderRadius: 10,
              }}
            >
              {notice}
            </Txt>
          )}
          {busy && (
            <Txt accessibilityLiveRegion="polite" style={ui.label}>
              {t("working")}
            </Txt>
          )}
          {!isReady && (
            <View style={[ui.wrap, { alignItems: "flex-start", gap: 22 }]}>
              <View
                style={[ui.card, { width: wide ? "55%" : "100%", gap: 18 }]}
              >
                <Txt accessibilityRole="header" style={ui.h2}>
                  {staffTr(lang, "signIn")}
                </Txt>
                <Txt style={ui.body}>{t("signInHelp")}</Txt>
                <Txt style={ui.small}>{staffTr(lang, "staffSignInHelp")}</Txt>
                <Field
                  label={t("accountName")}
                  value={name}
                  onChangeText={setName}
                />
                {state.phase !== "challenge" ? (
                  <>
                    <Field
                      label={t("countryPhone")}
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      placeholder="+19995550101"
                    />
                    <Button
                      disabled={busy || !phone.trim() || !name.trim()}
                      onPress={() => run(() => session.requestOtp(phone))}
                    >
                      {t("requestCode")}
                    </Button>
                  </>
                ) : (
                  <>
                    <View
                      style={{
                        padding: 16,
                        backgroundColor: C.soft,
                        borderRadius: 12,
                        gap: 8,
                      }}
                    >
                      <Txt style={ui.label}>{t("developmentCode")}</Txt>
                      <Txt
                        selectable
                        style={{
                          fontSize: 28,
                          letterSpacing: 4,
                          lineHeight: 36,
                        }}
                      >
                        {state.challenge?.devCode}
                      </Txt>
                      <Txt style={ui.small}>{t("codeShown")}</Txt>
                    </View>
                    <Field
                      label={t("codeLabel")}
                      value={code}
                      onChangeText={setCode}
                      keyboardType="numeric"
                      maxLength={6}
                    />
                    <Button
                      disabled={busy || !code.trim() || !name.trim()}
                      onPress={() => run(() => session.verifyOtp(code, name))}
                    >
                      {t("finishSignIn")}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onPress={async () => {
                        await session.logout();
                        setCode("");
                      }}
                    >
                      {t("changePhone")}
                    </Button>
                  </>
                )}
              </View>
              <View
                style={[
                  ui.card,
                  {
                    flex: 1,
                    minWidth: wide ? 260 : 0,
                    width: wide ? undefined : "100%",
                    gap: 16,
                  },
                ]}
              >
                <Txt style={ui.h2}>{t("prepareDraft")}</Txt>
                <Txt style={ui.body}>{t("draftBeforeSignIn")}</Txt>
                <Button
                  variant="outline"
                  disabled={busy}
                  onPress={() => startEdit()}
                >
                  {t(prepared ? "reviewDraft" : "prepareDraft")}
                </Button>
                <Txt style={ui.small}>{t("unavailableCapabilities")}</Txt>
              </View>
            </View>
          )}
          {isReady && represented.length > 0 && (
            <View
              pointerEvents={busy ? "none" : "auto"}
              style={{ opacity: busy ? 0.6 : 1 }}
            >
              <Select
                label={t("chooseRepresented")}
                value={state.selectedCandidateId}
                options={represented.map((entry: any) => ({
                  value: entry.profile.id,
                  label: `${d(entry.profile.name)} · ${t(entry.relation)} · ${entry.profile.id}`,
                }))}
                onChange={(id: string) => {
                  setRecipientId("");
                  setFamilyCandidateId("");
                  lastAction.current = null;
                  session.chooseCandidate(id);
                }}
              />
            </View>
          )}
          {isMember && tab === "discover" && (
            <>
              <View style={{ gap: 14 }}>
                <Txt accessibilityRole="header" style={ui.title}>
                  {t("headline")}
                </Txt>
                <Txt style={ui.body}>{t("apiSearchHelp")}</Txt>
                <Field
                  label={t("apiSearch")}
                  value={query.q}
                  onChangeText={(v: string) => setQuery({ ...query, q: v })}
                />
                <View style={ui.wrap}>
                  <Button
                    disabled={busy}
                    onPress={() =>
                      run(() => session.search({ ...query, offset: 0 }))
                    }
                  >
                    {t("search")}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onPress={() => setFilterOpen(true)}
                  >
                    {t("filters")}
                  </Button>
                  <Button
                    variant="soft"
                    disabled={busy}
                    onPress={() => {
                      setQuery({ q: "" });
                      run(() => session.search({ q: "", offset: 0 }));
                    }}
                  >
                    {t("clear")}
                  </Button>
                </View>
              </View>
              <Txt style={ui.label}>
                {n(state.total)} {t("results")}
              </Txt>
              <View
                style={[
                  ui.wrap,
                  {
                    gap: 18,
                    justifyContent: "space-between",
                    alignItems: "stretch",
                  },
                ]}
              >
                {state.profiles.map((p: any) => renderProfileCard(p))}
              </View>
              {!state.profiles.length && !busy && (
                <Empty
                  icon="search"
                  title={t("noResults")}
                  body={t("noResultsBody")}
                />
              )}
              <View
                style={[
                  ui.row,
                  { flexWrap: "wrap", justifyContent: "space-between" },
                ]}
              >
                <Button
                  variant="outline"
                  disabled={busy || !state.query.offset}
                  onPress={() =>
                    run(() =>
                      session.search({
                        ...state.query,
                        offset: Math.max(
                          0,
                          state.query.offset - state.query.limit,
                        ),
                      }),
                    )
                  }
                >
                  {t("previousPage")}
                </Button>
                <Txt style={ui.small}>
                  {t("pageOf")} {n(state.total ? state.query.offset + 1 : 0)}–
                  {n(Math.min(
                    state.query.offset + state.profiles.length,
                    state.total,
                  ))}{" "}
                  / {n(state.total)}
                </Txt>
                <Button
                  variant="outline"
                  disabled={
                    busy ||
                    state.query.offset + state.query.limit >= state.total
                  }
                  onPress={() =>
                    run(() =>
                      session.search({
                        ...state.query,
                        offset: state.query.offset + state.query.limit,
                      }),
                    )
                  }
                >
                  {t("nextPage")}
                </Button>
              </View>
            </>
          )}
          {isMember && tab === "saved" && (
            <>
              <Txt accessibilityRole="header" style={ui.title}>
                {t("saved")}
              </Txt>
              <Txt style={ui.body}>{t("emptySavedBody")}</Txt>
              <View
                style={[ui.wrap, { gap: 18, justifyContent: "space-between" }]}
              >
                {state.saved.map((p: any) => renderProfileCard(p))}
              </View>
              {!state.saved.length && (
                <Empty icon="bookmark" title={t("saved")} body={t("noSaved")} />
              )}
            </>
          )}
          {isReady && tab === "interests" && (
            <>
              <Txt accessibilityRole="header" style={ui.title}>
                {t("serviceInbox")}
              </Txt>
              <InterestPrivacyHelp lang={lang} />
              <Button
                variant="outline"
                disabled={busy}
                onPress={() => run(() => session.loadPings())}
              >
                {t("refresh")}
              </Button>
              {!state.pings.length && (
                <Empty
                  icon="message"
                  title={t("noInbox")}
                  body={t("emptyInterestsBody")}
                />
              )}
              {groupInterestPings(state.pings, state.selectedCandidateId,
                Object.fromEntries(represented.map((entry: any) => [entry.profile.id, entry.profile.name])))
                .map((group: any) => (
                <View key={group.key} style={[ui.card, { gap: 18 }]}>
                  <InterestGroupHeader group={group} lang={lang} />
                  {group.pings.map((ping: any) => (
                <View key={ping.id} style={{ gap: 12, paddingVertical: 12 }}>
                  <InterestDirection direction={pingDirection(ping, group.representedCandidateId)} lang={lang} />
                  <Txt style={ui.h3}>
                    {relationshipLabel(
                      lang,
                      ping.senderName,
                      ping.relation,
                      ping.fromCandidateName,
                      ping.relationDetails,
                    )}
                  </Txt>
                  <Txt style={ui.label}>
                    {t("to")}:{" "}
                    {relationshipLabel(
                      lang,
                      ping.recipientName,
                      ping.recipientRelation,
                      ping.toCandidateName,
                      ping.recipientRelationDetails,
                    )}
                  </Txt>
                  <Txt style={{ fontSize: 18, lineHeight: 28 }}>
                    {t(
                      ping.templateId === "contact"
                        ? "shareContact"
                        : ping.templateId,
                    )}
                  </Txt>
                  {ping.contact && (
                    <Txt>
                      {relationshipLabel(
                        lang,
                        ping.contact.name,
                        ping.contact.relation,
                        ping.fromCandidateName,
                        ping.contact.relationDetails,
                      )}{" "}
                      · {formatPhone(ping.contact.phone, lang)}
                    </Txt>
                  )}
                  <Txt style={ui.small}>
                    {t("visibleTo")}:{" "}
                    {(ping.audience ?? [])
                      .map((person: any) => d(person.name))
                      .join(", ")}
                  </Txt>
                  <Txt style={ui.small}>
                    {new Date(ping.createdAt).toLocaleString(
                      lang === "hi" ? "hi-IN-u-nu-deva" : "en-IN",
                    )}
                  </Txt>
                  {ping.response && (
                    <Txt style={ui.label}>
                      {ping.response.actorId === ping.recipientId
                        ? relationshipLabel(
                            lang,
                            ping.recipientName,
                            ping.recipientRelation,
                            ping.toCandidateName,
                            ping.recipientRelationDetails,
                          )
                        : relationshipLabel(
                            lang,
                            ping.toCandidateName,
                            "self",
                            ping.toCandidateName,
                          )}
                      : {t(ping.response.response)}
                    </Txt>
                  )}
                  {(ping.recipientId === state.account.id ||
                    ping.toCandidateId === state.account.candidateId) &&
                    represented.some(
                      (entry: any) =>
                        entry.profile.id === ping.toCandidateId &&
                        entry.permissions.send,
                    ) && (
                      <View style={ui.wrap}>
                        {["interested", "later", "declined"].map((response) => (
                          <Button
                            key={response}
                            variant="outline"
                            disabled={busy}
                            onPress={() =>
                              run(
                                () => session.respond(ping.id, response),
                                "responseRecorded",
                              )
                            }
                          >
                            {t(response)}
                          </Button>
                        ))}
                      </View>
                    )}
                  <Button variant="outline" icon="message" onPress={() => setReplyPing(ping)}>
                    {replyTr(lang, "title")}
                  </Button>
                </View>
                  ))}
                </View>
              ))}
              {state.hasMorePings && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onPress={() => run(() => session.loadPings(true))}
                >
                  {t("nextPage")}
                </Button>
              )}
            </>
          )}
          {isReady && tab === "profiles" && (
            <>
              <Txt accessibilityRole="header" style={ui.title}>
                {t(isMember || isStaff ? "ownAndManaged" : "setupTitle")}
              </Txt>
              {!isMember && <Txt style={ui.body}>{isStaff ? staffTr(lang, "optionalProfiles") : t("setupHelp")}</Txt>}
              <View style={ui.wrap}>
                {!state.account.candidateId && (
                  <Button disabled={busy} onPress={() => startEdit()}>
                    {t(prepared ? "reviewDraft" : "createProfile")}
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={busy}
                  onPress={() => setRequestOpen(true)}
                >
                  {t("requestFamily")}
                </Button>
                <Button
                  variant="soft"
                  disabled={busy}
                  onPress={() => run(() => session.refresh())}
                >
                  {t("refresh")}
                </Button>
              </View>
              {represented.map((entry: any) => renderProfileCard(entry.profile, entry))}
              {grantsView}
              <Txt style={ui.small}>{t("signOutHelp")}</Txt>
            </>
          )}
          {isMember && tab === "family" && current && (
            <ConnectedFamily
              key={`${state.account.id}:${mediaScope}:${state.selectedCandidateId}:${familyCandidateId}`}
              session={session}
              scope={mediaScope}
              accountId={state.account.id}
              workspace={current}
              initialCandidateId={familyCandidateId}
              lang={lang}
            />
          )}
          {isReady && tab === "catalogue" && (
            <ConnectedCatalogues
              key={`${state.account.id}:${mediaScope}`}
              session={session}
              scope={mediaScope}
              accountId={state.account.id}
              entries={state.parivaars ?? []}
              reviewer={state.catalogueReviewer === true}
              initialName={catalogueName}
              lang={lang}
            />
          )}
          {isReady && tab === "support" && (
            <SupportWorkspace
              key={`${state.account.id}:${mediaScope}:${staffRoleKey}`}
              session={session} lang={lang} accountId={state.account.id}
              scope={mediaScope} roles={staffRoles}
            />
          )}
          {isStaff && tab === "staff" && (
            <AdminWorkspace
              key={`${state.account.id}:${mediaScope}:${staffRoleKey}`}
              session={session} lang={lang} accountId={state.account.id}
              scope={mediaScope} roles={staffRoles}
              onCatalogue={() => { setCatalogueName(""); setTab("catalogue"); setNotice(""); }}
            />
          )}
          <Txt style={ui.small}>{t("unavailableCapabilities")}</Txt>
        </View>
      </ScrollView>
      <Sheet
        visible={filterOpen}
        title={t("filters")}
        onClose={() => setFilterOpen(false)}
        narrow
      >
        <Field
          label={t("city")}
          value={query.city ?? ""}
          onChangeText={(v: string) => setQuery({ ...query, city: v })}
        />
        <Select
          label={t("gender")}
          value={query.gender ?? ""}
          options={options(["female", "male"], true)}
          onChange={(v: string) => setQuery({ ...query, gender: v })}
        />
        <Select
          label={t("marital")}
          value={query.marital ?? ""}
          options={options(["never", "divorced", "widowed"], true)}
          onChange={(v: string) => setQuery({ ...query, marital: v })}
        />
        <Select
          label={t("work")}
          value={query.work ?? ""}
          options={options(
            [
              "employed",
              "business",
              "freelance",
              "studying",
              "homemaker",
              "notWorking",
              "unknown",
              "other",
            ],
            true,
          )}
          onChange={(v: string) => setQuery({ ...query, work: v })}
        />
        <Select
          label={t("parivaar")}
          value={query.family ?? ""}
          options={[
            { value: "", label: t("any") },
            ...(state.parivaars ?? []).map((entry: any) => ({ value: entry.name, label: catalogueLabel(entry, lang) })),
          ]}
          onChange={(v: string) => setQuery({ ...query, family: v })}
        />
        <Field
          label={t("education")}
          value={query.education ?? ""}
          onChangeText={(v: string) => setQuery({ ...query, education: v })}
        />
        {["minAge", "maxAge", "minHeight", "maxHeight"].map((key) => (
          <Select
            key={key}
            label={t(key)}
            value={String(query[key] ?? "")}
            options={(key.endsWith("Age") ? ageFilterOptions : heightFilterOptions)(lang, query[key] ?? "")}
            onChange={(v: string) => setQuery((previous: any) => setFilterBound(previous, key, v))}
          />
        ))}
        <ErrorNotice />
        <Button
          disabled={busy}
          onPress={async () => {
            const result = await run(() =>
              session.search({ ...query, offset: 0 }),
            );
            if (result) setFilterOpen(false);
          }}
        >
          {t("search")}
        </Button>
      </Sheet>
      <Sheet
        visible={formIsCurrent}
        title={t(form?.id ? "edit" : isReady ? "createProfile" : "prepareDraft")}
        onClose={() => {
          if (!busy) setForm(null);
        }}
      >
        <ErrorNotice />
        {formIsCurrent && (
          <ProfileForm
            key={`${form.id ?? "new"}-${state.account?.id ?? "unsigned"}`}
            lang={lang}
            initial={form.initial}
            editing={!!form.id}
            canEditIdentity={false}
            serviceMode
            saving={busy}
            parivaarEntries={isReady ? (state.parivaars ?? []) : INITIAL_PARIVAARS}
            onCatalogueRequest={isReady ? (draft: any, name: string) => {
              if (busy) return;
              if (form.id) setEditDrafts(previous => ({ ...previous, [form.id]: draft }));
              else setPrepared(draft);
              setForm(null);
              setCatalogueName(name);
              setTab("catalogue");
              setNotice(catalogueTr(lang, "savedDraft"));
            } : undefined}
            connectedPortrait={formProfile?.primaryPhotoId || formProfile?.primaryDemo === true
              ? (width: number, height: number) => (
                  <ConnectedPortrait
            lang={lang}
                    session={session}
                    scope={mediaScope}
                    profile={formProfile}
                    fileId={formProfile.primaryPhotoId}
                    width={width}
                    height={height}
                    label={`${candidateDisplayName(formProfile, lang)} · ${t(formProfile.primaryPhotoId ? "mainPhoto" : "sampleLabel")}`}
                  />
                )
              : undefined}
            biodataPreview={canReviewBiodata()
              ? {
                  scope: mediaScope,
                  read: (data: string) => session.previewBiodata(data),
                  canRead: canReviewBiodata,
                }
              : null}
            submitLabel={!isReady ? t("continueCandidateSignIn") : undefined}
            notify={setNotice}
            onDraft={(draft: any) => {
              if (form.id) setEditDrafts({ ...editDrafts, [form.id]: draft });
              else setPrepared(draft);
              setForm(null);
            }}
            onSave={submitForm}
          />
        )}
      </Sheet>
      <Sheet
        visible={!!fileEntry}
        title={t("manageProfileFiles")}
        onClose={() => setFileSelection(null)}
      >
        {fileEntry && (
          <ConnectedMedia
            key={`${mediaScope}:${fileEntry.profile.id}:${fileEntry.level}`}
            session={session}
            scope={mediaScope}
            profile={fileEntry.profile}
            lang={lang}
            mode={fileEntry.level === "candidate" ? "owner" : "manager"}
          />
        )}
      </Sheet>
      <Sheet
        visible={requestOpen}
        title={t("requestFamily")}
        onClose={() => setRequestOpen(false)}
        narrow
      >
        <Txt style={ui.body}>{t("permissionPending")}</Txt>
        <ErrorNotice />
        <Field
          label={t("candidateId")}
          value={request.candidateId}
          placeholder="ISH-1001"
          onChangeText={(v: string) =>
            setRequest({ ...request, candidateId: v })
          }
        />
        <Select
          label={t("relationship")}
          value={request.relation}
          options={options(managerRelations)}
          onChange={(v: string) => setRequest({ ...request, relation: v })}
        />
        {request.relation === "relative" && (
          <Field
            label={t("preciseRelation")}
            value={request.relationDetails}
            onChangeText={(v: string) =>
              setRequest({ ...request, relationDetails: v })
            }
          />
        )}
        <Select
          label={t("requestedLevel")}
          value={request.level}
          options={options(levels)}
          onChange={(v: string) => setRequest({ ...request, level: v })}
        />
        <Button
          disabled={busy || !request.candidateId.trim()}
          onPress={async () => {
            const result = await run(
              () =>
                session.requestManager(
                  request.candidateId.trim().toUpperCase(),
                  {
                    relation: request.relation,
                    level: request.level,
                    relationDetails:
                      request.relation === "relative"
                        ? request.relationDetails
                        : "",
                  },
                ),
              "serviceRequestSaved",
            );
            if (result) {
              setRequestOpen(false);
              setTab("profiles");
            }
          }}
        >
          {t("requestAccess")}
        </Button>
      </Sheet>
      <Sheet
        visible={isMember && !!state.detail}
        title={candidateDisplayName(state.detail?.profile, lang) || t("viewProfile")}
        onClose={() => session.closeDetail()}
      >
        {isMember && state.detail && (
          <ProfileDetails profile={state.detail.profile} lang={lang} session={session} scope={mediaScope} parivaars={state.parivaars ?? []} />
        )}
        {isMember && state.detail && current && (
          <Button variant="outline" icon="family" disabled={busy} onPress={() => {
            setFamilyCandidateId(state.detail.profile.id);
            session.closeDetail();
            setTab("family");
          }}>{familyTr(lang, "openFamily")}</Button>
        )}
        <ErrorNotice />
        {state.detail &&
          current?.permissions.send &&
          state.detail.profile.id !== current.profile.id && (
            <Button
              disabled={busy}
              onPress={() =>
                run(() => session.openInterest(state.detail.profile.id))
              }
            >
              {t("previewInterest")}
            </Button>
          )}
        {state.detail && !current?.permissions.send && (
          <Txt style={ui.small}>{t("noPingAccess")}</Txt>
        )}
      </Sheet>
      <Sheet
        visible={!!state.interest}
        title={t("sendInterest")}
        onClose={() => session.closeInterest()}
        narrow
      >
        {state.interest && (
          <>
            <ErrorNotice />
            <Txt style={ui.label}>{t("sender")}</Txt>
            <Txt style={ui.h3}>{label(state.interest.sender)}</Txt>
            <Select
              label={t("recipient")}
              value={recipientId}
              options={state.interest.recipients.map((person: any) => ({
                value: person.id,
                label: label(person),
              }))}
              onChange={setRecipientId}
            />
            <Select
              label={t("chooseTemplate")}
              value={templateId}
              options={templates.map((value) => ({
                value,
                label: t(value === "contact" ? "shareContact" : value),
              }))}
              onChange={setTemplateId}
            />
            <View
              style={{
                backgroundColor: C.soft,
                padding: 16,
                borderRadius: 12,
                gap: 8,
              }}
            >
              <Txt style={ui.label}>{t("audiencePreview")}</Txt>
              <Txt>
                {chosenRecipient?.audience
                  .map((person: any) => d(person.name))
                  .join(", ") ?? "—"}
              </Txt>
              <Txt style={ui.body}>
                {n(state.interest.remaining)} {t("remaining")}
              </Txt>
              <Txt style={ui.small}>{t("sharedLimit")}</Txt>
            </View>
            {templateId === "contact" &&
              (() => {
                const contact = current?.profile.contacts.find(
                  (c: any) => c.preferred,
                );
                return contact ? (
                  <Txt>
                    {relationshipLabel(
                      lang,
                      contact.name,
                      contact.relation,
                      current.profile.name,
                      contact.relationDetails,
                    )}{" "}
                    · {formatPhone(contact.phone, lang)}
                  </Txt>
                ) : null;
              })()}
            {state.interest.closed && (
              <Txt style={{ color: C.error }}>{t("closed")}</Txt>
            )}
            <Button
              disabled={
                busy ||
                !chosenRecipient ||
                !state.interest.canSend ||
                state.interest.closed ||
                state.interest.remaining < 1
              }
              onPress={async () => {
                const result = await run(
                  () => session.sendInterest({ recipientId, templateId }),
                  "servicePingSent",
                );
                if (result) {
                  session.closeInterest();
                  session.closeDetail();
                  setTab("interests");
                }
              }}
            >
              {t("serviceSend")}
            </Button>
          </>
        )}
      </Sheet>
      {isReady && state.account && replyPing && <ConnectedShortReplySheet
        key={`${state.account.id}:${mediaScope}:${state.selectedCandidateId}:${replyPing.id}`}
        session={session} lang={lang} ping={replyPing} scope={mediaScope}
        accountId={state.account.id} candidateId={state.selectedCandidateId}
        onClose={() => setReplyPing(null)} />}
    </View>
  );
}

function ProfileDetails({ profile: p, lang, session, scope, parivaars }: any) {
  const t = (key: string) => connectedTr(lang, key);
  const d = (value: any) => displayText(value, lang);
  const n = (value: any) => formatNumber(value, lang);
  const fact = (key: string, value: any, translate = true) => (
    <View key={key} style={{ gap: 4, minWidth: 180, flex: 1 }}>
      <Txt style={ui.label}>{t(key)}</Txt>
      <Txt>{(translate ? d(value) : value) || t("unknown")}</Txt>
    </View>
  );
  return (
    <View style={{ gap: 20 }}>
      <View style={[ui.row, { alignItems: "flex-start", flexWrap: "wrap" }]}>
        <ConnectedPortrait
            lang={lang}
          session={session}
          scope={scope}
          profile={p}
          fileId={p.primaryPhotoId}
          width={130}
          height={160}
          label={`${candidateDisplayName(p, lang)} · ${t(p.primaryPhotoId ? "mainPhoto" : p.primaryDemo === true ? "sampleLabel" : "servicePhoto")}`}
        />
        <View style={{ gap: 6, flex: 1, minWidth: 170 }}>
          <Txt style={ui.small}>
            {p.id} · {t(p.status)}
          </Txt>
          <Txt style={ui.title}>{candidateDisplayName(p, lang)}</Txt>
          <Txt>{d(p.city)}</Txt>
          {!p.primaryPhotoId && <Txt style={ui.small}>{t(p.primaryDemo === true ? "sampleLabel" : "servicePhoto")}</Txt>}
        </View>
      </View>
      <View style={[ui.wrap, { gap: 22 }]}>
        {fact(
          "age",
          ageAt(p.dob) === null ? null : `${n(ageAt(p.dob))} ${t("years")}`,
        )}
        {fact("height", p.height ? formatHeight(p.height, lang) : null)}
        {fact("marital", t(p.marital))}
        {fact("education", p.education)}
        {fact("job", p.job || t(p.work))}
        {fact("company", p.company)}
        {fact("workCity", p.workCity)}
      </View>
      <View style={ui.divider} />
      <ProfileExtrasDetails profile={p} lang={lang} />
      <ProfileDetailsSummary profile={p} lang={lang} />
      <ConnectedMedia key={`${scope}:${p.id}:detail`} session={session} scope={scope} profile={p} lang={lang} mode="detail" />
      <View style={ui.divider} />
      <Txt style={ui.h2}>{t("familyDetails")}</Txt>
      <View style={ui.wrap}>
        {fact("fatherName", candidateDisplayName(p, lang, "father"), false)}
        {fact("motherName", candidateDisplayName(p, lang, "mother"), false)}
      </View>
      <View style={ui.wrap}>
        {Object.keys(p.branches ?? {}).map(key =>
          fact(key, profileParivaarLabel(p, key, parivaars, lang), false),
        )}
      </View>
      {p.siblingSummary && (
        <View style={{ gap: 10 }}>
          <Txt style={ui.h3}>{t("siblingSummary")}</Txt>
          {Object.entries(p.siblingSummary).map(([key, value]) => (
            <Txt key={key}>
              {t(key)}: {value == null ? t("unanswered") : n(value)}
            </Txt>
          ))}
        </View>
      )}
      {p.children && (
        <View style={{ gap: 8 }}>
          <Txt style={ui.h3}>{t("childrenSection")}</Txt>
          <Txt>
            {t(
              (
                {
                  none: "noChildren",
                  yes: "hasChildren",
                  unknown: "unknown",
                  notDisclosed: "notDisclosed",
                } as Record<string, string>
              )[p.children.status] ?? "unanswered",
            )}
            {p.children.count != null ? ` · ${n(p.children.count)}` : ""}
          </Txt>
          {!!p.children.details && (
            <Txt style={ui.body}>{p.children.details}</Txt>
          )}
        </View>
      )}
      {!!p.about && (
        <View style={{ gap: 8 }}>
          <Txt style={ui.h3}>{t("about")}</Txt>
          <Txt style={ui.body}>{p.about}</Txt>
        </View>
      )}
      <View style={ui.divider} />
      <Txt style={ui.h2}>{t("publishedContacts")}</Txt>
      {(p.contacts ?? []).map((contact: any, i: number) => (
        <View key={i} style={{ gap: 4 }}>
          <Txt>
            {relationshipLabel(
              lang,
              contact.name,
              contact.relation,
              p.name,
              contact.relationDetails,
            )}
          </Txt>
          <Txt style={ui.body}>
            {formatPhone(contact.phone, lang)}
            {contact.preferred ? ` · ${t("preferred")}` : ""}
            {contact.whatsapp ? " · WhatsApp" : ""}
          </Txt>
        </View>
      ))}
      {!!p.formerId && (
        <Txt style={ui.small}>
          {t("formerId")}: {p.formerId}
        </Txt>
      )}
      {p.eventId && (
        <Txt style={ui.small}>
          {t("eventId")}: {p.eventId.code} · {p.eventId.eventName} ·{" "}
          {n(p.eventId.year)}
        </Txt>
      )}
    </View>
  );
}
