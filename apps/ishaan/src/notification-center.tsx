import React, { useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, View } from "react-native";
import { Button, C, Icon, Sheet, Txt, ui } from "./ui";
import { displayText, formatNumber } from "./display.mjs";
import { relationshipLabel, tr } from "./i18n";

export function NotificationCenter({ lang, items = [], unreadCount = 0, onRead, onRefresh,
  onLoadMore, hasMore = false, onOpen, busy = false, error = false, compact = false }: any) {
  const [open, setOpen] = useState(false);
  const [actionError, setActionError] = useState(false);
  const hi = lang === "hi";
  const title = hi ? "सूचनाएँ" : "Notifications";
  const unknown = tr(lang, "unknown");
  async function view(item: any) {
    setActionError(false);
    try {
      if (!item.read) await onRead(item.id);
      setOpen(false);
      await onOpen?.(item);
    } catch { setActionError(true); }
  }
  return <>
    <Pressable accessibilityRole="button"
      accessibilityLabel={`${title}, ${formatNumber(unreadCount, lang)} ${hi ? "अपठित" : "unread"}`}
      onPress={() => { setOpen(true); setActionError(false); onRefresh?.(); }}
      style={[ui.row, { minHeight: 46, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.white }]}>
      <Icon name="bell" />
      {!compact && <Txt>{title}</Txt>}
      {unreadCount > 0 && <Txt style={{ backgroundColor: C.accent, color: C.white, borderRadius: 20,
        paddingHorizontal: 7, minWidth: 24, textAlign: "center", fontSize: 13 }}>
        {formatNumber(unreadCount > 99 ? 99 : unreadCount, lang)}{unreadCount > 99 ? "+" : ""}
      </Txt>}
    </Pressable>
    <Sheet visible={open} onClose={() => setOpen(false)} title={title} narrow>
      <Txt style={ui.small}>{hi
        ? "केवल आपके लिए उपलब्ध रुचि संदेश और उनके जवाब। ईमेल, SMS या फ़ोन की पुश सूचनाएँ नहीं भेजी जातीं।"
        : "Interest activity and replies available to you. No email, SMS or phone push notifications are sent."}</Txt>
      {(error || actionError) && <Txt accessibilityRole="alert" style={{ color: C.error }}>
        {hi ? "सूचनाएँ अपडेट नहीं हो सकीं। फिर कोशिश करें।" : "Notifications could not be updated. Please try again."}
      </Txt>}
      {!!onRefresh && <Button variant="outline" disabled={busy} onPress={onRefresh}>
        {hi ? "ताज़ा करें" : "Refresh"}
      </Button>}
      {!items.length && <Txt style={ui.body}>{busy
        ? (hi ? "सूचनाएँ लोड हो रही हैं…" : "Loading notifications…")
        : (hi ? "अभी कोई सूचना नहीं है।" : "No notifications yet.")}</Txt>}
      {items.map((item: any) => <View key={item.id} style={[ui.card, {
        gap: 8, padding: 16, backgroundColor: item.read ? C.white : C.accentLight,
      }]}>
        <Txt style={ui.h3}>{displayText(item.fromCandidateName, lang) || unknown} ↔ {displayText(item.toCandidateName, lang) || unknown}</Txt>
        <Txt style={ui.label}>{relationshipLabel(lang, item.actorName, item.actorRelation,
          item.actorCandidateName, item.actorRelationDetails)}</Txt>
        <Txt>{item.type === "message" ? (hi ? "नया लिखित संदेश" : "New text reply") : item.type === "response"
          ? `${hi ? "जवाब" : "Response"}: ${tr(lang, item.response)}`
          : (hi ? "नया रुचि संदेश" : "New interest activity")}</Txt>
        <Txt style={ui.small}>{item.read ? (hi ? "पढ़ी गई" : "Read") : (hi ? "अपठित" : "Unread")}</Txt>
        <Button variant="outline" disabled={busy} onPress={() => view(item)}>
          {item.type === "message" ? (hi ? "जवाब देखें" : "View replies") : (hi ? "रुचि संदेश देखें" : "View interests")}
        </Button>
        {!item.read && <Button variant="soft" disabled={busy} onPress={async () => {
          setActionError(false);
          try { await onRead(item.id); } catch { setActionError(true); }
        }}>{hi ? "पढ़ा हुआ चिह्नित करें" : "Mark as read"}</Button>}
      </View>)}
      {hasMore && onLoadMore && <Button variant="outline" disabled={busy} onPress={onLoadMore}>
        {hi ? "और सूचनाएँ" : "More notifications"}
      </Button>}
    </Sheet>
  </>;
}

/** Mount with the current account and authority scope as its React key. */
export function ConnectedNotifications({ session, lang, onOpen }: any) {
  const [data, setData] = useState<any>({ items: [], unreadCount: 0, total: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  async function load(append = false) {
    if (inFlight.current || !mounted.current) return;
    inFlight.current = true; setBusy(true);
    try {
      const result = await session.listNotifications({ limit: 20, offset: append ? dataRef.current.items.length : 0 });
      if (!mounted.current) return;
      if (!Array.isArray(result.items) || !Number.isInteger(result.unreadCount) || !Number.isInteger(result.total))
        throw new Error("invalid_response");
      setData((previous: any) => ({ ...result, items: append
        ? [...new Map([...previous.items, ...result.items].map((item: any) => [item.id, item])).values()]
        : result.items }));
      setError(false);
    } catch {
      if (mounted.current) setError(true);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    const foreground = () => AppState.currentState === "active" &&
      (Platform.OS !== "web" || typeof document === "undefined" || document.visibilityState !== "hidden");
    const refresh = () => { if (foreground()) void load(); };
    void load();
    const timer = setInterval(refresh, 30000);
    const subscription = AppState.addEventListener("change", refresh);
    if (Platform.OS === "web") document.addEventListener("visibilitychange", refresh);
    return () => {
      mounted.current = false; clearInterval(timer); subscription.remove();
      if (Platform.OS === "web") document.removeEventListener("visibilitychange", refresh);
    };
  }, [session]);
  async function read(id: string) {
    if (inFlight.current || !mounted.current) throw new Error("busy");
    inFlight.current = true; setBusy(true);
    try {
      await session.markNotificationRead(id);
      if (!mounted.current) throw new Error("authentication_superseded");
      setData((previous: any) => ({ ...previous,
        unreadCount: Math.max(0, previous.unreadCount - (previous.items.some((item: any) => item.id === id && !item.read) ? 1 : 0)),
        items: previous.items.map((item: any) => item.id === id ? { ...item, read: true } : item),
      }));
      setError(false);
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return <NotificationCenter lang={lang} {...data} busy={busy} error={error}
    onRead={read} onRefresh={() => load()} onLoadMore={() => load(true)}
    hasMore={data.items.length < data.total} onOpen={onOpen} />;
}
