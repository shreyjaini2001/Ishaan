import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { Button, C, Check, Field, Pill, Select, Sheet, Txt, ui } from "./ui";
import { catalogueLabel, INITIAL_PARIVAARS, resolveParivaar, suggestParivaars } from "./catalogue.mjs";
import { catalogueTr } from "./catalogue-i18n";
import { formatNumber } from "./display.mjs";

type Entry = { id: string; name: string; nameHi: string; context: string; aliases: string[] };
type Submission = {
  id: string; name: string; nameHi?: string; context?: string; note?: string;
  targetEntryId?: string | null; status: string; createdAt: string;
  requester?: { id: string; name: string };
  decision?: { action: string; entryId?: string; name?: string; nameHi?: string; context?: string; note: string; reviewedAt: string } | null;
};
type Page = { items: Submission[]; total: number; offset: number; limit: number };
type ReviewDraft = { submission: Submission; action: string; entryId: string; name: string; nameHi: string; context: string; note: string };
const pageSize = 20;

/** Read-only examples for the device preview. This component never contacts the service. */
export function DemoCatalogue({ lang, onConnect }: { lang: string; onConnect?: () => void }) {
  const t = (key: string) => catalogueTr(lang, key);
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState("");
  const entries: Entry[] = query.trim() ? suggestParivaars(INITIAL_PARIVAARS, query, 20) : INITIAL_PARIVAARS;
  return <View style={{ width: "100%", maxWidth: 1120, gap: 20 }}>
    <Txt accessibilityRole="header" style={ui.title}>{t("title")}</Txt>
    <View style={ui.wrap}><Pill>{t("demoTitle")}</Pill></View>
    <Txt style={ui.body}>{t("demoIntroduction")}</Txt>
    <Field label={t("search")} value={query} maxLength={120} onChangeText={setQuery} />
    <Txt style={ui.small}>{t("demoSearchHelp")}</Txt>
    {!entries.length && <Txt accessibilityLiveRegion="polite" style={ui.body}>{t("demoNoMatches")}</Txt>}
    <View style={[ui.wrap, { alignItems: "flex-start" }]}>
      {entries.map(entry => <View key={entry.id} style={[ui.card, { width: width >= 900 ? "48%" : "100%", gap: 7 }]}>
        <Txt accessibilityRole="header" style={ui.h3}>{catalogueLabel(entry, lang)}</Txt>
        <Txt style={ui.small}>{lang === "hi" ? entry.name : entry.nameHi}</Txt>
        {!!entry.context && <Txt style={ui.body}>{entry.context}</Txt>}
        {!!entry.aliases.length && <Txt style={ui.small}>{t("aliases")}: {entry.aliases.join(" · ")}</Txt>}
      </View>)}
    </View>
    {onConnect && <View style={[ui.card, { gap: 12 }]}>
      <Txt style={ui.body}>{t("demoAccessHelp")}</Txt>
      <Button onPress={onConnect} style={{ flexDirection: "column", alignItems: "stretch" }}>{t("demoConnect")}</Button>
    </View>}
  </View>;
}

