import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Button, C, Check, Field, Pill, Select, Sheet, Txt, ui } from "./ui";
import { createRequestId } from "./api-client.mjs";
import { formatNumber } from "./display.mjs";
import { staffTr } from "./staff-i18n";

type Person = { id: string; name: string };
type HelpRequest = {
  id: string; requester: Person; matchmaker: Person; topic: string; body: string;
  status: "open" | "resolved"; resolution: string; createdAt: number; resolvedAt: number | null;
};
type Page = { items: HelpRequest[]; total: number; offset: number; limit: number };
type ScopeProps = { session: any; lang: string; accountId: string; scope: number; roles: string[] };
type Intent = { fingerprint: string; key: string };
const topics = ["introduction", "profile", "catalogue", "other"];
const pageSize = 20;
const limit = 500;
const normalizeText = (value: string) => value.replace(/\r\n?/g, "\n").normalize("NFC").trim();
const roleKey = (roles: string[] = []) => [...roles].sort().join("|");

export function AdminWorkspace({ session, lang, accountId, scope, roles, onCatalogue }: ScopeProps & { onCatalogue: () => void }) {
  const t = (key: string) => staffTr(lang, key);
  const enabled = roles.filter(role => ["catalogue_reviewer", "matchmaker"].includes(role));
  if (!enabled.length) return null;
  return <View style={{ gap: 20 }}>
    <Txt accessibilityRole="header" style={ui.title}>{t("admin")}</Txt>
    <Txt style={ui.body}>{t("adminHelp")}</Txt>
    <View style={{ gap: 8 }}>
      <Txt style={ui.label}>{t("roles")}</Txt>
      <View style={ui.wrap}>{enabled.map(role => <Pill key={role} active>{t(role)}</Pill>)}</View>
    </View>
    {enabled.includes("catalogue_reviewer") && <View style={[ui.card, { gap: 14 }]}>
      <Txt accessibilityRole="header" style={ui.h2}>{t("catalogue_reviewer")}</Txt>
      <Txt style={ui.body}>{t("catalogueHelp")}</Txt>
      <Button variant="outline" onPress={onCatalogue} style={{ flexDirection: "column", alignItems: "stretch" }}>{t("openCatalogue")}</Button>
    </View>}
    {enabled.includes("matchmaker") && <SupportRequestsPanel key={`${accountId}:${scope}:${roleKey(roles)}:assigned`} session={session} lang={lang} accountId={accountId} scope={scope} roles={roles} assigned />}
  </View>;
}

export function SupportWorkspace(props: ScopeProps) {
  const t = (key: string) => staffTr(props.lang, key);
  return <View style={{ gap: 20 }}>
    <Txt accessibilityRole="header" style={ui.title}>{t("help")}</Txt>
    <Txt style={ui.body}>{t("helpIntro")}</Txt>
    <SupportRequestsPanel key={`${props.accountId}:${props.scope}:${roleKey(props.roles)}:own`} {...props} assigned={false} />
  </View>;
}

