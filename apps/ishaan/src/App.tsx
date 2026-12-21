import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  ScrollView,
  Pressable,
  TextInput,
  Platform,
  useWindowDimensions,
  StatusBar,
  ActivityIndicator,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Line, Circle, Text as SvgText } from "react-native-svg";
import {
  C,
  ui,
  Txt,
  Icon,
  IconButton,
  Brand,
  Button,
  Pill,
  Field,
  Select,
  Sheet,
  Portrait,
  Empty,
  Check,
} from "./ui";
import { Language, tr, relationshipLabel } from "./i18n";
import {
  createInitialState,
  SCHEMA_VERSION,
  migrateState,
  preferredContact,
  actor,
  owner,
  can,
  recipients,
  relationFor,
  representedOptions,
  ageAt,
  searchProfiles,
  parseQuery,
  saveProfile,
  sendPing,
  quotaUsed,
  visiblePings,
  respond,
  findPath,
  addRelationship,
  createCandidate,
  updateProfile,
  decideGrant,
  requestManager,
  reviewRequest,
  cities,
  families,
} from "./domain.mjs";
import { ProfileForm } from "./forms";
import { DemoCatalogue } from "./catalogue-ui";
import { catalogueTr } from "./catalogue-i18n";
import { downloadBiodata } from "./media";
import { displayText, formatNumber, formatHeight, formatPhone } from "./display.mjs";
import { ageFilterOptions, heightFilterOptions, setFilterBound } from "./filter-options.mjs";
import { ProfileExtrasDetails } from "./profile-extras-ui";
import { candidateDisplayName, ProfileDetailsSummary } from "./profile-details-ui";
import { ProfileGallery, ProfilePortrait } from "./gallery-ui";
import { groupInterestPings, pingDirection } from "./inbox.mjs";
import { InterestGroupHeader, InterestDirection, InterestPrivacyHelp } from "./inbox-ui";
import { NotificationCenter } from "./notification-center";
import { demoNotifications, markDemoNotificationRead } from "./notifications.mjs";
import { ShortReplyPanel } from "./short-replies";
import { replyTr } from "./short-reply-i18n";
import { getReplyContext, listShortReplies, sendShortReply, closeReplyConversation } from "./replies.mjs";

