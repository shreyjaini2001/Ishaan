import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Button, C, Check, Field, Pill, Select, Sheet, Txt, ui } from "./ui";
import { displayText, formatNumber } from "./display.mjs";
import { relationshipLabel } from "./i18n";
import { replyTr } from "./short-reply-i18n";

type ReplySide = { candidateId: string; candidateName: string; sender: { id: string; name: string; relation: string; relationDetails?: string; candidateName: string }; canSend: boolean; canClose: boolean; reason: string | null; remaining: number };
type ReplyContext = { pingId: string; mutual: boolean; closed: boolean; audience: { id: string; name: string }[]; sides: ReplySide[]; maxLength: number; dailyLimit: number };
type Message = { id: string; body: string; senderName: string; relation: string; relationDetails?: string; fromCandidateName: string; createdAt: string };
type Page = { items: Message[]; total: number; limit: number; offset: number; context: ReplyContext };
type Props = {
  lang: any; pingId: string; preferredCandidateId: string;
  candidates: { id: string; name: string }[];
  loadPage: (query: { limit: number; offset: number }) => Promise<Page>;
  sendReply: (input: { fromCandidateId: string; body: string }) => Promise<{ message: Message; context: ReplyContext }>;
  closeConversation: (candidateId: string) => Promise<{ context: ReplyContext }>;
  isCurrent?: () => boolean;
};
const pageSize = 20;