/** An explicit selection links an ID. Merely finding a close spelling never changes a profile. */
export function ParivaarPicker({ lang, label, value = "Unknown", entryId, entries = INITIAL_PARIVAARS, onChange, style, serviceMode = false, onRequest }: {
  lang: string; label: string; value?: string; entryId?: string | null; entries?: Entry[];
  onChange: (name: string, id: string | null) => void; style?: any; serviceMode?: boolean; onRequest?: (name: string) => void;
}) {
  const t = (key: string) => catalogueTr(lang, key);
  // Absent IDs belong to older profiles. An explicit null remains unreviewed,
  // even when its text later happens to match an approved name.
  const selected = entryId === undefined
    ? resolveParivaar(entries, value)
    : entries.find(entry => entry.id === entryId && entry.name === value);
  const custom = !selected && value !== "Unknown";
  const suggestions: Entry[] = custom && value.trim() ? suggestParivaars(entries, value) : [];
  return <View style={[style, { gap: 10 }]}>
    <Select label={label} value={selected?.id ?? (custom ? "__other" : "__unknown")}
      options={[
        { value: "__unknown", label: t("unknown") },
        ...entries.map(entry => ({ value: entry.id, label: catalogueLabel(entry, lang) })),
        { value: "__other", label: t("other") },
      ]}
      onChange={(id: string) => {
        if (id === "__unknown") onChange("Unknown", null);
        else if (id === "__other") onChange(custom ? value : "", null);
        else {
          const entry = entries.find(item => item.id === id);
          if (entry) onChange(entry.name, entry.id);
        }
      }} />
    {selected?.context ? <Txt style={ui.small}>{selected.context}</Txt> : null}
    {custom && <>
      <Field label={t("customName")} value={value} maxLength={120} onChangeText={(name: string) => onChange(name, null)} />
      <Txt style={ui.small}>{t("customHelp")}</Txt>
      {suggestions.length > 0 && <View style={{ gap: 9, padding: 12, backgroundColor: C.soft, borderRadius: 10 }}>
        <Txt style={ui.label}>{t("suggestions")}</Txt>
        <Txt style={ui.small}>{t("searchHelp")}</Txt>
        {suggestions.map(entry => <View key={entry.id} style={{ gap: 5 }}>
          <Button variant="outline" onPress={() => onChange(entry.name, entry.id)}>{t("useName")} · {catalogueLabel(entry, lang)}</Button>
          {!!entry.context && <Txt style={ui.small}>{entry.context}</Txt>}
        </View>)}
      </View>}
      {serviceMode && onRequest ? <>
        <Button variant="soft" onPress={() => onRequest(value)}>{t("requestReview")}</Button>
        <Txt style={ui.small}>{t("requestHelp")}</Txt>
      </> : !serviceMode ? <Txt style={ui.small}>{t("demoHelp")}</Txt> : null}
    </>}
  </View>;
}