function SupportRequestsPanel({ session, lang, accountId, scope, roles, assigned }: ScopeProps & { assigned: boolean }) {
  const t = (key: string) => staffTr(lang, key);
  const n = (value: number) => formatNumber(value, lang);
  const [page, setPage] = useState<Page | null>(null);
  const [matchmakers, setMatchmakers] = useState<Person[]>([]);
  const [matchmakersLoaded, setMatchmakersLoaded] = useState(false);
  const [matchmakerId, setMatchmakerId] = useState("");
  const [topic, setTopic] = useState("introduction");
  const [body, setBody] = useState("");
  const [sendConfirmed, setSendConfirmed] = useState(false);
  const [resolving, setResolving] = useState<HelpRequest | null>(null);
  const [resolution, setResolution] = useState("");
  const [resolutionConfirmed, setResolutionConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const mounted = useRef(false);
  const operation = useRef<symbol | null>(null);
  const submitIntent = useRef<Intent | null>(null);
  const resolveIntent = useRef<Intent | null>(null);
  const expectedRoles = roleKey(roles);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current = null; submitIntent.current = null; resolveIntent.current = null; };
  }, []);
  const current = () => {
    const live = session.getSnapshot();
    return mounted.current && live.phase === "ready" && live.account?.id === accountId
      && live.mediaScope === scope && roleKey(live.staffRoles) === expectedRoles
      && (!assigned || live.staffRoles?.includes("matchmaker"));
  };
  function clearPrivate() {
    setPage(null); setMatchmakers([]); setMatchmakersLoaded(false); setMatchmakerId(""); setBody(""); setSendConfirmed(false);
    setResolving(null); setResolution(""); setResolutionConfirmed(false); submitIntent.current = null; resolveIntent.current = null;
  }
  function errorKey(error: any) {
    if (error?.code === "matchmaker_unavailable") return "matchmakerUnavailable";
    if (error?.code === "support_pending_limit") return "pendingLimit";
    if (error?.code === "support_already_resolved") return "alreadyResolved";
    if (error?.code === "rate_limited") return "rateLimited";
    if (["permission", "not_found", "unauthenticated", "authentication_required", "authentication_superseded"].includes(error?.code) || [401, 403, 404].includes(error?.status)) return "unavailable";
    if (error?.status === 409) return "conflict";
    if ([400, 422].includes(error?.status)) return "invalid";
    return "error";
  }
  async function run(action: (valid: () => boolean) => Promise<void>) {
    if (!current() || operation.current) return;
    const token = Symbol("support-operation"); operation.current = token;
    const valid = () => current() && operation.current === token;
    setBusy(true); setFailure(""); setNotice("");
    try { await action(valid); }
    catch (error) {
      if (valid()) {
        const key = errorKey(error); setFailure(key);
        if (key === "unavailable") clearPrivate();
        if (key === "alreadyResolved") { setPage(null); setResolving(null); setResolution(""); setResolutionConfirmed(false); resolveIntent.current = null; }
        if (key === "matchmakerUnavailable") setSendConfirmed(false);
      }
    } finally { if (valid()) setBusy(false); if (operation.current === token) operation.current = null; }
  }
  async function readPage(valid: () => boolean, offset = 0) {
    const read = (value: number) => assigned
      ? session.listStaffRequests({ limit: pageSize, offset: value })
      : session.listSupportRequests({ limit: pageSize, offset: value });
    let result: Page = await read(offset);
    if (!valid() || !result) return;
    if (offset > 0 && !result.items.length) {
      result = await read(Math.max(0, Math.floor((result.total - 1) / pageSize) * pageSize));
      if (!valid() || !result) return;
    }
    setPage(result);
  }
  async function readMatchmakers(valid: () => boolean) {
    const result = await session.listMatchmakers();
    if (!valid() || !result) return;
    setMatchmakers(result.items); setMatchmakersLoaded(true);
    if (!result.items.some((person: Person) => person.id === matchmakerId)) setSendConfirmed(false);
  }
  async function refresh(valid: () => boolean) {
    if (!assigned) await readMatchmakers(valid);
    if (valid()) await readPage(valid, page?.offset ?? 0);
  }
  useEffect(() => { void run(valid => refresh(valid)); }, []);
  const selectedMatchmaker = matchmakers.find(person => person.id === matchmakerId);
  const bodyLength = Array.from(normalizeText(body)).length;
  const resolutionLength = Array.from(normalizeText(resolution)).length;
  function keyFor(ref: React.MutableRefObject<Intent | null>, fingerprint: string) {
    if (ref.current?.fingerprint !== fingerprint) ref.current = { fingerprint, key: createRequestId() };
    return ref.current.key;
  }
  async function submit() {
    if (!sendConfirmed || !selectedMatchmaker || bodyLength < 1 || bodyLength > limit) return;
    const input = { matchmakerId, topic, body: normalizeText(body) };
    await run(async valid => {
      let result;
      try { result = await session.createSupportRequest(input, keyFor(submitIntent, JSON.stringify(input))); }
      catch (error: any) {
        if (valid() && error?.status >= 400 && error?.status < 500 && error?.status !== 408) submitIntent.current = null;
        throw error;
      }
      if (!valid() || !result) return;
      // A confirmed write clears its draft before a fallible history refresh.
      submitIntent.current = null; setBody(""); setSendConfirmed(false); setNotice("sent"); setPage(null);
      try { await readPage(valid); }
      catch (error) { if (valid()) { if (errorKey(error) === "unavailable") clearPrivate(); setFailure(errorKey(error) === "unavailable" ? "unavailable" : "refreshFailed"); } }
    });
  }
  function beginResolution(request: HelpRequest) {
    if (busy || !current() || !assigned || request.status !== "open") return;
    setResolving(request); setResolution(""); setResolutionConfirmed(false); setFailure(""); setNotice("");
  }
  async function resolve() {
    if (!resolving || !resolutionConfirmed || resolutionLength < 1 || resolutionLength > limit || !assigned) return;
    const id = resolving.id;
    const input = { note: normalizeText(resolution) };
    await run(async valid => {
      let result;
      try { result = await session.resolveSupportRequest(id, input, keyFor(resolveIntent, JSON.stringify([id, input]))); }
      catch (error: any) {
        if (valid() && error?.status >= 400 && error?.status < 500 && error?.status !== 408) resolveIntent.current = null;
        throw error;
      }
      if (!valid() || !result) return;
      resolveIntent.current = null; setResolving(null); setResolution(""); setResolutionConfirmed(false); setNotice("resolutionSaved"); setPage(null);
      try { await readPage(valid, page?.offset ?? 0); }
      catch (error) { if (valid()) { if (errorKey(error) === "unavailable") clearPrivate(); setFailure(errorKey(error) === "unavailable" ? "unavailable" : "refreshFailed"); } }
    });
  }
  function Feedback() {
    return <>{!!failure && <Txt accessibilityRole="alert" style={{ color: C.error }}>{t(failure)}</Txt>}
      {!!notice && <Txt accessibilityLiveRegion="polite">{t(notice)}</Txt>}
      {busy && <Txt accessibilityLiveRegion="polite" style={ui.small}>{t("working")}</Txt>}</>;
  }
  function RequestDetails({ request }: { request: HelpRequest }) {
    return <View style={{ gap: 10 }}>
      <Txt accessibilityRole="header" style={ui.h3}>{t(request.topic)}</Txt>
      <View style={ui.wrap}><Pill active={request.status === "open"}>{t(request.status)}</Pill></View>
      <Txt style={ui.label}>{t(assigned ? "requestedBy" : "sentTo")}: {assigned ? request.requester.name : request.matchmaker.name}</Txt>
      <Txt style={ui.small}>{t(assigned ? "audienceRequester" : "audience")}: {assigned ? request.requester.name : request.matchmaker.name}</Txt>
      <Txt selectable>{request.body}</Txt>
      <Txt style={ui.small}>{t("submitted")}: {new Date(request.createdAt).toLocaleString(lang === "hi" ? "hi-IN-u-nu-deva" : "en-IN")}</Txt>
      {request.status === "resolved" && <View style={{ padding: 14, gap: 8, borderRadius: 10, backgroundColor: C.soft }}>
        <Txt style={ui.label}>{t("resolution")}</Txt><Txt selectable>{request.resolution}</Txt>
        {request.resolvedAt !== null && <Txt style={ui.small}>{t("resolvedAt")}: {new Date(request.resolvedAt).toLocaleString(lang === "hi" ? "hi-IN-u-nu-deva" : "en-IN")}</Txt>}
      </View>}
    </View>;
  }
  return <View style={{ width: "100%", maxWidth: 1120, gap: 20 }}>
    <Feedback />
    {!assigned && <View style={[ui.card, { gap: 15 }]}>
      <Txt accessibilityRole="header" style={ui.h2}>{t("newRequest")}</Txt>
      <Select label={t("chooseMatchmaker")} value={selectedMatchmaker?.id ?? ""}
        options={[{ value: "", label: t("chooseMatchmaker") }, ...matchmakers.map(person => ({ value: person.id, label: person.name }))]}
        onChange={(value: string) => { if (!busy) { setMatchmakerId(value); setSendConfirmed(false); } }} />
      {matchmakersLoaded && !matchmakers.length && <Txt style={ui.body}>{t("noMatchmakers")}</Txt>}
      <Select label={t("topic")} value={topic} options={topics.map(value => ({ value, label: t(value) }))}
        onChange={(value: string) => { if (!busy) { setTopic(value); setSendConfirmed(false); } }} />
      <Field label={t("body")} value={body} multiline onChangeText={(value: string) => { if (!busy) { setBody(value); setSendConfirmed(false); } }} />
      <Txt style={ui.small}>{t("bodyHelp")}</Txt>
      <Txt style={[ui.small, bodyLength > limit ? { color: C.error } : {}]}>{n(bodyLength)} / {n(limit)}</Txt>
      {selectedMatchmaker && <View style={{ padding: 14, backgroundColor: C.soft, borderRadius: 10 }}><Txt>{t("audience")}: {selectedMatchmaker.name}</Txt></View>}
      <Check value={sendConfirmed} onChange={() => { if (!busy && selectedMatchmaker) setSendConfirmed(!sendConfirmed); }} label={t("confirmSend")} />
      <Button disabled={busy || !selectedMatchmaker || !sendConfirmed || bodyLength < 1 || bodyLength > limit} onPress={submit} style={{ flexDirection: "column", alignItems: "stretch" }}>{t("send")}</Button>
    </View>}
    <Txt accessibilityRole="header" style={ui.h2}>{t(assigned ? "assigned" : "history")}</Txt>
    {assigned && <Txt style={ui.body}>{t("assignedHelp")}</Txt>}
    <View style={ui.wrap}><Button variant="outline" disabled={busy} onPress={() => run(valid => refresh(valid))}>{t("refresh")}</Button></View>
    {!page && !failure && <Txt style={ui.body}>{t("loading")}</Txt>}
    {page && <>
      {!page.items.length && <Txt style={ui.body}>{t(assigned ? "emptyAssigned" : "emptyOwn")}</Txt>}
      {page.items.map(request => <View key={request.id} style={[ui.card, { gap: 15 }]}>
        <RequestDetails request={request} />
        {assigned && request.status === "open" && <Button variant="outline" disabled={busy} onPress={() => beginResolution(request)}>{t("resolve")}</Button>}
      </View>)}
      {page.total > 0 && <Txt style={ui.small}>{t("page")}: {n(page.offset + 1)}–{n(Math.min(page.offset + page.items.length, page.total))} / {n(page.total)}</Txt>}
      <View style={ui.wrap}>
        {page.offset > 0 && <Button variant="outline" disabled={busy} onPress={() => run(valid => readPage(valid, Math.max(0, page.offset - pageSize)))}>{t("previous")}</Button>}
        {page.offset + page.items.length < page.total && <Button variant="outline" disabled={busy} onPress={() => run(valid => readPage(valid, page.offset + pageSize))}>{t("next")}</Button>}
      </View>
    </>}
    <Sheet visible={!!resolving && assigned} title={t("resolve")} onClose={() => { if (!busy) { setResolving(null); setResolution(""); setResolutionConfirmed(false); } }}>
      {resolving && assigned && <>
        <Feedback /><RequestDetails request={resolving} />
        <Txt style={ui.body}>{t("resolveHelp")}</Txt>
        <Field label={t("resolution")} value={resolution} multiline onChangeText={(value: string) => { if (!busy) { setResolution(value); setResolutionConfirmed(false); } }} />
        <Txt style={[ui.small, resolutionLength > limit ? { color: C.error } : {}]}>{n(resolutionLength)} / {n(limit)}</Txt>
        <Check value={resolutionConfirmed} onChange={() => { if (!busy) setResolutionConfirmed(!resolutionConfirmed); }} label={t("confirmResolve")} />
        <Button disabled={busy || !resolutionConfirmed || resolutionLength < 1 || resolutionLength > limit} onPress={resolve} style={{ flexDirection: "column", alignItems: "stretch" }}>{t("saveResolution")}</Button>
        <Button variant="outline" disabled={busy} onPress={() => { setResolving(null); setResolution(""); setResolutionConfirmed(false); }}>{t("cancel")}</Button>
      </>}
    </Sheet>
  </View>;
}