const STORAGE_KEY = "ishaan-preview-v1";
const routes = [
  ["discover", "search"],
  ["saved", "bookmark"],
  ["interests", "heart"],
  ["family", "family"],
  ["profiles", "user"],
];
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
export default function App({
  onConnect,
}: { onConnect?: (language: string) => void } = {}) {
  const [state, setState] = useState<any>(createInitialState),
    [ready, setReady] = useState(false),
    [storageError, setStorageError] = useState(false);
  const [route, setRoute] = useState("discover"),
    [toast, setToast] = useState(""),
    [detail, setDetail] = useState<string | null>(null),
    [form, setForm] = useState<any>(null),
    [switcher, setSwitcher] = useState(false);
  const [filters, setFilters] = useState<any>({ gender: "female" }),
    [filterOpen, setFilterOpen] = useState(false),
    [query, setQuery] = useState(""),
    [searchText, setSearchText] = useState(""),
    [searchWarning, setSearchWarning] = useState(false),
    [parsed, setParsed] = useState(false);
  const [pingTarget, setPingTarget] = useState<string | null>(null),
    [pingRecipient, setPingRecipient] = useState(""),
    [pingTemplate, setPingTemplate] = useState("interest"),
    [pingRequest, setPingRequest] = useState(""),
    [pingBusy, setPingBusy] = useState(false);
  const [interestTab, setInterestTab] = useState("all"),
    [connectionTarget, setConnectionTarget] = useState("ISH-1002"),
    [social, setSocial] = useState(false),
    [reported, setReported] = useState(false),
    [relativeOpen, setRelativeOpen] = useState(false),
    [relativeName, setRelativeName] = useState(""),
    [relativeId, setRelativeId] = useState(""),
    [relation, setRelation] = useState("mother");
  const [replyPingId, setReplyPingId] = useState<string | null>(null);
  const liveState = useRef(state);
  liveState.current = state;
  const [managerOpen, setManagerOpen] = useState(false),
    [managerName, setManagerName] = useState(""),
    [managerPhone, setManagerPhone] = useState(""),
    [managerCode, setManagerCode] = useState(""),
    [managerRelation, setManagerRelation] = useState("father"),
    [managerLevel, setManagerLevel] = useState("restricted");
  const [support, setSupport] = useState(false),
    [resetOpen, setResetOpen] = useState(false);
  const { width } = useWindowDimensions(),
    desktop = width >= 1000,
    mobile = width < 640;
  const lang: Language = state.language ?? "en",
    t = (key: string) => tr(lang, key);
  const d = (value: any) => displayText(value, lang);
  const n = (value: any) => formatNumber(value, lang);
  const notices = demoNotifications(state);
  const current = actor(state),
    myProfile = state.profiles.find(
      (p: any) => p.id === state.representedCandidateId,
    );
  const selected = state.profiles.find((p: any) => p.id === detail),
    target = state.profiles.find((p: any) => p.id === pingTarget);
  const notify = useCallback((message: string) => setToast(message), []);
  const replyPing = replyPingId ? visiblePings(state).find((ping: any) => ping.id === replyPingId) : null;
  const replyAccountId = state.activeAccountId;
  const replyCandidateId = state.representedCandidateId;
  const replyCurrent = () => liveState.current.activeAccountId === replyAccountId &&
    liveState.current.representedCandidateId === replyCandidateId;
  const openNotification = (item: any) => {
    setInterestTab("all"); setRoute("interests");
    if (item.type === "message") setReplyPingId(item.pingId);
  };
  const mutate = (fn: (s: any) => any) => {
    setState((s: any) => {
      try {
        return fn(s);
      } catch (error: any) {
        setTimeout(() => notify(tr(s.language ?? "en", error.message)), 0);
        return s;
      }
    });
  };
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const saved = migrateState(JSON.parse(raw));
          if (
            saved.version === SCHEMA_VERSION &&
            Array.isArray(saved.accounts) &&
            Array.isArray(saved.profiles) &&
            Array.isArray(saved.pings) &&
            saved.accounts.some((a: any) => a.id === saved.activeAccountId)
          ) {
            if (active) setState(saved);
          } else throw new Error("incompatible");
        }
      } catch {
        if (active) setStorageError(true);
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state))
        .then(() => {
          if (!cancelled) setStorageError(false);
        })
        .catch(() => {
          if (!cancelled) setStorageError(true);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state, ready]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (Platform.OS === "web") {
      document.documentElement.lang = lang;
      document.title = `Ishaan · ${t(route)}`;
    }
  }, [lang, route]);
  const senderLabel = (accountId: string, candidateId: string) =>
    relationshipLabel(
      lang,
      state.accounts.find((a: any) => a.id === accountId)?.name ?? "",
      relationFor(state, accountId, candidateId),
      state.profiles.find((p: any) => p.id === candidateId)?.name ?? "",
    );
  const options = (values: string[], any = false) => [
    ...(any ? [{ value: "", label: t("any") }] : []),
    ...values.map((value) => ({ value, label: d(t(value)) })),
  ];
  const setFilter = (key: string, value: any) =>
    setFilters((f: any) => ["minAge", "maxAge", "minHeight", "maxHeight"].includes(key) ? setFilterBound(f, key, value) : ({ ...f, [key]: value }));
  const switchMember = (id: string) => {
    const available = representedOptions(state, id);
    setState((s: any) => ({
      ...s,
      activeAccountId: id,
      representedCandidateId: available[0]?.id ?? "",
    }));
    setSwitcher(false);
    setDetail(null);
    setPingTarget(null);
    setRoute(id === "steward" ? "admin" : "discover");
  };
  const openPing = (id: string) => {
    if (!can(state, "send")) {
      notify(t("permission"));
      return;
    }
    setPingTarget(id);
    setPingRecipient(recipients(state, id)[0]?.id ?? "");
    setPingTemplate("interest");
    setPingRequest(uid());
  };
  const runSearch = () => {
    const p = parseQuery(query);
    setFilters(p.filters);
    setSearchText(p.text);
    setSearchWarning(p.unsupported || !!p.unparsed);
    setParsed(!!p.recognized.length);
  };
  const resetFilters = () => {
    setFilters({});
    setQuery("");
    setSearchText("");
    setSearchWarning(false);
    setParsed(false);
  };
  const displayProfiles =
    route === "saved"
      ? state.profiles.filter(
          (p: any) =>
            (state.saved[state.activeAccountId] ?? []).includes(p.id) &&
            p.status === "active",
        )
      : searchProfiles(state, filters, searchText);
  const nav = (key: string) => {
    setRoute(key);
    setDetail(null);
  };
  const title = (key: string, sub?: string) => (
    <View style={{ gap: 9, marginBottom: 26 }}>
      <Txt
        accessibilityRole="header"
        style={[
          ui.title,
          {
            fontSize: mobile ? 30 : 38,
            lineHeight: mobile ? 38 : 48,
            letterSpacing: -0.8,
          },
        ]}
      >
        {t(key)}
      </Txt>
      {sub && <Txt style={ui.body}>{t(sub)}</Txt>}
    </View>
  );
  const renderProfileCard = (p: any) => (
    <View key={p.id} style={[ui.card, { padding: mobile ? 17 : 22, gap: 18 }]}>
      <View
        style={[ui.row, { alignItems: "flex-start", gap: mobile ? 15 : 24 }]}
      >
        <Pressable
          onPress={() => setDetail(p.id)}
          accessibilityRole="button"
          accessibilityLabel={`${t("viewProfile")} ${candidateDisplayName(p, lang)}`}
        >
          <ProfilePortrait
            lang={lang} primaryDemo={p.primaryDemo}
                variant={p.variant}
            uri={p.photos[0]}
            width={mobile ? 100 : 155}
            height={mobile ? 150 : 186}
          />
        </Pressable>
        <View style={{ flex: 1, gap: 9 }}>
          <View
            style={[
              ui.row,
              { justifyContent: "space-between", alignItems: "flex-start" },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Txt
                style={{
                  fontSize: mobile ? 21 : 26,
                  lineHeight: mobile ? 28 : 34,
                  fontWeight: "600",
                  letterSpacing: -0.4,
                }}
              >
                {candidateDisplayName(p, lang)}
              </Txt>
              <Txt style={ui.small}>
                {p.id} · {n(ageAt(p.dob))} {t("years")} ·{" "}
                {p.height ? formatHeight(p.height, lang) : t("unknown")}
              </Txt>
            </View>
            <IconButton
              name="bookmark"
              label={`${t((state.saved[state.activeAccountId] ?? []).includes(p.id) ? "unsave" : "save")} ${candidateDisplayName(p, lang)}`}
              active={(state.saved[state.activeAccountId] ?? []).includes(p.id)}
              onPress={() => mutate((s) => saveProfile(s, p.id))}
            />
          </View>
          <View style={[ui.row, { gap: 7 }]}>
            <Icon name="location" size={16} color={C.muted} />
            <Txt style={{ fontSize: 15 }}>{d(p.city)}</Txt>
            <Txt style={{ fontSize: 14, color: C.muted }}>· {t(p.marital)}</Txt>
          </View>
          <Txt style={{ fontSize: 15 }}>
            {d(p.job) || t(p.work)}{" "}
            <Txt style={{ fontSize: 15, color: C.muted }}>· {d(p.education)}</Txt>
          </Txt>
          <View style={{ gap: 2 }}>
            <Txt style={ui.label}>{t("parents")}</Txt>
            <Txt style={{ fontSize: 15 }}>
              {candidateDisplayName(p, lang, "father")} & {candidateDisplayName(p, lang, "mother")}
            </Txt>
          </View>
          <View style={ui.wrap}>
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 3,
                borderRadius: 6,
                backgroundColor: C.soft,
              }}
            >
              <Txt style={{ fontSize: 13, color: C.ink }}>
                {d(p.family)} {t("parivaar")}
              </Txt>
            </View>
            {p.marital === "divorced" && (
              <View
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 3,
                  borderRadius: 6,
                  backgroundColor: "#EEF0F8",
                }}
              >
                <Txt style={{ fontSize: 13 }}>{t("divorced")}</Txt>
              </View>
            )}
          </View>
        </View>
      </View>
      <View style={{ height: 1, backgroundColor: C.line }} />
      <View
        style={[
          ui.row,
          { justifyContent: "space-between", flexWrap: "wrap", gap: 14 },
        ]}
      >
        <View style={{ flex: 1, minWidth: 150 }}>
          <Txt style={ui.small}>
            {relationshipLabel(
              lang,
              preferredContact(p)?.name ?? t("unknown"),
              preferredContact(p)?.relation ?? "self",
              p.name,
              preferredContact(p)?.relationDetails,
            )}
          </Txt>
          <Pressable
            accessibilityRole="button"
            onPress={() => notify(t("demoContact"))}
          >
            <Txt style={{ fontSize: 14, fontWeight: "500" }}>
              {formatPhone(preferredContact(p)?.phone, lang) || t("unknown")}
            </Txt>
          </Pressable>
        </View>
        <View style={ui.row}>
          <Button variant="outline" onPress={() => setDetail(p.id)}>
            {t("viewProfile")}
          </Button>
          <IconButton
            name="heart"
            label={`${t("sendInterest")} ${candidateDisplayName(p, lang)}`}
            style={{ backgroundColor: C.accentLight, width: 46, height: 46 }}
            onPress={() => openPing(p.id)}
          />
        </View>
      </View>
    </View>
  );

  if (!ready)
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: C.bg,
          gap: 16,
        }}
      >
        <Brand lang={lang} />
        <ActivityIndicator color={C.accent} />
        <Txt>{t("loading")}</Txt>
      </View>
    );
  if (!state.language)
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <StatusBar barStyle="dark-content" />
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 620,
              alignItems: "center",
              gap: 26,
            }}
          >
            <Brand lang={lang} />
            <View style={{ alignItems: "center", marginVertical: 8 }}>
              <View style={[ui.row, { marginBottom: 24 }]}>
                <Portrait variant={1} width={64} height={80} round />
                <Portrait variant={0} width={84} height={104} round />
                <Portrait variant={3} width={64} height={80} round />
              </View>
              <Txt
                style={[
                  ui.title,
                  { fontSize: 38, lineHeight: 48, textAlign: "center" },
                ]}
              >
                A familiar community.{"\n"}A new beginning.
              </Txt>
              <Txt style={[ui.body, { textAlign: "center", marginTop: 14 }]}>
                अपना समाज। एक नई शुरुआत।
              </Txt>
            </View>
            <View style={[ui.card, { width: "100%", gap: 18 }]}>
              <Txt style={[ui.h3, { textAlign: "center" }]}>
                Choose your language / अपनी भाषा चुनें
              </Txt>
              <View style={ui.row}>
                <Button
                  style={{ flex: 1 }}
                  onPress={() =>
                    setState((s: any) => ({ ...s, language: "en" }))
                  }
                >
                  English
                </Button>
                <Button
                  style={{ flex: 1 }}
                  variant="dark"
                  onPress={() =>
                    setState((s: any) => ({ ...s, language: "hi" }))
                  }
                >
                  हिन्दी
                </Button>
              </View>
              <Txt style={[ui.small, { textAlign: "center" }]}>
                You can change this anytime in settings.
              </Txt>
            </View>
            <Txt style={[ui.small, { textAlign: "center", maxWidth: 440 }]}>
              Interactive preview · Fictional people · Saved on this device
              {"\n"}इंटरैक्टिव प्रीव्यू · काल्पनिक लोग
            </Txt>
          </View>
        </ScrollView>
      </View>
    );

  const path = findPath(state, state.representedCandidateId, connectionTarget, {
    social,
    reported,
  });
  const familyNodes =
    path === null
      ? []
      : [state.representedCandidateId, ...path.map((e: any) => e.to)];
  const managed = representedOptions(state);
  const pings = visiblePings(state).filter(
    (p: any) =>
      interestTab === "all" ||
      (interestTab === "private"
        ? owner(state, p.fromCandidateId)?.id === p.senderId &&
          owner(state, p.toCandidateId)?.id === p.recipientId
        : !(
            owner(state, p.fromCandidateId)?.id === p.senderId &&
            owner(state, p.toCandidateId)?.id === p.recipientId
          )),
  );
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar barStyle="dark-content" />
      <View
        style={{
          paddingHorizontal: 18,
          paddingVertical: 7,
          backgroundColor: C.ink,
          alignItems: "center",
        }}
      >
        <Txt
          style={{
            fontSize: 12,
            lineHeight: 18,
            color: "#DCE8E4",
            textAlign: "center",
          }}
        >
          {t("preview")} · {t("previewBody")}
        </Txt>
      </View>
      <View style={{ flex: 1, flexDirection: "row" }}>
        {desktop && (
          <ScrollView
            style={{
              width: 226,
              flexGrow: 0,
              backgroundColor: C.white,
              borderRightWidth: 1,
              borderColor: C.line,
            }}
            contentContainerStyle={{
              flexGrow: 1,
              padding: 24,
              gap: 24,
            }}
            keyboardShouldPersistTaps="handled"
          >
            <Brand lang={lang} />
            <View style={{ gap: 7 }}>
              {[...routes, ["catalogue", "family"]].map(([key, icon]) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  onPress={() => nav(key)}
                  style={[
                    ui.row,
                    {
                      paddingHorizontal: 14,
                      paddingVertical: 14,
                      borderRadius: 11,
                      backgroundColor:
                        route === key ? C.accentLight : "transparent",
                    },
                  ]}
                >
                  <Icon
                    name={icon}
                    color={route === key ? C.accent : C.muted}
                    size={21}
                  />
                  <Txt
                    style={{
                      flex: 1,
                      fontSize: 15,
                      color: route === key ? C.accent : C.muted,
                      fontWeight: route === key ? "600" : "400",
                    }}
                  >
                    {key === "catalogue" ? catalogueTr(lang, "title") : t(key)}
                  </Txt>
                </Pressable>
              ))}
            </View>
            <View style={{ flex: 1 }} />
            <Button
              variant="outline"
              icon="message"
              onPress={() => setSupport(true)}
            >
              {t("matchmaker")}
            </Button>
            {can(state, "admin") && (
              <Button variant="soft" onPress={() => nav("admin")}>
                {t("admin")}
              </Button>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => nav("settings")}
              style={[ui.row, { paddingHorizontal: 10 }]}
            >
              <Icon name="settings" color={C.muted} />
              <Txt style={ui.label}>{t("settings")}</Txt>
            </Pressable>
            <View style={{ height: 1, backgroundColor: C.line }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("switchAccount")}
              onPress={() => setSwitcher(true)}
              style={[ui.row, { alignItems: "flex-start" }]}
            >
              <Portrait
                width={38}
                height={44}
                variant={
                  current?.kind === "candidate" ? (myProfile?.variant ?? 0) : 5
                }
                round
              />
              <View style={{ flex: 1 }}>
                <Txt style={{ fontSize: 14, fontWeight: "600" }}>
                  {d(current?.name)}
                </Txt>
                <Txt style={{ fontSize: 12, lineHeight: 18, color: C.muted }}>
                  {myProfile
                    ? senderLabel(current.id, myProfile.id).split(" · ")[1]
                    : t("admin")}
                </Txt>
                <Txt style={{ fontSize: 12, color: C.accent, marginTop: 5 }}>
                  {t("switchAccount")}
                </Txt>
              </View>
            </Pressable>
          </ScrollView>
        )}
        <View style={{ flex: 1 }}>
          {!desktop && (
            <View
              style={[
                ui.row,
                {
                  paddingHorizontal: 18,
                  paddingVertical: 12,
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  backgroundColor: C.white,
                  borderBottomWidth: 1,
                  borderColor: C.line,
                },
              ]}
            >
              <Brand small lang={lang} />
              <View style={[ui.row, { flexWrap: "wrap" }]}>
                <NotificationCenter
                  compact
                  key={state.activeAccountId}
                  lang={lang}
                  {...notices}
                  onRead={(id: string) => mutate((s) => markDemoNotificationRead(s, id))}
                  onOpen={openNotification}
                />
                <Button
                  variant="outline"
                  style={{ paddingHorizontal: 12, minHeight: 38 }}
                  onPress={() =>
                    setState((s: any) => ({
                      ...s,
                      language: lang === "en" ? "hi" : "en",
                    }))
                  }
                >
                  {lang === "en" ? "हिन्दी" : "English"}
                </Button>
                <IconButton
                  name="user"
                  label={t("switchAccount")}
                  onPress={() => setSwitcher(true)}
                />
                <IconButton
                  name="settings"
                  label={t("settings")}
                  onPress={() => nav("settings")}
                />
              </View>
              <View style={{ width: "100%", alignItems: "flex-start" }}>
                <Button
                  variant={route === "catalogue" ? "soft" : "outline"}
                  icon="family"
                  style={{ minHeight: 40 }}
                  onPress={() => nav("catalogue")}
                >
                  {catalogueTr(lang, "title")}
                </Button>
              </View>
            </View>
          )}
          <ScrollView
            contentContainerStyle={{
              padding: mobile ? 18 : 36,
              paddingBottom: 40,
            }}
            keyboardShouldPersistTaps="handled"
          >
            <View
              style={{ width: "100%", maxWidth: 1250, alignSelf: "center" }}
            >
              {storageError && (
                <View
                  style={{
                    padding: 14,
                    backgroundColor: "#FFF0E8",
                    marginBottom: 20,
                    borderRadius: 10,
                  }}
                >
                  <Txt accessibilityRole="alert" style={{ color: C.accent }}>
                    {t("localStorageError")}
                  </Txt>
                </View>
              )}
              {desktop && (
                <View
                  style={[
                    ui.row,
                    { justifyContent: "space-between", marginBottom: 30 },
                  ]}
                >
                  <Txt
                    style={{
                      fontSize: 12,
                      letterSpacing: 1.8,
                      color: C.muted,
                      fontWeight: "600",
                    }}
                  >
                    {t("community")}
                  </Txt>
                  <View style={ui.row}>
                    <NotificationCenter
                  key={state.activeAccountId}
                  lang={lang}
                  {...notices}
                  onRead={(id: string) => mutate((s) => markDemoNotificationRead(s, id))}
                  onOpen={openNotification}
                />
                    <Button
                      variant="outline"
                      icon="globe"
                      onPress={() =>
                        setState((s: any) => ({
                          ...s,
                          language: lang === "en" ? "hi" : "en",
                        }))
                      }
                    >
                      {lang === "en" ? "हिन्दी" : "English"}
                    </Button>
                    <Button
                      icon="plus"
                      onPress={() => setForm({ initial: state.draft })}
                    >
                      {t("createProfile")}
                    </Button>
                  </View>
                </View>
              )}
              {route === "discover" && (
                <>
                  {title("headline", "subhead")}
                  <View
                    style={[
                      ui.card,
                      { padding: mobile ? 15 : 22, gap: 14, marginBottom: 24 },
                    ]}
                  >
                    <View style={[ui.row, { alignItems: "center" }]}>
                      <Icon name="spark" color={C.accent} size={24} />
                      <TextInput
                        accessibilityLabel={t("search")}
                        placeholder={t("searchPlaceholder")}
                        placeholderTextColor="#87918F"
                        value={query}
                        onChangeText={setQuery}
                        onSubmitEditing={runSearch}
                        returnKeyType="search"
                        style={{
                          flex: 1,
                          fontSize: mobile ? 15 : 17,
                          color: C.ink,
                          paddingVertical: 13,
                          minWidth: 0,
                        }}
                      />
                      <Button
                        onPress={runSearch}
                        style={{ paddingHorizontal: mobile ? 12 : 21 }}
                      >
                        {t("search")}
                      </Button>
                    </View>
                    <Txt style={ui.small}>{t("searchHint")}</Txt>
                    {searchWarning && (
                      <Txt style={{ fontSize: 14, color: C.accent }}>
                        {t("unsupported")}
                      </Txt>
                    )}
                    <View style={{ height: 1, backgroundColor: C.line }} />
                    <View style={[ui.wrap, { alignItems: "center" }]}>
                      <Pill icon="filter" onPress={() => setFilterOpen(true)}>
                        {t("filters")}
                      </Pill>
                      {Object.entries(filters)
                        .filter(([, v]) => v)
                        .map(([key, value]) => (
                          <Pill
                            key={key}
                            active
                            onPress={() => setFilter(key, "")}
                          >
                            {t(key)}: {n(d(t(String(value))))} ×
                          </Pill>
                        ))}
                      {Object.values(filters).some(Boolean) && (
                        <Pressable
                          accessibilityRole="button"
                          onPress={resetFilters}
                        >
                          <Txt
                            style={{
                              fontSize: 14,
                              color: C.accent,
                              padding: 6,
                            }}
                          >
                            {t("clear")}
                          </Txt>
                        </Pressable>
                      )}
                    </View>
                    {parsed && <Txt style={ui.small}>{t("applied")}</Txt>}
                  </View>
                  <View style={[ui.row, { alignItems: "flex-start", gap: 26 }]}>
                    <View style={{ flex: 1, gap: 18 }}>
                      <View
                        style={[
                          ui.row,
                          { justifyContent: "space-between", marginBottom: 2 },
                        ]}
                      >
                        <Txt style={{ fontSize: 15, color: C.muted }}>
                          <Txt style={{ fontWeight: "700", fontSize: 16 }}>
                            {n(displayProfiles.length)}
                          </Txt>{" "}
                          {t("results")}
                        </Txt>
                        <Txt style={ui.small}>{d("Porwad Samaj")}</Txt>
                      </View>
                      {displayProfiles.length ? (
                        displayProfiles.map(renderProfileCard)
                      ) : (
                        <Empty
                          icon="search"
                          title={t("noResults")}
                          body={t("noResultsBody")}
                        >
                          <Button variant="outline" onPress={resetFilters}>
                            {t("clear")}
                          </Button>
                        </Empty>
                      )}
                    </View>
                    {width >= 1260 && (
                      <View style={{ width: 250, gap: 20, marginTop: 44 }}>
                        <View
                          style={[
                            ui.card,
                            {
                              backgroundColor: C.ink,
                              borderColor: C.ink,
                              padding: 23,
                              gap: 18,
                            },
                          ]}
                        >
                          <View
                            style={{
                              height: 116,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Svg width={190} height={100} viewBox="0 0 190 100">
                              <Line
                                x1="95"
                                y1="60"
                                x2="38"
                                y2="28"
                                stroke="#62837B"
                              />
                              <Line
                                x1="95"
                                y1="60"
                                x2="155"
                                y2="28"
                                stroke="#62837B"
                              />
                              <Circle cx="38" cy="28" r="20" fill="#E5D7C9" />
                              <Circle cx="155" cy="28" r="20" fill="#C7DAD2" />
                              <Circle cx="95" cy="66" r="27" fill="#B9523E" />
                              <SvgText
                                x="38"
                                y="34"
                                textAnchor="middle"
                                fill={C.ink}
                                fontSize="17"
                              >
                                S
                              </SvgText>
                              <SvgText
                                x="155"
                                y="34"
                                textAnchor="middle"
                                fill={C.ink}
                                fontSize="17"
                              >
                                R
                              </SvgText>
                              <SvgText
                                x="95"
                                y="73"
                                textAnchor="middle"
                                fill="white"
                                fontSize="22"
                              >
                                A
                              </SvgText>
                            </Svg>
                          </View>
                          <Txt
                            style={{
                              fontSize: 25,
                              lineHeight: 33,
                              fontWeight: "500",
                              color: "white",
                            }}
                          >
                            {t("circleTitle")}
                          </Txt>
                          <Txt
                            style={{
                              fontSize: 15,
                              lineHeight: 24,
                              color: "#CBDAD5",
                            }}
                          >
                            {t("circleBody")}
                          </Txt>
                          <Button
                            variant="outline"
                            onPress={() => nav("family")}
                          >
                            {t("exploreFamily")}
                          </Button>
                        </View>
                        <View style={[ui.card, { padding: 22, gap: 12 }]}>
                          <Icon name="user" color={C.accent} />
                          <Txt style={ui.h3}>{t("profileNudge")}</Txt>
                          <Txt style={ui.label}>{t("profileNudgeBody")}</Txt>
                          <Button
                            variant="soft"
                            onPress={() => nav("profiles")}
                          >
                            {t("completeProfile")}
                          </Button>
                        </View>
                      </View>
                    )}
                  </View>
                </>
              )}
              {route === "saved" && (
                <>
                  {title("saved", "emptySavedBody")}
                  <View style={{ gap: 18, maxWidth: 920 }}>
                    {displayProfiles.length ? (
                      displayProfiles.map(renderProfileCard)
                    ) : (
                      <Empty
                        icon="bookmark"
                        title={t("emptySaved")}
                        body={t("emptySavedBody")}
                      >
                        <Button onPress={() => nav("discover")}>
                          {t("discover")}
                        </Button>
                      </Empty>
                    )}
                  </View>
                </>
              )}
              {route === "interests" && (
                <>
                  {title("interests")}
                  <View style={{ marginBottom: 22 }}><InterestPrivacyHelp lang={lang} /></View>
                  <View style={[ui.wrap, { marginBottom: 24 }]}>
                    {["all", "private", "familyActivity"].map((tab) => (
                      <Pill
                        key={tab}
                        active={interestTab === tab}
                        onPress={() => setInterestTab(tab)}
                      >
                        {t(tab)}
                      </Pill>
                    ))}
                  </View>
                  <View style={{ gap: 18 }}>
                    {pings.length ? (
                      groupInterestPings(pings, state.representedCandidateId,
                        Object.fromEntries(state.profiles.map((p: any) => [p.id, p.name])))
                        .map((group: any) => (
                        <View key={group.key} style={[ui.card, { gap: 18 }]}>
                          <InterestGroupHeader group={group} lang={lang} />
                          {group.pings.map((ping: any) => {
                          const response = state.responses.find(
                            (r: any) => r.pingId === ping.id,
                          );
                          return (
                            <View key={ping.id} style={{ gap: 13, paddingVertical: 12 }}>
                              <InterestDirection direction={pingDirection(ping, group.representedCandidateId)} lang={lang} />
                              <View
                                style={[
                                  ui.row,
                                  {
                                    justifyContent: "space-between",
                                    flexWrap: "wrap",
                                  },
                                ]}
                              >
                                <View>
                                  <Txt style={ui.h3}>
                                    {relationshipLabel(
                                      lang,
                                      ping.senderName,
                                      ping.relation,
                                      ping.fromCandidateName ??
                                        state.profiles.find(
                                          (p: any) =>
                                            p.id === ping.fromCandidateId,
                                        )?.name ??
                                        "",
                                      ping.relationDetails,
                                    )}
                                  </Txt>
                                  <Txt style={ui.label}>
                                    {t("to")}{" "}
                                    {ping.recipientName
                                      ? relationshipLabel(
                                          lang,
                                          ping.recipientName,
                                          ping.recipientRelation,
                                          ping.toCandidateName,
                                          ping.recipientRelationDetails,
                                        )
                                      : senderLabel(
                                          ping.recipientId,
                                          ping.toCandidateId,
                                        )}
                                  </Txt>
                                </View>
                                <Icon name="heart" color={C.accent} />
                              </View>
                              <View
                                style={{
                                  padding: 16,
                                  backgroundColor: C.bg,
                                  borderRadius: 10,
                                }}
                              >
                                <Txt>
                                  {t(
                                    ping.templateId === "contact"
                                      ? "shareContact"
                                      : ping.templateId,
                                  )}
                                </Txt>
                                {ping.contact && (
                                  <Txt style={[ui.label, { marginTop: 8 }]}>
                                    {d(ping.contact.name)} · {formatPhone(ping.contact.phone, lang)}
                                  </Txt>
                                )}
                              </View>
                              <Txt style={ui.small}>
                                {t("visibleTo")}:{" "}
                                {ping.audience
                                  .map(
                                    (id: string) =>
                                      d(state.accounts.find(
                                        (a: any) => a.id === id,
                                      )?.name),
                                  )
                                  .join(", ")}
                              </Txt>
                              {response ? (
                                <View style={{ gap: 5 }}>
                                  <Txt style={ui.small}>
                                    {response.actorId === ping.recipientId
                                      ? relationshipLabel(lang, ping.recipientName, ping.recipientRelation,
                                          ping.toCandidateName, ping.recipientRelationDetails)
                                      : relationshipLabel(lang, ping.toCandidateName, "self", ping.toCandidateName)}
                                  </Txt>
                                  <Pill active>{t(response.response)}</Pill>
                                </View>
                              ) : null}
                              {(
                                (ping.recipientId === state.activeAccountId ||
                                  owner(state, ping.toCandidateId)?.id ===
                                    state.activeAccountId) &&
                                can(state, "send", state.activeAccountId, ping.toCandidateId) &&
                                state.profiles.some((profile: any) => profile.id === ping.toCandidateId && profile.status === "active") && (
                                  <View style={ui.wrap}>
                                    {["interested", "later", "declined"].map(
                                      (response) => (
                                        <Button
                                          key={response}
                                          variant="outline"
                                          onPress={() => {
                                            mutate((s) =>
                                              respond(s, ping.id, response),
                                            );
                                            notify(t("responseSaved"));
                                          }}
                                        >
                                          {t(response)}
                                        </Button>
                                      ),
                                    )}
                                  </View>
                                )
                              )}
                              <Button variant="outline" icon="message" onPress={() => setReplyPingId(ping.id)}>
                                {replyTr(lang, "title")}
                              </Button>
                            </View>
                          );
                        })}
                        </View>
                      ))
                    ) : (
                      <Empty
                        icon="heart"
                        title={t("emptyInterests")}
                        body={t("emptyInterestsBody")}
                      >
                        <Button onPress={() => nav("discover")}>
                          {t("discover")}
                        </Button>
                      </Empty>
                    )}
                  </View>
                </>
              )}
              {route === "family" && (
                <>
                  {title("connectionTitle", "connectionBody")}
                  <View style={[ui.card, { gap: 20 }]}>
                    <View style={[ui.wrap, { gap: 18 }]}>
                      <Select
                        style={{ flex: 1, minWidth: 220 }}
                        label={t("from")}
                        value={state.representedCandidateId}
                        options={managed.map((p: any) => ({
                          value: p.id,
                          label: candidateDisplayName(p, lang),
                        }))}
                        onChange={(id: string) =>
                          setState((s: any) => ({
                            ...s,
                            representedCandidateId: id,
                          }))
                        }
                      />
                      <Select
                        style={{ flex: 1, minWidth: 220 }}
                        label={t("to")}
                        value={connectionTarget}
                        options={state.profiles
                          .filter(
                            (p: any) => p.id !== state.representedCandidateId,
                          )
                          .map((p: any) => ({ value: p.id, label: candidateDisplayName(p, lang) }))}
                        onChange={setConnectionTarget}
                      />
                    </View>
                    <View style={ui.wrap}>
                      <Check
                        label={t("includeFriends")}
                        value={social}
                        onChange={setSocial}
                      />
                      <Check
                        label={t("includeReported")}
                        value={reported}
                        onChange={setReported}
                      />
                    </View>
                    {path !== null && path.length > 0 ? (
                      <>
                        <ScrollView horizontal>
                          <Svg
                            width={Math.max(650, familyNodes.length * 125)}
                            height={154}
                            viewBox={`0 0 ${Math.max(650, familyNodes.length * 125)} 154`}
                          >
                            {familyNodes.map((id: string, i: number) => {
                              const node = state.nodes.find(
                                  (n: any) => n.id === id,
                                ),
                                x = 62 + i * 125;
                              return (
                                <React.Fragment key={id}>
                                  {i > 0 && (
                                    <Line
                                      x1={x - 98}
                                      y1={53}
                                      x2={x - 28}
                                      y2={53}
                                      stroke={
                                        path[i - 1]?.status === "reported"
                                          ? C.accent
                                          : "#A5BBB2"
                                      }
                                      strokeDasharray={
                                        path[i - 1]?.status === "reported"
                                          ? "4 4"
                                          : undefined
                                      }
                                      strokeWidth={2}
                                    />
                                  )}
                                  <Circle
                                    cx={x}
                                    cy={53}
                                    r={27}
                                    fill={
                                      i === 0 || i === familyNodes.length - 1
                                        ? C.accent
                                        : C.soft
                                    }
                                  />
                                  <SvgText
                                    x={x}
                                    y={59}
                                    textAnchor="middle"
                                    fontSize={17}
                                    fill={
                                      i === 0 || i === familyNodes.length - 1
                                        ? "white"
                                        : C.ink
                                    }
                                  >
                                    {d(node?.name).slice(0, 1)}
                                  </SvgText>
                                  <SvgText
                                    x={x}
                                    y={103}
                                    textAnchor="middle"
                                    fontSize={13}
                                    fill={C.ink}
                                  >
                                    {d(node?.name).split(" ")[0]}
                                  </SvgText>
                                  {i < path.length && (
                                    <SvgText
                                      x={x + 61}
                                      y={30}
                                      textAnchor="middle"
                                      fontSize={12}
                                      fill={C.muted}
                                    >
                                      {t(path[i].label)}
                                    </SvgText>
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </Svg>
                        </ScrollView>
                        <Pill active>
                          {t(
                            path.some((p: any) => p.kind === "social")
                              ? "socialPath"
                              : "familyPath",
                          )}
                        </Pill>
                        <View style={{ gap: 13 }}>
                          {path.map((step: any, i: number) => (
                            <View
                              key={i}
                              style={[ui.row, { alignItems: "flex-start" }]}
                            >
                              <View
                                style={{
                                  width: 26,
                                  height: 26,
                                  borderRadius: 13,
                                  backgroundColor: C.soft,
                                  alignItems: "center",
                                }}
                              >
                                <Txt style={{ fontSize: 13 }}>{n(i + 1)}</Txt>
                              </View>
                              <View style={{ flex: 1 }}>
                                <Txt>
                                  {d(state.nodes.find(
                                      (n: any) => n.id === step.from,
                                    )?.name)}{" "}
                                  · {t(step.label)} ·{" "}
                                  {d(state.nodes.find(
                                      (n: any) => n.id === step.to,
                                    )?.name)}
                                </Txt>
                                <Txt style={ui.small}>
                                  {t(
                                    step.status === "confirmed"
                                      ? "confirmed"
                                      : "reported",
                                  )}
                                </Txt>
                              </View>
                            </View>
                          ))}
                        </View>
                      </>
                    ) : (
                      <Empty
                        icon="family"
                        title={t("noConnection")}
                        body={t("noConnectionBody")}
                      />
                    )}
                    <Button
                      variant="outline"
                      icon="plus"
                      disabled={!can(state, "edit")}
                      onPress={() => {
                        setRelativeOpen(true);
                        setRelativeName("");
                        setRelativeId("");
                      }}
                    >
                      {t("addRelative")}
                    </Button>
                  </View>
                  <View style={{ marginTop: 24, gap: 14 }}>
                    <Txt style={ui.h2}>{t("familyDetails")}</Txt>
                    <View style={ui.wrap}>
                      {state.nodes.slice(0, 13).map((node: any) => (
                        <View
                          key={node.id}
                          style={[
                            ui.card,
                            ui.row,
                            { padding: 15, minWidth: 200, flexGrow: 1 },
                          ]}
                        >
                          <Portrait
                            width={40}
                            height={48}
                            variant={node.variant}
                          />
                          <View>
                            <Txt style={{ fontSize: 15, fontWeight: "500" }}>
                              {d(node.name)}
                            </Txt>
                            {node.deceased && (
                              <Txt style={ui.small}>{t("deceased")}</Txt>
                            )}
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                </>
              )}
              {route === "profiles" && (
                <>
                  {title("profiles", "accessBody")}
                  <Button
                    style={{ alignSelf: "flex-start", marginBottom: 22 }}
                    icon="plus"
                    onPress={() => setForm({ initial: state.draft })}
                  >
                    {t("createProfile")}
                  </Button>
                  {myProfile ? (
                    <View style={{ gap: 22 }}>
                      <View style={[ui.card, { gap: 20 }]}>
                        <View
                          style={[
                            ui.row,
                            { alignItems: "flex-start", flexWrap: "wrap" },
                          ]}
                        >
                          <ProfilePortrait
                            lang={lang} primaryDemo={myProfile.primaryDemo}
                variant={myProfile.variant}
                            uri={myProfile.photos[0]}
                            width={100}
                            height={124}
                          />
                          <View style={{ flex: 1, minWidth: 180, gap: 7 }}>
                            <Txt style={ui.h2}>{candidateDisplayName(myProfile, lang)}</Txt>
                            <Txt style={ui.label}>
                              {myProfile.id} · {d(myProfile.city)}
                            </Txt>
                            <Txt style={{ fontSize: 14 }}>
                              {senderLabel(state.activeAccountId, myProfile.id)}
                            </Txt>
                            <View style={ui.wrap}>
                              <Pill active>{t(myProfile.status)}</Pill>
                            </View>
                          </View>
                        </View>
                        <View style={ui.wrap}>
                          <Button
                            variant="outline"
                            onPress={() => setDetail(myProfile.id)}
                          >
                            {t("viewProfile")}
                          </Button>
                          <Button
                            disabled={!can(state, "edit")}
                            onPress={() =>
                              setForm({ initial: myProfile, editing: true })
                            }
                          >
                            {t("edit")}
                          </Button>
                          {owner(state, myProfile.id)?.id ===
                            state.activeAccountId && (
                            <Button
                              variant="outline"
                              onPress={() => {
                                mutate((s) =>
                                  updateProfile(s, myProfile.id, {
                                    status:
                                      myProfile.status === "active"
                                        ? "paused"
                                        : "active",
                                  }),
                                );
                                notify(t("statusUpdated"));
                              }}
                            >
                              {t(
                                myProfile.status === "active"
                                  ? "pause"
                                  : "activate",
                              )}
                            </Button>
                          )}
                        </View>
                      </View>
                      <View style={[ui.card, { gap: 18 }]}>
                        <View
                          style={[
                            ui.row,
                            {
                              justifyContent: "space-between",
                              flexWrap: "wrap",
                            },
                          ]}
                        >
                          <Txt style={ui.h2}>{t("access")}</Txt>
                          <Button
                            variant="outline"
                            icon="plus"
                            onPress={() => setManagerOpen(true)}
                          >
                            {t("addManager")}
                          </Button>
                        </View>
                        <Txt style={ui.label}>{t("accessPrivacy")}</Txt>
                        {state.grants
                          .filter((g: any) => g.candidateId === myProfile.id)
                          .map((g: any) => (
                            <View
                              key={g.id}
                              style={{
                                padding: 16,
                                borderWidth: 1,
                                borderColor: C.line,
                                borderRadius: 12,
                                gap: 12,
                              }}
                            >
                              <View
                                style={[
                                  ui.row,
                                  {
                                    justifyContent: "space-between",
                                    flexWrap: "wrap",
                                  },
                                ]}
                              >
                                <View>
                                  <Txt style={ui.h3}>
                                    {d(state.accounts.find(
                                        (a: any) => a.id === g.accountId,
                                      )?.name)}
                                  </Txt>
                                  <Txt style={ui.label}>
                                    {t(g.relation)} · {t(g.level)} ·{" "}
                                    {t(
                                      g.status === "pending"
                                        ? "pending"
                                        : g.status,
                                    )}
                                  </Txt>
                                </View>
                                {owner(state, myProfile.id)?.id ===
                                  state.activeAccountId &&
                                  g.status !== "revoked" &&
                                  g.status !== "declined" && (
                                    <View style={ui.wrap}>
                                      {g.status === "pending" ? (
                                        <Button
                                          onPress={() =>
                                            mutate((s) =>
                                              decideGrant(s, g.id, g.level),
                                            )
                                          }
                                        >
                                          {t("approve")}
                                        </Button>
                                      ) : (
                                        <Button
                                          variant="outline"
                                          onPress={() =>
                                            mutate((s) =>
                                              decideGrant(
                                                s,
                                                g.id,
                                                g.level,
                                                "revoked",
                                              ),
                                            )
                                          }
                                        >
                                          {t("revoke")}
                                        </Button>
                                      )}
                                      {g.status === "pending" && (
                                        <Button
                                          variant="outline"
                                          onPress={() =>
                                            mutate((s) =>
                                              decideGrant(
                                                s,
                                                g.id,
                                                g.level,
                                                "declined",
                                              ),
                                            )
                                          }
                                        >
                                          {t("decline")}
                                        </Button>
                                      )}
                                    </View>
                                  )}
                              </View>
                              {owner(state, myProfile.id)?.id ===
                                state.activeAccountId &&
                                g.status === "approved" && (
                                  <Select
                                    label={t("access")}
                                    value={g.level}
                                    options={options([
                                      "reader",
                                      "restricted",
                                      "full",
                                    ])}
                                    onChange={(level: string) =>
                                      mutate((s) => decideGrant(s, g.id, level))
                                    }
                                  />
                                )}
                            </View>
                          ))}
                      </View>
                    </View>
                  ) : (
                    <Empty
                      icon="user"
                      title={t("pending")}
                      body={t("accessBody")}
                    />
                  )}
                </>
              )}
              {route === "catalogue" && (
                <DemoCatalogue
                  lang={lang}
                  onConnect={onConnect ? () => onConnect(lang) : undefined}
                />
              )}
              {route === "settings" && (
                <>
                  {title("settings")}
                  <View style={[ui.card, { maxWidth: 760, gap: 24 }]}>
                    <Select
                      label={t("language")}
                      value={lang}
                      options={[
                        { value: "en", label: "English" },
                        { value: "hi", label: "हिन्दी" },
                      ]}
                      onChange={(language: string) =>
                        setState((s: any) => ({ ...s, language }))
                      }
                    />
                    <Txt style={ui.h3}>{t("preview")}</Txt>
                    <Txt style={ui.body}>{t("previewDetail")}</Txt>
                    {onConnect && (
                      <Button variant="outline" onPress={() => onConnect(lang)}>
                        {lang === "hi"
                          ? "स्थानीय सेवा से जुड़ें"
                          : "Connect to local service"}
                      </Button>
                    )}
                    <Button variant="outline" onPress={() => setSwitcher(true)}>
                      {t("switchAccount")}
                    </Button>
                    <Button variant="outline" onPress={() => setSupport(true)}>
                      {t("support")}
                    </Button>
                    {can(state, "admin") && (
                      <Button variant="outline" onPress={() => nav("admin")}>
                        {t("admin")}
                      </Button>
                    )}
                    <View style={ui.divider} />
                    <Txt style={ui.label}>{t("resetHelp")}</Txt>
                    <Button variant="soft" onPress={() => setResetOpen(true)}>
                      {t("reset")}
                    </Button>
                  </View>
                </>
              )}
              {route === "admin" && (
                <>
                  {title("reviewDesk", "reviewBody")}
                  {can(state, "admin") ? (
                    <View style={{ gap: 16 }}>
                      {state.requests.map((request: any) => (
                        <View key={request.id} style={[ui.card, { gap: 13 }]}>
                          <Txt style={ui.label}>
                            {t(
                              request.kind === "catalogue"
                                ? "catalogue"
                                : request.kind === "support"
                                  ? "support"
                                  : "matchmaker",
                            )}
                          </Txt>
                          <Txt style={ui.h3}>{request.value}</Txt>
                          {request.canonical && (
                            <Txt style={ui.body}>
                              “{request.value}” · {request.canonical}
                            </Txt>
                          )}
                          <Txt style={ui.small}>
                            {request.submittedBy} · {t(request.status)}
                          </Txt>
                          {request.status === "pending" && (
                            <View style={ui.row}>
                              <Button
                                onPress={() =>
                                  mutate((s) =>
                                    reviewRequest(s, request.id, "approved"),
                                  )
                                }
                              >
                                {t("approve")}
                              </Button>
                              <Button
                                variant="outline"
                                onPress={() =>
                                  mutate((s) =>
                                    reviewRequest(s, request.id, "declined"),
                                  )
                                }
                              >
                                {t("decline")}
                              </Button>
                            </View>
                          )}
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Txt>{t("permission")}</Txt>
                  )}
                </>
              )}
            </View>
          </ScrollView>
          {!desktop && (
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-around",
                backgroundColor: C.white,
                borderTopWidth: 1,
                borderColor: C.line,
                paddingTop: 10,
                paddingBottom: 10,
              }}
            >
              {routes.map(([key, icon]) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  onPress={() => nav(key)}
                  style={{ alignItems: "center", gap: 4, flex: 1 }}
                >
                  <Icon
                    name={icon}
                    color={route === key ? C.accent : C.muted}
                    size={22}
                  />
                  <Txt
                    style={{
                      fontSize: 11,
                      lineHeight: 16,
                      color: route === key ? C.accent : C.muted,
                      fontWeight: route === key ? "600" : "400",
                    }}
                  >
                    {t(key)}
                  </Txt>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </View>

      <Sheet
        visible={filterOpen}
        title={t("filters")}
        onClose={() => setFilterOpen(false)}
        narrow
        footer={
          <Button onPress={() => setFilterOpen(false)}>{t("done")}</Button>
        }
      >
        <Select
          label={t("gender")}
          value={filters.gender ?? ""}
          options={options(["female", "male"], true)}
          onChange={(v: string) => setFilter("gender", v)}
        />
        <View style={ui.row}>
          <Select
            style={{ flex: 1 }}
            label={t("minAge")}
            value={String(filters.minAge ?? "")}
            options={ageFilterOptions(lang, filters.minAge ?? "")}
            onChange={(v: string) => setFilter("minAge", v)}
          />
          <Select
            style={{ flex: 1 }}
            label={t("maxAge")}
            value={String(filters.maxAge ?? "")}
            options={ageFilterOptions(lang, filters.maxAge ?? "")}
            onChange={(v: string) => setFilter("maxAge", v)}
          />
        </View>
        <Select
          label={t("city")}
          value={filters.city ?? ""}
          options={[
            { value: "", label: t("any") },
            ...cities.map((value) => ({ value, label: d(value) })),
          ]}
          onChange={(v: string) => setFilter("city", v)}
        />
        <View style={ui.row}>
          <Select
            style={{ flex: 1 }}
            label={t("minHeight")}
            value={String(filters.minHeight ?? "")}
            options={heightFilterOptions(lang, filters.minHeight ?? "")}
            onChange={(v: string) => setFilter("minHeight", v)}
          />
          <Select
            style={{ flex: 1 }}
            label={t("maxHeight")}
            value={String(filters.maxHeight ?? "")}
            options={heightFilterOptions(lang, filters.maxHeight ?? "")}
            onChange={(v: string) => setFilter("maxHeight", v)}
          />
        </View>
        <Field
          label={t("education")}
          value={filters.education ?? ""}
          onChangeText={(v: string) => setFilter("education", v)}
        />
        <Select
          label={t("parivaar")}
          value={filters.family ?? ""}
          options={[
            { value: "", label: t("any") },
            ...families.map((value) => ({ value, label: d(value) })),
          ]}
          onChange={(v: string) => setFilter("family", v)}
        />
        <Select
          label={t("marital")}
          value={filters.marital ?? ""}
          options={options(["never", "divorced", "widowed"], true)}
          onChange={(v: string) => setFilter("marital", v)}
        />
        <Select
          label={t("work")}
          value={filters.work ?? ""}
          options={options(
            ["employed", "business", "freelance", "studying", "notWorking"],
            true,
          )}
          onChange={(v: string) => setFilter("work", v)}
        />
        <Button variant="outline" onPress={resetFilters}>
          {t("clear")}
        </Button>
      </Sheet>
      <Sheet
        visible={!!selected}
        title={candidateDisplayName(selected, lang)}
        onClose={() => setDetail(null)}
      >
        {selected && (
          <>
            <View
              style={[
                ui.row,
                { gap: 24, alignItems: "flex-start", flexWrap: "wrap" },
              ]}
            >
              <ProfilePortrait
                lang={lang} primaryDemo={selected.primaryDemo}
                variant={selected.variant}
                uri={selected.photos[0]}
                width={mobile ? 130 : 210}
                height={mobile ? 170 : 255}
              />
              <View style={{ flex: 1, minWidth: 160, gap: 12 }}>
                <Txt
                  style={{ fontSize: 12, color: C.accent, letterSpacing: 1 }}
                >
                  {t("sampleLabel")}
                </Txt>
                <Txt style={ui.h2}>{candidateDisplayName(selected, lang)}</Txt>
                <Txt style={ui.body}>
                  {selected.id} · {n(ageAt(selected.dob))} {t("years")}
                </Txt>
                <Txt>
                  {d(selected.city)} · {selected.height ? formatHeight(selected.height, lang) : t("unknown")}
                </Txt>
                <Txt>{d(selected.education)}</Txt>
                <Txt>
                  {d(selected.job)} · {d(selected.company)}
                </Txt>
                {!!selected.workCity && (
                  <Txt>
                    {t("workCity")}: {d(selected.workCity)}
                  </Txt>
                )}
                <Pill>{t(selected.marital)}</Pill>
                <View style={ui.wrap}>
                  <Button
                    icon="heart"
                    onPress={() => {
                      setDetail(null);
                      openPing(selected.id);
                    }}
                  >
                    {t("interested")}
                  </Button>
                  <Button
                    variant="outline"
                    onPress={() => mutate((s) => saveProfile(s, selected.id))}
                  >
                    {t(
                      (state.saved[state.activeAccountId] ?? []).includes(
                        selected.id,
                      )
                        ? "unsave"
                        : "save",
                    )}
                  </Button>
                </View>
              </View>
            </View>
            <ProfileGallery key={selected.id} profile={selected} lang={lang} />
            <View style={ui.divider} />
            <Txt style={ui.h2}>{t("about")}</Txt>
            <Txt style={ui.body}>{selected.about || t("unknown")}</Txt>
            <ProfileExtrasDetails profile={selected} lang={lang} />
            <ProfileDetailsSummary profile={selected} lang={lang} />
            <Txt style={ui.h2}>{t("familyDetails")}</Txt>
            {!!selected.eventId && (
              <View style={{ gap: 5 }}>
                <Txt style={ui.label}>{t("eventId")}</Txt>
                <Txt>
                  {selected.eventId.eventName} · {n(selected.eventId.year)} ·{" "}
                  {selected.eventId.code}
                </Txt>
              </View>
            )}
            <View style={ui.wrap}>
              <View style={{ minWidth: 200, flex: 1 }}>
                <Txt style={ui.label}>{t("father")}</Txt>
                <Txt>{candidateDisplayName(selected, lang, "father")}</Txt>
              </View>
              <View style={{ minWidth: 200, flex: 1 }}>
                <Txt style={ui.label}>{t("mother")}</Txt>
                <Txt>{candidateDisplayName(selected, lang, "mother")}</Txt>
              </View>
            </View>
            <View style={ui.wrap}>
              {Object.entries(selected.branches).map(([key, value]) => (
                <View
                  key={key}
                  style={{
                    padding: 16,
                    borderWidth: 1,
                    borderColor: C.line,
                    borderRadius: 12,
                    minWidth: 150,
                    flex: 1,
                  }}
                >
                  <Txt style={ui.small}>{t(key)}</Txt>
                  <Txt>
                    {value === "Unknown" ? t("unknown") : d(String(value))}
                  </Txt>
                </View>
              ))}
            </View>
            <Button
              variant="outline"
              icon="family"
              onPress={() => {
                setConnectionTarget(selected.id);
                setDetail(null);
                nav("family");
              }}
            >
              {t("findConnection")}
            </Button>
            {selected.siblingSummary &&
              Object.values(selected.siblingSummary).some(
                (value) => value !== null,
              ) && (
                <View style={{ gap: 12 }}>
                  <Txt style={ui.h3}>{t("siblingSummary")}</Txt>
                  <View style={ui.wrap}>
                    {Object.entries(selected.siblingSummary).map(
                      ([key, value]) => (
                        <View
                          key={key}
                          style={{ minWidth: 180, flex: 1, gap: 4 }}
                        >
                          <Txt style={ui.label}>{t(key)}</Txt>
                          <Txt>
                            {value === null ? t("unanswered") : n(value)}
                          </Txt>
                        </View>
                      ),
                    )}
                  </View>
                </View>
              )}
            {selected.marital !== "never" && !!selected.children?.status && (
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
                    )[selected.children.status],
                  )}
                </Txt>
                {selected.children.status === "yes" && (
                  <>
                    <Txt>
                      {t("childrenCount")}:{" "}
                      {selected.children.count === null
                        ? t("unknown")
                        : n(selected.children.count)}
                    </Txt>
                    {!!selected.children.details && (
                      <Txt>{selected.children.details}</Txt>
                    )}
                  </>
                )}
              </View>
            )}
            <Txt style={ui.h2}>{t("contact")}</Txt>
            {selected.contacts.map((contact: any, i: number) => (
              <View
                key={i}
                style={[
                  ui.row,
                  { justifyContent: "space-between", flexWrap: "wrap" },
                ]}
              >
                <View>
                  <Txt>
                    {relationshipLabel(
                      lang,
                      contact.name,
                      contact.relation,
                      selected.name,
                      contact.relationDetails,
                    )}
                  </Txt>
                  <Txt style={ui.label}>{formatPhone(contact.phone, lang)}</Txt>
                  <View style={[ui.wrap, { marginTop: 5 }]}>
                    {contact.preferred && <Pill active>{t("preferred")}</Pill>}
                    {contact.whatsapp && <Pill>{t("whatsappAvailable")}</Pill>}
                  </View>
                </View>
                <IconButton
                  name="phone"
                  label={t("contact")}
                  onPress={() => notify(t("demoContact"))}
                />
              </View>
            ))}
            <View style={ui.divider} />
            <Txt style={ui.h2}>{t("biodata")}</Txt>
            <Txt style={ui.small}>
              {selected.biodata?.name ??
                (!selected.demoOnly ? t("samplePdf") : t("pdfHelp"))}
            </Txt>
            <Button
              variant="dark"
              icon="download"
              disabled={selected.demoOnly && !selected.biodata}
              onPress={async () => {
                try {
                  await downloadBiodata(selected);
                } catch {
                  notify(t("fileError"));
                }
              }}
            >
              {t("download")}
            </Button>
          </>
        )}
      </Sheet>
      <Sheet
        visible={!!target}
        title={t("sendInterest")}
        onClose={() => setPingTarget(null)}
        narrow
      >
        {target && (
          <>
            <View
              style={{
                padding: 16,
                borderRadius: 12,
                backgroundColor: C.soft,
                gap: 5,
              }}
            >
              <Txt style={ui.small}>{t("sender")}</Txt>
              <Txt style={{ fontWeight: "600" }}>
                {senderLabel(
                  state.activeAccountId,
                  state.representedCandidateId,
                )}
              </Txt>
            </View>
            <Select
              label={t("recipient")}
              value={pingRecipient}
              options={recipients(state, target.id).map((a: any) => ({
                value: a.id,
                label: senderLabel(a.id, target.id),
              }))}
              onChange={setPingRecipient}
            />
            <Txt style={ui.h3}>{t("chooseTemplate")}</Txt>
            {["interest", "call", "contact"].map((template) => (
              <Pressable
                key={template}
                accessibilityRole="radio"
                accessibilityState={{ selected: pingTemplate === template }}
                onPress={() => setPingTemplate(template)}
                style={{
                  padding: 16,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: pingTemplate === template ? C.accent : C.line,
                  backgroundColor:
                    pingTemplate === template ? C.accentLight : C.white,
                }}
              >
                <Txt style={{ fontSize: 15 }}>
                  {t(template === "contact" ? "shareContact" : template)}
                </Txt>
                {template === "contact" && (
                  <Txt style={[ui.small, { marginTop: 8 }]}>
                    {d(preferredContact(myProfile)?.name)} ·{" "}
                    {formatPhone(preferredContact(myProfile)?.phone, lang)}
                  </Txt>
                )}
              </Pressable>
            ))}
            <Txt style={ui.small}>
              {t("visibleTo")}:{" "}
              {[
                ...new Set([
                  state.activeAccountId,
                  pingRecipient,
                  owner(state, state.representedCandidateId)?.id,
                  owner(state, target.id)?.id,
                ]),
              ]
                .map((id) => d(state.accounts.find((a: any) => a.id === id)?.name))
                .filter(Boolean)
                .join(", ")}
            </Txt>
            <Txt style={{ fontSize: 14, color: C.accent }}>
              {n(Math.max(
                0,
                3 - quotaUsed(state, state.representedCandidateId, target.id),
              ))}{" "}
              {t("remaining")}
            </Txt>
            <Button
              icon="heart"
              disabled={
                pingBusy ||
                quotaUsed(state, state.representedCandidateId, target.id) >= 3
              }
              onPress={() => {
                setPingBusy(true);
                try {
                  const next = sendPing(state, {
                    recipientId: pingRecipient,
                    toCandidateId: target.id,
                    templateId: pingTemplate,
                    requestId: pingRequest,
                  });
                  setState(next);
                  setPingTarget(null);
                  notify(t("sent"));
                } catch (error: any) {
                  notify(t(error.message));
                } finally {
                  setPingBusy(false);
                }
              }}
            >
              {t("send")}
            </Button>
          </>
        )}
      </Sheet>
      <Sheet
        visible={switcher}
        title={t("switchAccount")}
        onClose={() => setSwitcher(false)}
        narrow
      >
        <Txt style={ui.body}>{t("switchHelp")}</Txt>
        {state.accounts.map((account: any) => (
          <Pressable
            key={account.id}
            accessibilityRole="button"
            onPress={() => switchMember(account.id)}
            style={[
              ui.row,
              {
                padding: 13,
                borderRadius: 10,
                backgroundColor:
                  state.activeAccountId === account.id ? C.soft : C.white,
                justifyContent: "space-between",
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Txt style={{ fontWeight: "600" }}>{d(account.name)}</Txt>
              <Txt style={ui.small}>
                {account.kind === "admin"
                  ? t("admin")
                  : account.candidateId
                    ? t("self")
                    : state.grants
                        .filter((g: any) => g.accountId === account.id)
                        .map(
                          (g: any) =>
                            `${t(g.relation)} · ${t(g.level)} · ${t(g.status)}`,
                        )
                        .join(", ")}
              </Txt>
            </View>
            {state.activeAccountId === account.id && <Icon name="check" />}
          </Pressable>
        ))}
      </Sheet>
      <Sheet
        visible={!!form}
        title={t(form?.editing ? "edit" : "createProfile")}
        onClose={() => setForm(null)}
      >
        {form && (
          <ProfileForm
            key={form.editing ? form.initial.id : "new"}
            lang={lang}
            initial={
              form.editing
                ? {
                    ...form.initial,
                    ...(owner(state, form.initial.id)?.id ===
                    state.activeAccountId
                      ? {
                          phone: current.verificationPhone ?? "",
                          email: current.email ?? "",
                          emailVerified: current.emailVerified === true,
                        }
                      : { phone: "", email: "" }),
                  }
                : form.initial
            }
            editing={form.editing}
            canEditIdentity={
              !form.editing ||
              owner(state, form.initial.id)?.id === state.activeAccountId
            }
            notify={notify}
            onDraft={(draft: any) => setState((s: any) => ({ ...s, draft }))}
            onSave={(draft: any) => {
              try {
                const {
                  phone,
                  email,
                  verified,
                  emailVerified,
                  ...publicDraft
                } = draft;
                const changes =
                  form.editing &&
                  owner(state, form.initial.id)?.id !== state.activeAccountId
                    ? publicDraft
                    : draft;
                setState(
                  form.editing
                    ? updateProfile(state, form.initial.id, {
                        ...changes,
                        height: draft.height ? Number(draft.height) : null,
                      })
                    : createCandidate(state, draft),
                );
                setForm(null);
                nav("profiles");
                notify(t("profileCreated"));
              } catch (error: any) {
                notify(t(error.message));
              }
            }}
          />
        )}
      </Sheet>
      <Sheet
        visible={managerOpen}
        title={t("addManager")}
        onClose={() => setManagerOpen(false)}
        narrow
      >
        <Txt style={ui.body}>{t("accessBody")}</Txt>
        <Field
          label={t("name")}
          value={managerName}
          onChangeText={setManagerName}
        />
        <Field
          label={t("phone")}
          value={managerPhone}
          onChangeText={setManagerPhone}
          keyboardType="phone-pad"
        />
        <Select
          label={t("relationship")}
          value={managerRelation}
          options={options([
            "father",
            "mother",
            "brother",
            "sister",
            "mama",
            "mausi",
            "relative",
          ])}
          onChange={setManagerRelation}
        />
        <Select
          label={t("access")}
          value={managerLevel}
          options={options(["reader", "restricted", "full"])}
          onChange={setManagerLevel}
        />
        <Txt style={ui.small}>{t("verifyHelp")}</Txt>
        <Field
          label={t("code")}
          value={managerCode}
          onChangeText={setManagerCode}
        />
        <Button
          onPress={() => {
            try {
              setState(
                requestManager(state, {
                  name: managerName,
                  phone: managerPhone,
                  relation: managerRelation,
                  level: managerLevel,
                  candidateId: state.representedCandidateId,
                  verified: managerCode === "123456",
                }),
              );
              setManagerOpen(false);
              setManagerName("");
              setManagerPhone("");
              setManagerCode("");
              notify(t("requestSaved"));
            } catch (error: any) {
              notify(t(error.message));
            }
          }}
        >
          {t("requestAccess")}
        </Button>
      </Sheet>
      <Sheet
        visible={relativeOpen}
        title={t("addRelative")}
        onClose={() => setRelativeOpen(false)}
        narrow
      >
        <Field
          label={t("relativeName")}
          value={relativeName}
          onChangeText={(value: string) => {
            setRelativeName(value);
            setRelativeId("");
          }}
        />
        <Select
          label={t("relationship")}
          value={relation}
          options={options([
            "mother",
            "father",
            "brother",
            "sister",
            "spouse",
            "friend",
          ])}
          onChange={setRelation}
        />
        {relativeName.length > 1 && (
          <>
            <Txt style={ui.label}>{t("existingPeople")}</Txt>
            {state.nodes
              .filter(
                (n: any) =>
                  n.id !== state.representedCandidateId &&
                  n.name.toLowerCase().includes(relativeName.toLowerCase()),
              )
              .map((n: any) => (
                <Pill
                  key={n.id}
                  active={relativeId === n.id}
                  onPress={() => setRelativeId(n.id)}
                >
                  {d(n.name)}
                  {n.deceased ? ` · ${t("deceased")}` : ""}
                </Pill>
              ))}
            <Check
              label={t("createPerson")}
              value={!relativeId}
              onChange={() => setRelativeId("")}
            />
          </>
        )}
        <Button
          disabled={!relativeName.trim()}
          onPress={() => {
            try {
              setState(
                addRelationship(state, {
                  from: state.representedCandidateId,
                  to: relativeId || undefined,
                  newName: relativeName,
                  relation,
                }),
              );
              setRelativeOpen(false);
              notify(t("relationshipSaved"));
            } catch (error: any) {
              notify(t(error.message));
            }
          }}
        >
          {t("done")}
        </Button>
      </Sheet>
      <Sheet
        visible={support}
        title={t("matchmaker")}
        onClose={() => setSupport(false)}
        narrow
      >
        <Txt style={ui.body}>{t("supportBody")}</Txt>
        <Button
          onPress={() => {
            setState((s: any) => ({
              ...s,
              requests: [
                ...s.requests,
                {
                  id: uid(),
                  kind: "support",
                  value: myProfile?.name ?? current?.name,
                  submittedBy: current?.name,
                  status: "pending",
                },
              ],
            }));
            setSupport(false);
            notify(t("supportSaved"));
          }}
        >
          {t("requestHelp")}
        </Button>
      </Sheet>
      <Sheet
        visible={resetOpen}
        title={t("resetConfirm")}
        onClose={() => setResetOpen(false)}
        narrow
      >
        <Txt style={ui.body}>{t("resetHelp")}</Txt>
        <Button
          onPress={() => {
            setState({ ...createInitialState(), language: lang });
            setRoute("discover");
            setResetOpen(false);
            resetFilters();
          }}
        >
          {t("reset")}
        </Button>
      </Sheet>
      {!!replyPing && <Sheet visible title={replyTr(lang, "title")} onClose={() => setReplyPingId(null)} narrow>
        <ShortReplyPanel key={`${replyAccountId}:${replyCandidateId}:${replyPing.id}`}
          lang={lang} pingId={replyPing.id} preferredCandidateId={replyCandidateId}
          candidates={[
            { id: replyPing.fromCandidateId, name: replyPing.fromCandidateName },
            { id: replyPing.toCandidateId, name: replyPing.toCandidateName },
          ]}
          isCurrent={replyCurrent}
          loadPage={async query => listShortReplies(liveState.current, replyPing.id, query)}
          sendReply={async input => {
            if (!replyCurrent()) throw new Error("authentication_superseded");
            const next = sendShortReply(liveState.current, { ...input, pingId: replyPing.id, requestId: uid() });
            liveState.current = next; setState(next);
            return { message: next.shortReplies.at(-1), context: getReplyContext(next, replyPing.id) };
          }}
          closeConversation={async fromCandidateId => {
            if (!replyCurrent()) throw new Error("authentication_superseded");
            const next = closeReplyConversation(liveState.current, { pingId: replyPing.id, fromCandidateId });
            liveState.current = next; setState(next);
            return { context: getReplyContext(next, replyPing.id) };
          }} />
      </Sheet>}
      {!!toast && (
        <Pressable
          accessibilityRole="alert"
          onPress={() => setToast("")}
          style={{
            position: "absolute",
            bottom: desktop ? 24 : 88,
            left: mobile ? 18 : undefined,
            right: mobile ? 18 : 28,
            maxWidth: desktop ? 500 : undefined,
            padding: 17,
            backgroundColor: C.ink,
            borderRadius: 12,
            shadowColor: "#000",
            shadowOpacity: 0.12,
            shadowRadius: 20,
          }}
        >
          <Txt style={{ color: "white", fontSize: 15 }}>{toast}</Txt>
        </Pressable>
      )}
    </View>
  );
}