/** Private submissions and reviewer notes are scoped to this mounted account and authority generation. */
export function ConnectedCatalogues({ session, scope, accountId, entries, reviewer, lang, initialName = "" }: {
  session: any; scope: number; accountId: string; entries: Entry[]; reviewer: boolean; lang: string; initialName?: string;
}) {
  const t = (key: string) => catalogueTr(lang, key);
  const n = (value: number) => formatNumber(value, lang);
  const { width } = useWindowDimensions();
  const [mode, setMode] = useState("browse");
  const [query, setQuery] = useState("");
  const [own, setOwn] = useState<Page | null>(null);
  const [queue, setQueue] = useState<Page | null>(null);
  const [requestOpen, setRequestOpen] = useState(!!initialName);
  const [request, setRequest] = useState({ kind: "new", name: initialName, nameHi: "", context: "", note: "", targetEntryId: "" });
  const [review, setReview] = useState<ReviewDraft | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewDenied, setReviewDenied] = useState(false);
  const mounted = useRef(false);
  const operation = useRef<symbol | null>(null);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; operation.current = null; }; }, []);
  const current = () => {
    const live = session.getSnapshot();
    return mounted.current && live.phase === "ready" && live.account?.id === accountId && live.mediaScope === scope;
  };
  const mayReview = () => current() && !reviewDenied && reviewer && session.getSnapshot().catalogueReviewer === true;
  const reviewVisible = reviewer && !reviewDenied;
  function clearReview() { setQueue(null); setReview(null); setConfirmed(false); }
  useLayoutEffect(() => { if (!reviewer) { clearReview(); if (mode === "review") setMode("browse"); } }, [reviewer]);
  function errorKey(error: any) {
    if (error?.code === "catalogue_name_exists") return "duplicate";
    if (["catalogue_already_reviewed", "catalogue_duplicate_submission", "idempotency_conflict"].includes(error?.code)) return "conflict";
    if (["rate_limited", "catalogue_pending_limit"].includes(error?.code)) return "limit";
    if (["permission", "unauthenticated", "authentication_superseded", "not_found"].includes(error?.code) || [401, 403, 404].includes(error?.status)) return "unavailable";
    if ([400, 422].includes(error?.status) || error?.code === "validation") return "invalid";
    return "error";
  }
  async function run(action: (valid: () => boolean) => Promise<void>, needsReview = false) {
    if (!current() || operation.current || (needsReview && !mayReview())) return;
    const token = Symbol("catalogue-operation"); operation.current = token;
    const valid = () => current() && operation.current === token && (!needsReview || mayReview());
    setBusy(true); setFailure(""); setNotice("");
    try { await action(valid); }
    catch (error) {
      if (current() && operation.current === token) {
        const key = errorKey(error);
        if (needsReview && (key === "unavailable" || !mayReview())) {
          clearReview(); setReviewDenied(true); setMode("browse"); setFailure("reviewDenied");
        } else {
          setFailure(key);
          if (key === "unavailable") { setOwn(null); clearReview(); setRequestOpen(false); setRequest({ kind: "new", name: "", nameHi: "", context: "", note: "", targetEntryId: "" }); }
        }
      }
    } finally {
      if (current() && operation.current === token) {
        setBusy(false);
        if (needsReview && !mayReview()) clearReview();
      }
      if (operation.current === token) operation.current = null;
    }
  }
  async function readPage(valid: () => boolean, isReview: boolean, offset = 0) {
    if (isReview && !mayReview()) return;
    const read = (nextOffset: number) => isReview
      ? session.listCatalogueReview({ limit: pageSize, offset: nextOffset, status: "pending" })
      : session.listCatalogueSubmissions({ limit: pageSize, offset: nextOffset });
    let result: Page = await read(offset);
    if (!valid() || !result) return;
    if (!result.items.length && offset > 0) {
      result = await read(Math.max(0, Math.floor((result.total - 1) / pageSize) * pageSize));
      if (!valid() || !result) return;
    }
    if (isReview) setQueue(result); else setOwn(result);
  }
  useEffect(() => {
    if (mode === "mine" && !own) void run(valid => readPage(valid, false));
    else if (mode === "review" && reviewVisible && !queue) void run(valid => readPage(valid, true), true);
  }, [mode]);
  function updateRequest(key: string, value: string) { if (!busy) setRequest(previous => ({ ...previous, [key]: value })); }
  function updateReview(key: string, value: string) {
    if (!busy) { setReview(previous => previous ? { ...previous, [key]: value } : null); setConfirmed(false); }
  }
  async function submit() {
    if (!request.name.trim() || (request.kind === "alias" && !request.targetEntryId)) return;
    const input = {
      name: request.name.trim(), nameHi: request.nameHi.trim(), context: request.context.trim(), note: request.note.trim(),
      ...(request.kind === "alias" ? { targetEntryId: request.targetEntryId } : {}),
    };
    await run(async valid => {
      const result = await session.submitCatalogue(input);
      if (!valid() || !result) return;
      setRequestOpen(false); setRequest({ kind: "new", name: "", nameHi: "", context: "", note: "", targetEntryId: "" });
      setNotice("submitted");
      try { await readPage(valid, false); }
      catch (error) { if (valid()) { setOwn(null); setFailure(errorKey(error) === "unavailable" ? "unavailable" : "refreshFailed"); } }
      if (valid()) setMode("mine");
    });
  }
  function beginReview(submission: Submission) {
    if (busy || !mayReview()) return;
    setReview({ submission, action: submission.targetEntryId ? "alias" : "create", entryId: submission.targetEntryId ?? "", name: submission.name, nameHi: submission.nameHi ?? "", context: submission.context ?? "", note: "" });
    setConfirmed(false); setFailure(""); setNotice("");
  }
  async function decide() {
    if (!review || !confirmed || !review.note.trim() || !mayReview()) return;
    if (review.action === "create" && !review.name.trim()) return;
    if (review.action === "alias" && !review.entryId) return;
    const chosen = review;
    const input = { action: chosen.action, note: chosen.note.trim(),
      ...(chosen.action === "create" ? { name: chosen.name.trim(), nameHi: chosen.nameHi.trim(), context: chosen.context.trim() } : {}),
      ...(chosen.action === "alias" ? { entryId: chosen.entryId } : {}),
    };
    await run(async valid => {
      const result = await session.decideCatalogue(chosen.submission.id, input);
      if (!valid() || !result) return;
      // Clear the confirmed write before refreshing, so a refresh failure cannot resubmit it.
      setReview(null); setConfirmed(false); setNotice("decided"); setQueue(null); setOwn(null);
      try {
        await session.refreshCatalogue();
        if (valid()) await readPage(valid, true, queue?.offset ?? 0);
      } catch (error) {
        if (valid()) {
          if (errorKey(error) === "unavailable") { clearReview(); setReviewDenied(true); setMode("browse"); setFailure("reviewDenied"); }
          else setFailure("refreshFailed");
        }
      }
    }, true);
  }
  function Feedback() {
    return <>{!!failure && <Txt accessibilityRole="alert" style={{ color: C.error }}>{t(failure)}</Txt>}
      {!!notice && <Txt accessibilityLiveRegion="polite">{t(notice)}</Txt>}
      {busy && <Txt accessibilityLiveRegion="polite" style={ui.small}>{t("working")}</Txt>}</>;
  }
  function EntryDetails({ entry }: { entry: Entry }) {
    return <View style={{ gap: 5 }}>
      <Txt style={ui.h3}>{catalogueLabel(entry, lang)}</Txt>
      {!!entry.context && <Txt style={ui.body}>{entry.context}</Txt>}
      {!!entry.aliases.length && <Txt style={ui.small}>{t("aliases")}: {entry.aliases.join(" · ")}</Txt>}
      {lang === "hi" && entry.nameHi && entry.name !== entry.nameHi && <Txt style={ui.small}>{entry.name}</Txt>}
      {lang !== "hi" && entry.nameHi && <Txt style={ui.small}>{entry.nameHi}</Txt>}
    </View>;
  }
  function SubmissionDetails({ item }: { item: Submission }) {
    const target = entries.find(entry => entry.id === item.targetEntryId);
    return <View style={{ gap: 7 }}>
      <Txt style={ui.h3}>{lang === "hi" && item.nameHi ? item.nameHi : item.name}</Txt>
      {!!item.nameHi && <Txt style={ui.small}>{lang === "hi" ? item.name : item.nameHi}</Txt>}
      <View style={ui.wrap}><Pill active={item.status === "pending"}>{t(item.status)}</Pill></View>
      {item.targetEntryId ? <Txt style={ui.small}>{t("target")}: {target ? catalogueLabel(target, lang) : item.targetEntryId}</Txt> : null}
      {!!item.context && <Txt style={ui.body}>{t("context")}: {item.context}</Txt>}
      {!!item.note && <Txt style={ui.body}>{t("note")}: {item.note}</Txt>}
      {!!item.requester && <Txt style={ui.small}>{t("requestedBy")}: {item.requester.name}</Txt>}
      {!!item.createdAt && <Txt style={ui.small}>{t("submittedAt")}: {new Date(item.createdAt).toLocaleDateString(lang === "hi" ? "hi-IN-u-nu-deva" : "en-IN")}</Txt>}
      {item.decision && <View style={{ gap: 5, padding: 12, backgroundColor: C.soft, borderRadius: 10 }}>
        <Txt style={ui.label}>{t("decision")}: {t(item.decision.action)}</Txt>
        {!!item.decision.name && <Txt>{lang === "hi" && item.decision.nameHi ? item.decision.nameHi : item.decision.name}</Txt>}
        {!!item.decision.entryId && <Txt>{catalogueLabel(entries.find(entry => entry.id === item.decision?.entryId) ?? { name: item.decision.entryId, nameHi: "" }, lang)}</Txt>}
        <Txt style={ui.small}>{t("reviewNote")}: {item.decision.note}</Txt>
      </View>}
    </View>;
  }
  function Pages({ page, isReview }: { page: Page | null; isReview: boolean }) {
    return <View style={{ gap: 16 }}>
      <Button variant="outline" disabled={busy} onPress={() => run(valid => readPage(valid, isReview, page?.offset ?? 0), isReview)}>{t("refresh")}</Button>
      {!page && !failure && <Txt style={ui.body}>{t("loading")}</Txt>}
      {page && <>
        {!page.items.length && <Txt style={ui.body}>{t(isReview ? "queueEmpty" : "ownEmpty")}</Txt>}
        {page.items.map(item => <View key={item.id} style={[ui.card, { gap: 14 }]}>
          <SubmissionDetails item={item} />
          {isReview && item.status === "pending" && <Button disabled={busy} variant="outline" onPress={() => beginReview(item)}>{t("openReview")}</Button>}
        </View>)}
        {page.total > 0 && <Txt style={ui.small}>{t("page")}: {n(page.offset + 1)}–{n(Math.min(page.offset + page.items.length, page.total))} / {n(page.total)}</Txt>}
        <View style={ui.wrap}>
          {page.offset > 0 && <Button variant="outline" disabled={busy} onPress={() => run(valid => readPage(valid, isReview, Math.max(0, page.offset - pageSize)), isReview)}>{t("previous")}</Button>}
          {page.offset + page.items.length < page.total && <Button variant="outline" disabled={busy} onPress={() => run(valid => readPage(valid, isReview, page.offset + pageSize), isReview)}>{t("next")}</Button>}
        </View>
      </>}
    </View>;
  }
  const matches: Entry[] = query.trim() ? suggestParivaars(entries, query, 50) : entries;
  const requestMatches: Entry[] = request.name.trim() ? suggestParivaars(entries, request.name) : [];
  const targetOptions = [{ value: "", label: t("chooseTarget") }, ...entries.map(entry => ({ value: entry.id, label: catalogueLabel(entry, lang) }))];
  return <View style={{ gap: 20 }}>
    <Txt accessibilityRole="header" style={ui.title}>{t("title")}</Txt>
    <Txt style={ui.body}>{t("introduction")}</Txt>
    <Txt style={ui.small}>{t("requestPrivacy")}</Txt>
    <View style={ui.wrap}>
      {["browse", "mine", ...(reviewVisible ? ["review"] : [])].map(key => <Pill key={key} active={mode === key} onPress={() => { if (!busy) { setMode(key); setFailure(""); setNotice(""); } }}>{t(key === "review" ? "reviewQueue" : key)}</Pill>)}
      <Button variant="soft" disabled={busy} onPress={() => { setRequestOpen(true); setFailure(""); setNotice(""); }}>{t("newRequest")}</Button>
    </View>
    <Feedback />
    {mode === "browse" && <>
      <Field label={t("search")} value={query} maxLength={120} onChangeText={setQuery} />
      <Txt style={ui.small}>{t("searchHelp")}</Txt>
      <Button variant="outline" disabled={busy} onPress={() => run(async () => { await session.refreshCatalogue(); })}>{t("refresh")}</Button>
      {!matches.length && <Txt style={ui.body}>{t(entries.length ? "noMatches" : "noEntries")}</Txt>}
      <View style={[ui.wrap, { alignItems: "flex-start" }]}>
        {matches.map(entry => <View key={entry.id} style={[ui.card, { width: width >= 900 ? "48%" : "100%", gap: 10 }]}><EntryDetails entry={entry} /></View>)}
      </View>
    </>}
    {mode === "mine" && <Pages page={own} isReview={false} />}
    {mode === "review" && reviewVisible && <Pages page={queue} isReview />}
    <Sheet visible={requestOpen} title={t("newRequest")} onClose={() => { if (!busy) setRequestOpen(false); }} narrow>
      <Feedback />
      <Select label={t("requestType")} value={request.kind} options={[{ value: "new", label: t("newName") }, { value: "alias", label: t("newAlias") }]} onChange={(value: string) => updateRequest("kind", value)} />
      <Field label={t("name")} value={request.name} maxLength={120} onChangeText={(value: string) => updateRequest("name", value)} />
      <Field label={t("nameHi")} value={request.nameHi} maxLength={120} onChangeText={(value: string) => updateRequest("nameHi", value)} />
      {requestMatches.length > 0 && <View style={{ gap: 10 }}>
        <Txt style={ui.label}>{t("suggestions")}</Txt><Txt style={ui.small}>{t("searchHelp")}</Txt>
        {requestMatches.map(entry => <View key={entry.id} style={{ gap: 5 }}>
          <Button variant="outline" disabled={busy} onPress={() => setRequest(previous => ({ ...previous, kind: "alias", targetEntryId: entry.id }))}>{t("useName")} · {catalogueLabel(entry, lang)}</Button>
          {!!entry.context && <Txt style={ui.small}>{entry.context}</Txt>}
        </View>)}
      </View>}
      {request.kind === "alias" && <Select label={t("target")} value={request.targetEntryId} options={targetOptions} onChange={(value: string) => updateRequest("targetEntryId", value)} />}
      <Field label={t("context")} value={request.context} maxLength={500} multiline onChangeText={(value: string) => updateRequest("context", value)} />
      <Txt style={ui.small}>{t("contextHelp")}</Txt>
      <Field label={t("note")} value={request.note} maxLength={1000} multiline onChangeText={(value: string) => updateRequest("note", value)} />
      <Txt style={ui.small}>{t("noteHelp")}</Txt>
      <Button disabled={busy || !request.name.trim() || (request.kind === "alias" && !request.targetEntryId)} onPress={submit}>{t("submit")}</Button>
      <Button variant="outline" disabled={busy} onPress={() => setRequestOpen(false)}>{t("cancel")}</Button>
    </Sheet>
    <Sheet visible={!!review && reviewVisible} title={t("openReview")} onClose={() => { if (!busy) { setReview(null); setConfirmed(false); } }}>
      {review && reviewVisible && <>
        <Feedback /><SubmissionDetails item={review.submission} />
        <Txt style={ui.body}>{t("reviewHelp")}</Txt>
        <Select label={t("decision")} value={review.action} options={["create", "alias", "reject"].map(value => ({ value, label: t(value) }))} onChange={(value: string) => updateReview("action", value)} />
        {review.action === "create" && <>
          <Field label={t("standardName")} value={review.name} maxLength={120} onChangeText={(value: string) => updateReview("name", value)} />
          <Field label={t("nameHi")} value={review.nameHi} maxLength={120} onChangeText={(value: string) => updateReview("nameHi", value)} />
          <Field label={t("context")} value={review.context} maxLength={500} multiline onChangeText={(value: string) => updateReview("context", value)} />
        </>}
        {review.action === "alias" && <Select label={t("target")} value={review.entryId} options={targetOptions} onChange={(value: string) => updateReview("entryId", value)} />}
        {review.action !== "reject" && <Txt style={ui.small}>{t("publishHelp")}</Txt>}
        <Field label={t("reviewNote")} value={review.note} maxLength={1000} multiline onChangeText={(value: string) => updateReview("note", value)} />
        <Check value={confirmed} onChange={() => { if (!busy) setConfirmed(!confirmed); }} label={t("confirmReview")} />
        <Button disabled={busy || !confirmed || !review.note.trim() || (review.action === "create" && !review.name.trim()) || (review.action === "alias" && !review.entryId)} onPress={decide}>{t("decide")}</Button>
        <Button variant="outline" disabled={busy} onPress={() => { setReview(null); setConfirmed(false); }}>{t("cancel")}</Button>
      </>}
    </Sheet>
  </View>;
}
