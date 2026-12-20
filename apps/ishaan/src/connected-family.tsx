import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import type { Language } from "./i18n";
import { familyDirection, familyTr } from "./family-i18n";
import { Button, C, Check, Field, Pill, Select, Sheet, Txt, ui } from "./ui";
import { displayText, formatNumber } from "./display.mjs";

type Person = {
  id: string; candidateId: string | null; originCandidateId: string;
  name: string; city: string; lifeStatus: string; canEdit: boolean; canWithdraw: boolean;
  context?: { personId: string; name: string; relation: string; direction: string; status: string }[];
};
type Relationship = {
  id: string; from: Person; to: Person; relation: string; parentKind: string; detail: string;
  status: string; contributor: { name: string }; confirmations: string[];
  permissions: { confirm: boolean; dispute: boolean; withdraw: boolean };
};
type PersonPage = { person: Person; relationships: Relationship[]; total: number; offset: number; limit: number };
type PeoplePage = { items: Person[]; total: number; offset: number; limit: number };
type PathResult = {
  status: "found" | "not_found" | "limit"; people: Person[];
  steps: { relationshipId: string; from: string; to: string; relation: string; direction: string;
    parentKind: string; detail: string; status: string; kind: string }[];
};
type PersonDraft = { id?: string; originCandidateId?: string; name: string; city: string; lifeStatus: string; consent: boolean };
type Decision = { action: "confirm" | "dispute" | "withdraw"; relationship: Relationship } | { action: "withdrawPerson"; person: Person };
const relations = ["mother", "father", "parent", "sibling", "spouse", "friend", "extended"];
const parentRelations = ["mother", "father", "parent"];
const pageSize = 12;