/** One immutable ping audience per mounted panel. Private history and drafts remain in memory. */
export function ShortReplyPanel({ lang, pingId, preferredCandidateId, candidates, loadPage, sendReply, closeConversation, isCurrent = () => true }: Props) {
  const t = (key: string) => replyTr(lang, key);
  const d = (value: any) => displayText(value, lang);
  const n = (value: any) => formatNumber(value, lang);
  const [page, setPage] = useState<Page | null>(null);
  const [selectedSide, setSelectedSide] = useState(preferredCandidateId);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ending, setEnding] = useState(false);
  const [endConfirmed, setEndConfirmed] = useState(false);
  const mounted = useRef(false);
  const operation = useRef<symbol | null>(null);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; operation.current = null; }; }, []);
  const current = () => mounted.current && isCurrent();
  const context = page?.context;
  const side = context?.sides.find((item) => item.candidateId === selectedSide);
  const otherSide = candidates.find((item) => item.id !== selectedSide);
  const length = Array.from(body.replace(/\r\n?/g, "\n").normalize("NFC").trim()).length;
  const maxLength = context?.maxLength ?? 300;
  const writeBlocked = ["reply_mutual_required", "reply_closed", "reply_unavailable", "reply_daily_limit"].includes(error);
  function errorKey(failure: any) {
    const code = failure?.code ?? failure?.message;
    if (["reply_mutual_required", "reply_closed", "reply_unavailable", "reply_daily_limit", "reply_invalid_body"].includes(code)) return code;
    if (["permission", "not_found", "unauthenticated", "authentication_superseded"].includes(code) || [401, 403, 404].includes(failure?.status)) return "unavailable";
    return "error";
  }
  async function run(action: (valid: () => boolean) => Promise<void>) {
    if (!current() || operation.current) return;
    const token = Symbol("reply-operation"); operation.current = token;
    const valid = () => current() && operation.current === token;
    setBusy(true); setError(""); setNotice("");
    try { await action(valid); }
    catch (failure) {
      if (valid()) {
        const key = errorKey(failure); setError(key);
        if (key === "unavailable") { setPage(null); setBody(""); setEnding(false); }
      }
    } finally { if (valid()) setBusy(false); if (operation.current === token) operation.current = null; }
  }
  async function read(valid: () => boolean, offset = 0, latest = false) {
    let result = await loadPage({ limit: pageSize, offset });
    if (!valid() || !result) return;
    if (latest && result.total > pageSize) {
      result = await loadPage({ limit: pageSize, offset: Math.floor((result.total - 1) / pageSize) * pageSize });
      if (!valid() || !result) return;
    }
    setPage(result);
  }
  useEffect(() => { void run(valid => read(valid)); }, []);
  async function send() {
    if (!side?.canSend || writeBlocked || length < 1 || length > maxLength || !current()) return;
    const input = { fromCandidateId: side.candidateId, body };
    await run(async valid => {
      const result = await sendReply(input);
      if (!valid() || !result) return;
      // A confirmed write clears the draft before a fallible history refresh.
      setBody(""); setNotice("sent");
      setPage(previous => previous ? { ...previous, context: result.context } : previous);
      try { await read(valid, 0, true); }
      catch (failure) {
        if (valid()) {
          if (errorKey(failure) === "unavailable") { setPage(null); setError("unavailable"); }
          else setError("history_refresh_failed");
        }
      }
    });
  }
  async function close() {
    if (!side?.canClose || !endConfirmed || !current()) return;
    await run(async valid => {
      const result = await closeConversation(side.candidateId);
      if (!valid() || !result) return;
      setEnding(false); setEndConfirmed(false); setBody(""); setNotice("ended");
      setPage(previous => previous ? { ...previous, context: result.context } : previous);
    });
  }
  return <View style={{ gap: 16 }}>
    {context && <>
      <Txt accessibilityRole="header" style={ui.h2}>
        {otherSide && side ? d(otherSide.name) : candidates.map(item => d(item.name)).join(" ↔ ")}
      </Txt>
      {!!side && <Txt style={ui.small}>{t("forCandidate")} {d(side.candidateName)} · {side.candidateId}</Txt>}
      <Txt style={ui.small}>{t("privacy")}</Txt>
      <View style={{ gap: 6, padding: 14, backgroundColor: C.soft, borderRadius: 10 }}>
        <Txt style={ui.label}>{t("audience")}</Txt>
        <Txt>{context.audience.map(person => d(person.name)).join(", ")}</Txt>
      </View>
      <View style={ui.wrap}><Pill active={context.mutual && !context.closed}>{t(context.closed ? "closed" : context.mutual ? "mutual" : "title")}</Pill></View>
    </>}
    {!!error && <Txt accessibilityRole="alert" style={{ color: C.error }}>{t(error)}</Txt>}
    {!!notice && <Txt accessibilityLiveRegion="polite" style={{ color: C.ink }}>{t(notice)}</Txt>}
    <Button variant="outline" disabled={busy} onPress={() => run(valid => read(valid, page?.offset ?? 0))}>{t("refresh")}</Button>
    {!page && !error && <Txt style={ui.body}>{t("loading")}</Txt>}
    {page && <>
      {!page.items.length && <Txt style={ui.body}>{t("empty")}</Txt>}
      {page.items.map(message => <View key={message.id} style={[ui.card, { padding: 16, gap: 9 }]}>
        <Txt style={ui.label}>{relationshipLabel(lang, message.senderName, message.relation, message.fromCandidateName, message.relationDetails)}</Txt>
        <Txt selectable>{message.body}</Txt>
        <Txt style={ui.small}>{new Date(message.createdAt).toLocaleString(lang === "hi" ? "hi-IN-u-nu-deva" : "en-IN")}</Txt>
      </View>)}
      {page.total > 0 && <Txt style={ui.small}>{t("page")}: {n(page.offset + 1)}–{n(Math.min(page.offset + page.items.length, page.total))} / {n(page.total)}</Txt>}
      <View style={ui.wrap}>
        {page.offset > 0 && <Button variant="outline" disabled={busy} onPress={() => run(valid => read(valid, Math.max(0, page.offset - pageSize)))}>{t("previous")}</Button>}
        {page.offset + page.items.length < page.total && <Button variant="outline" disabled={busy} onPress={() => run(valid => read(valid, page.offset + pageSize))}>{t("next")}</Button>}
      </View>
    </>}
    {context && <View style={{ gap: 12, borderTopWidth: 1, borderColor: C.line, paddingTop: 18 }}>
      <Select label={t("side")} value={selectedSide} placeholder={t("chooseSide")}
        options={context.sides.map(item => ({ value: item.candidateId, label: `${d(item.candidateName)} · ${item.candidateId}` }))}
        onChange={(value: string) => { if (!busy) { setSelectedSide(value); setBody(""); setEnding(false); setEndConfirmed(false); setNotice(""); } }} />
      {side ? <>
        <Txt style={ui.label}>{t("sender")}: {relationshipLabel(lang, side.sender.name, side.sender.relation, side.sender.candidateName, side.sender.relationDetails)}</Txt>
        <Txt style={ui.small}>{t("remaining")}: {n(side.remaining)} / {n(context.dailyLimit)}</Txt>
        <Txt style={ui.small}>{t("quota")}</Txt>
        {side.canSend && !writeBlocked ? <>
          <Field label={t("body")} value={body} multiline placeholder={t("placeholder")}
            onChangeText={(value: string) => { if (!busy) setBody(value); }} />
          <Txt style={[ui.small, length > maxLength ? { color: C.error } : {}]}>{n(length)} / {n(maxLength)}</Txt>
          <Button icon="message" disabled={busy || length < 1 || length > maxLength} onPress={send}>{t("send")}</Button>
        </> : <Txt style={ui.body}>{t(writeBlocked ? error : side.reason || (context.closed ? "reply_closed" : "reply_unavailable"))}</Txt>}
        {side.canClose && !ending && <Button variant="outline" disabled={busy} onPress={() => { setEnding(true); setEndConfirmed(false); }}>{t("end")}</Button>}
        {side.canClose && ending && <View style={{ gap: 12, backgroundColor: C.accentLight, padding: 16, borderRadius: 10 }}>
          <Txt style={ui.body}>{t("endHelp")}</Txt>
          <Check value={endConfirmed} onChange={() => { if (!busy) setEndConfirmed(!endConfirmed); }} label={t("endConfirm")} />
          <Button disabled={busy || !endConfirmed} onPress={close}>{t("endNow")}</Button>
          <Button variant="outline" disabled={busy} onPress={() => { setEnding(false); setEndConfirmed(false); }}>{t("cancel")}</Button>
        </View>}
      </> : <Txt style={ui.body}>{t("chooseSide")}</Txt>}
    </View>}
  </View>;
}

/** Parent must key by account, authority scope, selected candidate and ping ID. */
export function ConnectedShortReplySheet({ session, lang, ping, scope, accountId, candidateId, onClose }: any) {
  const pingId = ping.id;
  const current = () => {
    const live = session.getSnapshot();
    // Original participants retain their authorized history after a grant is revoked.
    // Context permissions, not membership, control the composer and closure action.
    return live.phase === "ready" && live.account?.id === accountId
      && live.mediaScope === scope && live.selectedCandidateId === candidateId;
  };
  return <Sheet visible title={replyTr(lang, "title")} onClose={onClose} narrow>
    <ShortReplyPanel lang={lang} pingId={pingId} preferredCandidateId={candidateId} isCurrent={current}
      candidates={[{ id: ping.fromCandidateId, name: ping.fromCandidateName }, { id: ping.toCandidateId, name: ping.toCandidateName }]}
      loadPage={query => session.listShortReplies(pingId, query)}
      sendReply={input => session.sendShortReply(pingId, input)}
      closeConversation={id => session.closeReplyConversation(pingId, id)} />
  </Sheet>;
}