export function ConnectedFamily({ session, scope, accountId, workspace, initialCandidateId, lang }: {
  session: any; scope: number; accountId: string; workspace: any; initialCandidateId?: string; lang: Language;
}) {
  const t = (key: string) => familyTr(lang, key);
  const d = (value: any) => displayText(value, lang);
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const candidateId = workspace?.profile.id ?? "";
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState<{ q?: string; candidateId?: string }>({ candidateId });
  const [people, setPeople] = useState<PeoplePage | null>(null);
  const [focus, setFocus] = useState<PersonPage | null>(null);
  const [target, setTarget] = useState<Person | null>(null);
  const [draft, setDraft] = useState<PersonDraft | null>(null);
  const [relation, setRelation] = useState("mother");
  const [parentKind, setParentKind] = useState("unknown");
  const [detail, setDetail] = useState("");
  const [reportConsent, setReportConsent] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [includeReported, setIncludeReported] = useState(false);
  const [includeSocial, setIncludeSocial] = useState(false);
  const [path, setPath] = useState<PathResult | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [decisionConsent, setDecisionConsent] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const pending = useRef<symbol | null>(null);
  const pathRevision = useRef(0);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; pending.current = null; }; }, []);
  const current = () => {
    const live = session.getSnapshot();
    return mounted.current && live.phase === "ready" && live.membership === "member"
      && live.mediaScope === scope && live.account?.id === accountId && live.selectedCandidateId === candidateId;
  };
  const canWrite = (origin = candidateId) => current() && !!session.getSnapshot().represented.find((entry: any) =>
    entry.profile.id === origin && entry.permissions.edit);
  const writable = !!workspace?.permissions.edit;
  const options = (keys: string[]) => keys.map(value => ({ value, label: t(value) }));
  const describe = (r: Relationship) => familyDirection(lang, r.from.name, r.to.name, r.relation, r.detail);
  function errorKey(error: any) {
    if (["family_relationship_exists", "family_cycle", "same_person", "family_workspace_limit", "family_graph_limit", "rate_limited", "relationship_terminal", "candidate_endpoints_required"].includes(error?.code)) return error.code;
    if (error?.code === "family_workspace_endpoint_required") return "workspaceHelp";
    if (["permission", "not_found", "candidate_profile_required", "candidate_or_approved_link_required", "unauthenticated"].includes(error?.code)) return "unavailable";
    if ([401, 403, 404].includes(error?.status)) return "unavailable";
    if ([400, 409, 422].includes(error?.status)) return "invalid";
    return "error";
  }
  async function run(action: (valid: () => boolean) => Promise<void>) {
    if (!current() || pending.current) return;
    const id = Symbol("family-operation");
    pending.current = id;
    const valid = () => current() && pending.current === id;
    setBusy(true); setFailure(""); setNotice("");
    try { await action(valid); }
    catch (error) { if (valid()) setFailure(errorKey(error)); }
    finally { if (valid()) setBusy(false); if (pending.current === id) pending.current = null; }
  }
  async function readPeople(valid: () => boolean, filters = searchQuery, offset = 0) {
    const result = await session.listFamilyPeople({ ...filters, offset, limit: pageSize });
    if (valid() && result) { setPeople(result); setSearchQuery(filters); }
  }
  function clearPath() { pathRevision.current++; setPath(null); }
  async function readFocus(valid: () => boolean, id: string, offset = 0) {
    const result = await session.getFamilyPerson(id, { offset, limit: pageSize });
    if (valid() && result) { setFocus(result); setPath(null); }
  }
  useEffect(() => {
    void run(async valid => {
      await readPeople(valid, { candidateId });
      if (!valid()) return;
      const preferred = initialCandidateId || candidateId;
      if (!preferred) return;
      const result = await session.listFamilyPeople({ q: preferred, limit: 30 });
      if (!valid()) return;
      const person = result?.items.find((item: Person) => item.candidateId === preferred);
      if (person) await readFocus(valid, person.id);
    });
    // The parent keys this component by account, authority scope, selected candidate and navigation target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function chooseFocus(person: Person) {
    if (busy) return;
    setTarget(null); setPath(null); setReportOpen(false); setReportConsent(false);
    void run(valid => readFocus(valid, person.id));
  }
  function chooseTarget(person: Person) {
    if (busy || !current() || person.id === focus?.person.id) return;
    setTarget(person); setPath(null); setReportOpen(false); setReportConsent(false);
  }
  async function savePerson() {
    if (!draft || !draft.consent || !draft.name.trim() || !canWrite(draft.originCandidateId)) return;
    const input = { name: draft.name.trim(), city: draft.city.trim(), lifeStatus: draft.lifeStatus };
    const editing = !!draft.id;
    const personId = draft.id;
    await run(async valid => {
      const result = personId
        ? await session.updateFamilyPerson(personId, input)
        : await session.createFamilyPerson({ originCandidateId: candidateId, ...input });
      if (!valid() || !result) return;
      // Close a successful write before any fallible refresh, so retry cannot create a duplicate.
      setDraft(null); setTarget(null); setPath(null); setNotice(editing ? "updated" : "saved");
      setFocus({ person: result.person, relationships: [], total: 0, offset: 0, limit: pageSize });
      await readPeople(valid);
      if (valid()) await readFocus(valid, result.person.id);
    });
  }
  const canReport = writable && !!focus && !!target && focus.person.id !== target.id
    && [focus.person.originCandidateId, target.originCandidateId].includes(candidateId);
  async function saveRelationship() {
    if (!focus || !target || !canReport || !canWrite() || !reportConsent || (relation === "extended" && !detail.trim())) return;
    const sourceId = focus.person.id;
    const input = { originCandidateId: candidateId, fromPersonId: sourceId, toPersonId: target.id,
      relation, ...(parentRelations.includes(relation) ? { parentKind } : {}),
      ...(relation === "extended" ? { detail: detail.trim() } : {}) };
    await run(async valid => {
      const result = await session.createFamilyRelationship(input);
      if (!valid() || !result) return;
      setReportOpen(false); setReportConsent(false); setDetail(""); setNotice("reportSaved"); setPath(null);
      await readFocus(valid, sourceId);
    });
  }
  function askDecision(value: Decision) { setDecision(value); setDecisionConsent(false); setFailure(""); }
  async function saveDecision() {
    if (!decision || !decisionConsent || !current()) return;
    const chosen = decision;
    await run(async valid => {
      const result = chosen.action === "withdrawPerson"
        ? await session.updateFamilyPerson(chosen.person.id, { action: "withdraw" })
        : await session.decideFamilyRelationship(chosen.relationship.id, chosen.action);
      if (!valid() || !result) return;
      setDecision(null); setDecisionConsent(false); setPath(null); setNotice("decisionSaved");
      if (chosen.action === "withdrawPerson") {
        if (focus?.person.id === chosen.person.id) setFocus(null);
        if (target?.id === chosen.person.id) setTarget(null);
        await readPeople(valid);
      } else if (focus) await readFocus(valid, focus.person.id);
    });
  }

  function PersonInfo({ person, compact = false }: { person: Person; compact?: boolean }) {
    return <View style={{ gap: 5 }}>
      <Txt style={compact ? ui.h3 : ui.h2}>{d(person.name)}</Txt>
      <Txt style={ui.small}>{d(person.city) || t("cityUnknown")} · {t(person.lifeStatus)}</Txt>
      <Txt style={ui.small}>{person.candidateId || t("unregistered")}</Txt>
      {!person.candidateId && <Txt style={ui.small}>{t("recordedFor")} · {person.originCandidateId}</Txt>}
    </View>;
  }
  function Status({ status }: { status: string }) {
    return <Pill active={status === "confirmed"}>{t(status)}</Pill>;
  }
  function Feedback() {
    return <>{failure && <Txt accessibilityRole="alert" style={{ color: C.error }}>{t(failure)}</Txt>}
      {notice && <Txt accessibilityLiveRegion="polite" style={{ color: C.ink }}>{t(notice)}</Txt>}
      {busy && <Txt accessibilityLiveRegion="polite" style={ui.small}>{t("working")}</Txt>}</>;
  }
  function pathSentence(step: PathResult["steps"][number], peopleById: Map<string, Person>) {
    const first = peopleById.get(step.from)?.name ?? "";
    const second = peopleById.get(step.to)?.name ?? "";
    return step.direction === "reverse"
      ? familyDirection(lang, second, first, step.relation, step.detail)
      : familyDirection(lang, first, second, step.relation, step.detail);
  }

  return <View style={{ gap: 20 }}>
    <View style={{ gap: 8 }}>
      <Txt accessibilityRole="header" style={ui.title}>{t("title")}</Txt>
      <Txt style={ui.body}>{t("intro")}</Txt>
      <Txt style={ui.small}>{t("visibility")}</Txt>
      {!writable && <Txt style={ui.small}>{t("readOnly")}</Txt>}
    </View>
    <Feedback />
    <View style={{ flexDirection: wide ? "row" : "column", gap: 20, alignItems: "flex-start" }}>
      <View style={[ui.card, { width: wide ? 340 : "100%", padding: 18, gap: 16 }]}>
        <Txt accessibilityRole="header" style={ui.h3}>{t("workspace")}</Txt>
        <Txt style={ui.label}>{d(workspace?.profile.name)} · {candidateId}</Txt>
        <Field label={t("search")} value={query} maxLength={100} onChangeText={(value: string) => { setQuery(value); clearPath(); }} />
        <View style={ui.wrap}>
          <Button disabled={busy || !query.trim()} onPress={() => run(valid => readPeople(valid, { q: query.trim() }))}>{t("searchButton")}</Button>
          <Button disabled={busy} variant="outline" onPress={() => { setQuery(""); void run(valid => readPeople(valid, { candidateId })); }}>{t("ownPeople")}</Button>
          {writable && <Button disabled={busy} variant="soft" icon="plus" onPress={() => {
            setFailure(""); setDraft({ name: query.trim(), city: "", lifeStatus: "unknown", consent: false });
          }}>{t("add")}</Button>}
        </View>
        <Txt style={ui.small}>{t("addHelp")}</Txt>
        {people?.items.length === 0 && <Txt style={ui.body}>{t("none")}</Txt>}
        {people?.items.map(person => <View key={person.id} style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 16, gap: 10 }}>
          <PersonInfo person={person} compact />
          {person.context?.map((context, index) => <Txt key={`${context.personId}:${index}`} style={ui.small}>
            {context.direction === "reverse"
              ? familyDirection(lang, context.name, person.name, context.relation)
              : familyDirection(lang, person.name, context.name, context.relation)} · {t(context.status)}
          </Txt>)}
          <Button disabled={busy} variant={focus?.person.id === person.id ? "soft" : "outline"} onPress={() => chooseFocus(person)}>{t("view")}</Button>
          {focus && person.id !== focus.person.id && <Button disabled={busy} variant={target?.id === person.id ? "soft" : "outline"} onPress={() => chooseTarget(person)}>
            {t(target?.id === person.id ? "chosen" : "choose")}
          </Button>}
        </View>)}
        {people && <View style={ui.wrap}>
          {people.offset > 0 && <Button variant="outline" disabled={busy} onPress={() => run(valid => readPeople(valid, searchQuery, Math.max(0, people.offset - pageSize)))}>{t("previous")}</Button>}
          {people.offset + people.items.length < people.total && <Button variant="outline" disabled={busy} onPress={() => run(valid => readPeople(valid, searchQuery, people.offset + pageSize))}>{t("next")}</Button>}
        </View>}
      </View>
      <View style={{ flex: wide ? 1 : undefined, width: wide ? undefined : "100%", minWidth: 0, gap: 18 }}>
        {focus && <>
          <View style={[ui.card, { gap: 14, padding: 20 }]}>
            <Txt style={ui.label}>{t("selected")}</Txt>
            <PersonInfo person={focus.person} />
            {focus.person.candidateId && <Txt style={ui.small}>{t("editProfile")}</Txt>}
            <View style={ui.wrap}>
              <Button variant="outline" disabled={busy} onPress={() => run(valid => readFocus(valid, focus.person.id))}>{t("refresh")}</Button>
              {focus.person.canEdit && <Button variant="outline" disabled={busy} onPress={() => {
                setFailure(""); setDraft({ id: focus.person.id, originCandidateId: focus.person.originCandidateId, name: focus.person.name, city: focus.person.city, lifeStatus: focus.person.lifeStatus, consent: false });
              }}>{t("edit")}</Button>}
              {focus.person.canWithdraw && <Button variant="outline" disabled={busy} onPress={() => askDecision({ action: "withdrawPerson", person: focus.person })}>{t("withdrawPerson")}</Button>}
            </View>
          </View>
          <View style={[ui.card, { gap: 14, padding: 20 }]}>
            <Txt accessibilityRole="header" style={ui.h3}>{t("other")}</Txt>
            {target ? <>
              <PersonInfo person={target} compact />
              <View style={ui.wrap}>
                <Button variant="outline" disabled={busy} onPress={() => { setTarget(null); setPath(null); setReportOpen(false); setReportConsent(false); }}>{t("clear")}</Button>
                {canReport && <Button disabled={busy} variant="soft" onPress={() => { setReportOpen(!reportOpen); setReportConsent(false); }}>{t("report")}</Button>}
              </View>
              {writable && !canReport && <Txt style={ui.small}>{t("workspaceHelp")}</Txt>}
              {reportOpen && canReport && <View style={{ gap: 14, borderTopWidth: 1, borderColor: C.line, paddingTop: 16 }}>
                <Select label={t("relation")} value={relation} options={options(relations)} onChange={(value: string) => { setRelation(value); setReportConsent(false); }} />
                {parentRelations.includes(relation) && <Select label={t("parentKind")} value={parentKind} options={options(["unknown", "biological", "adoptive", "step"])} onChange={(value: string) => { setParentKind(value); setReportConsent(false); }} />}
                {relation === "extended" && <Field label={t("detail")} hint={t("detailHint")} value={detail} maxLength={200} onChangeText={(value: string) => { setDetail(value); setReportConsent(false); }} />}
                <Txt style={ui.label}>{t("direction")}</Txt>
                <Txt style={ui.h3}>{familyDirection(lang, focus.person.name, target.name, relation, detail || t("extended"))}</Txt>
                <Txt style={ui.small}>{t("reportHelp")}</Txt>
                <Check label={t("reportConsent")} value={reportConsent} onChange={setReportConsent} />
                <Button disabled={busy || !reportConsent || (relation === "extended" && !detail.trim())} onPress={saveRelationship}>{t("report")}</Button>
              </View>}
              <View style={{ gap: 10, borderTopWidth: 1, borderColor: C.line, paddingTop: 16 }}>
                <Txt accessibilityRole="header" style={ui.h3}>{t("findPath")}</Txt>
                <Txt style={ui.small}>{t("pathHelp")}</Txt>
                <Check label={t("includeReported")} value={includeReported} onChange={(value: boolean) => { setIncludeReported(value); clearPath(); }} />
                <Check label={t("includeSocial")} value={includeSocial} onChange={(value: boolean) => { setIncludeSocial(value); clearPath(); }} />
                <Button disabled={busy} icon="family" onPress={() => run(async valid => {
                  setPath(null);
                  const revision = ++pathRevision.current;
                  const result = await session.findFamilyPath({ from: focus.person.id, to: target.id, includeReported, includeSocial });
                  if (valid() && revision === pathRevision.current && result) setPath(result);
                })}>{t("findPath")}</Button>
                <Txt style={ui.small}>{t("pathBounds")}</Txt>
              </View>
            </> : <Txt style={ui.body}>{t("chooseHelp")}</Txt>}
          </View>
          {path && <View style={[ui.card, { padding: 20, gap: 12 }]}>
            <Txt accessibilityRole="header" style={ui.h3}>{t("pathFound")}</Txt>
            {path.status !== "found" ? <Txt style={ui.body}>{t(path.status === "limit" ? "pathLimit" : "noPath")}</Txt> : <>
              {path.people.map((person, index) => <View key={person.id} style={{ gap: 12 }}>
                <View style={[ui.row, { padding: 14, backgroundColor: C.soft, borderRadius: 12, alignItems: "flex-start" }]}>
                  <Txt style={{ color: C.accent, fontWeight: "700" }}>{formatNumber(index + 1, lang)}</Txt>
                  <View style={{ flex: 1 }}><PersonInfo person={person} compact /></View>
                </View>
                {path.steps[index] && <View style={{ borderLeftWidth: 3, borderColor: C.accent, marginLeft: 20, paddingLeft: 18, paddingVertical: 10, gap: 8 }}>
                  <Txt>{pathSentence(path.steps[index], new Map(path.people.map(p => [p.id, p])))}</Txt>
                  <View style={ui.wrap}><Status status={path.steps[index].status} /><Pill>{t(path.steps[index].kind)}</Pill></View>
                  {parentRelations.includes(path.steps[index].relation) && <Txt style={ui.small}>{t("parentKind")}: {t(path.steps[index].parentKind || "unknown")}</Txt>}
                </View>}
              </View>)}
              <Txt style={ui.small}>{t("confirmationHelp")}</Txt>
            </>}
          </View>}
          <View style={{ gap: 12 }}>
            <Txt accessibilityRole="header" style={ui.h2}>{t("relations")}</Txt>
            {!focus.relationships.length && <Txt style={ui.body}>{t("noRelations")}</Txt>}
            {focus.relationships.map(r => <View key={r.id} style={[ui.card, { padding: 20, gap: 12 }]}>
              <Txt style={ui.h3}>{describe(r)}</Txt>
              <View style={ui.wrap}><Status status={r.status} />{r.relation === "friend" && <Pill>{t("social")}</Pill>}</View>
              {parentRelations.includes(r.relation) && <Txt style={ui.small}>{t("parentKind")}: {t(r.parentKind || "unknown")}</Txt>}
              <Txt style={ui.small}>{t("contributor")}: {d(r.contributor.name)}</Txt>
              {!!r.confirmations.length && <Txt style={ui.small}>{t("confirmedBy")}: {[r.from, r.to].filter(p => r.confirmations.includes(p.id)).map(p => d(p.name)).join(", ")}</Txt>}
              <View style={ui.wrap}>
                {[r.from, r.to].filter(p => p.id !== focus.person.id).map(p => <Button key={p.id} variant="outline" disabled={busy} onPress={() => chooseFocus(p)}>{t("view")} · {d(p.name)}</Button>)}
                {(["confirm", "dispute", "withdraw"] as const).filter(action => r.permissions[action]).map(action => <Button key={action} variant={action === "confirm" ? "soft" : "outline"} disabled={busy} onPress={() => askDecision({ action, relationship: r })}>{t(action)}</Button>)}
              </View>
            </View>)}
            <View style={ui.wrap}>
              {focus.offset > 0 && <Button variant="outline" disabled={busy} onPress={() => run(valid => readFocus(valid, focus.person.id, Math.max(0, focus.offset - pageSize)))}>{t("previousRelations")}</Button>}
              {focus.offset + focus.relationships.length < focus.total && <Button variant="outline" disabled={busy} onPress={() => run(valid => readFocus(valid, focus.person.id, focus.offset + pageSize))}>{t("nextRelations")}</Button>}
            </View>
          </View>
        </>}
      </View>
    </View>
    <Sheet visible={!!draft} title={t(draft?.id ? "edit" : "add")} narrow onClose={() => { if (!busy) setDraft(null); }}>
      {draft && <>
        <Txt style={ui.small}>{t("addHelp")}</Txt>
        <Field label={t("name")} value={draft.name} maxLength={100} onChangeText={(value: string) => setDraft({ ...draft, name: value, consent: false })} />
        <Field label={t("city")} value={draft.city} maxLength={100} onChangeText={(value: string) => setDraft({ ...draft, city: value, consent: false })} />
        <Select label={t("life")} value={draft.lifeStatus} options={options(["unknown", "living", "deceased"])} onChange={(value: string) => setDraft({ ...draft, lifeStatus: value, consent: false })} />
        <Txt style={ui.small}>{t("visibility")}</Txt>
        <Check label={t("shareConsent")} value={draft.consent} onChange={(value: boolean) => setDraft({ ...draft, consent: value })} />
        <Feedback />
        <Button disabled={busy || !draft.consent || !draft.name.trim()} onPress={savePerson}>{t("save")}</Button>
        <Button variant="outline" disabled={busy} onPress={() => setDraft(null)}>{t("cancel")}</Button>
      </>}
    </Sheet>
    <Sheet visible={!!decision} title={t(decision?.action ?? "confirm")} narrow onClose={() => { if (!busy) setDecision(null); }}>
      {decision && <>
        <Txt style={ui.h3}>{decision.action === "withdrawPerson" ? d(decision.person.name) : describe(decision.relationship)}</Txt>
        <Txt style={ui.body}>{t(`${decision.action}Help`)}</Txt>
        {decision.action === "confirm" && <Txt style={ui.small}>{t("confirmationHelp")}</Txt>}
        <Check label={t("decisionConsent")} value={decisionConsent} onChange={setDecisionConsent} />
        <Feedback />
        <Button disabled={busy || !decisionConsent} onPress={saveDecision}>{t(decision.action)}</Button>
        <Button variant="outline" disabled={busy} onPress={() => setDecision(null)}>{t("cancel")}</Button>
      </>}
    </Sheet>
  </View>;
}
