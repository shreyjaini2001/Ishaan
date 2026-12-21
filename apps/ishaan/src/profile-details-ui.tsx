import React, { useEffect, useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { Button, C, Field, Select, Txt, ui } from "./ui";
import { formatNumber } from "./display.mjs";
import { addressPurposes, birthTimeStatuses, communitySects, displayParentName, displayProfileName, relativeLivingStatuses, relativeRelations, relativeSalutations, safeProfileDetails } from "./profile-details.mjs";
import { profileDetailsTr } from "./profile-details-i18n";

export function candidateDisplayName(profile: any, lang: string, field = "name") {
  return field === "name" ? displayProfileName(profile, lang) : displayParentName(profile, field, lang);
}
function OptionalSection({ title, children, invalid = false }: any) {
  const [open, setOpen] = useState(invalid);
  useEffect(() => { if (invalid) setOpen(true); }, [invalid]);
  return <View style={{ gap: 14, borderTopWidth: 1, borderColor: C.line, paddingTop: 16 }}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={title} onPress={() => setOpen(!open)} style={[ui.row, { minHeight: 46, justifyContent: "space-between" }]}>
      <Txt style={[ui.h3, { flex: 1 }]}>{title}</Txt><Txt>{open ? "−" : "+"}</Txt>
    </Pressable>{open && children}
  </View>;
}
const id = () => `detail-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
export function ProfileDetailsEditor({ lang, draft, errors, onChange }: any) {
  const t = (key: string) => profileDetailsTr(lang, key);
  const { width } = useWindowDimensions();
  const fieldStyle = { width: width > 680 ? "48%" : "100%" } as any;
  const options = (keys: string[]) => keys.map(value => ({ value, label: t(value || "unanswered") }));
  const text = (label: string, value: string, update: (v: string) => void, path: string, max = 120, placeholder?: string, required = false) => <Field key={path} style={fieldStyle} label={`${t(label)}${required ? ` · ${t("required")}` : ""}`} value={value ?? ""} maxLength={max} placeholder={placeholder} error={errors.includes(path)} onChangeText={update} />;
  const nested = (group: string, key: string, value: string) => onChange(group, { ...draft[group], [key]: value });
  const rows = (kind: string) => draft[kind] ?? [];
  const updateRow = (kind: string, index: number, key: string, value: string) => onChange(kind, rows(kind).map((row: any, i: number) => i === index ? { ...row, [key]: value } : row));
  const remove = (kind: string, index: number) => onChange(kind, rows(kind).filter((_: any, i: number) => i !== index));
  const rowText = (kind: string, index: number, key: string, label = key, max = 120, required = false, placeholder?: string) => text(label, rows(kind)[index][key], value => updateRow(kind, index, key, value), `${kind}.${index}.${key}`, max, placeholder, required);
  const rowBox = (kind: string, row: any, index: number, children: any) => <View key={row.id} style={{ gap: 14, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 16 }}>
    <View style={[ui.wrap, { justifyContent: "space-between" }]}><Txt style={ui.label}>{t("row")} {formatNumber(index + 1, lang)}</Txt><Button variant="outline" onPress={() => remove(kind, index)}>{t("remove")} · {formatNumber(index + 1, lang)}</Button></View>
    {children}
  </View>;
  return <View style={{ gap: 18, width: "100%" }}>
    <OptionalSection title={t("names")} invalid={errors.some((path: string) => ["nameHi", "fatherHi", "motherHi"].includes(path))}><Txt style={ui.small}>{t("namesHelp")}</Txt><View style={[ui.wrap, { gap: 16 }]}>{["nameHi", "fatherHi", "motherHi"].map(key => text(key, draft[key], value => onChange(key, value), key))}</View></OptionalSection>
    <OptionalSection title={t("birthDetails")} invalid={errors.some((path: string) => path.startsWith("birthDetails"))}>
      <Select label={t("timeStatus")} value={draft.birthDetails?.timeStatus ?? ""} options={options(birthTimeStatuses)} onChange={(value: string) => onChange("birthDetails", { ...draft.birthDetails, timeStatus: value, time: ["known", "approximate"].includes(value) ? draft.birthDetails?.time ?? "" : "" })} />
      <View style={[ui.wrap, { gap: 16 }]}>{["known", "approximate"].includes(draft.birthDetails?.timeStatus) && text("time", draft.birthDetails.time, value => nested("birthDetails", "time", value), "birthDetails.time", 5, t("timeExample"), true)}{text("place", draft.birthDetails?.place, value => nested("birthDetails", "place", value), "birthDetails.place", 120, t("placeExample"))}</View>
    </OptionalSection>
    <OptionalSection title={t("communityDetails")} invalid={errors.some((path: string) => path.startsWith("communityDetails"))}>
      <Select label={t("sect")} value={draft.communityDetails?.sect ?? ""} options={options(communitySects)} onChange={(value: string) => onChange("communityDetails", { ...draft.communityDetails, sect: value, sectOther: value === "other" ? draft.communityDetails?.sectOther ?? "" : "" })} />
      <View style={[ui.wrap, { gap: 16 }]}>{draft.communityDetails?.sect === "other" && text("sectOther", draft.communityDetails.sectOther, value => nested("communityDetails", "sectOther", value), "communityDetails.sectOther")}{text("gotra", draft.communityDetails?.gotra, value => nested("communityDetails", "gotra", value), "communityDetails.gotra")}</View>
    </OptionalSection>
    <OptionalSection title={t("educationHistory")} invalid={errors.some((path: string) => path.startsWith("educationHistory"))}>
      <Txt style={ui.small}>{t("educationHelp")}</Txt>
      {rows("educationHistory").map((row: any, index: number) => rowBox("educationHistory", row, index, <View style={[ui.wrap, { gap: 16 }]}>{rowText("educationHistory", index, "qualification", "qualification", 120, true, t("qualificationExample"))}{["specialization", "institution", "city"].map(key => rowText("educationHistory", index, key))}{rowText("educationHistory", index, "year", "year", 4)}</View>))}
      <Button variant="outline" disabled={rows("educationHistory").length >= 10} onPress={() => onChange("educationHistory", [...rows("educationHistory"), { id: id(), qualification: "", specialization: "", institution: "", city: "", year: "" }])}>{t("addEducation")}</Button>
    </OptionalSection>
    <OptionalSection title={t("addresses")} invalid={errors.some((path: string) => path.startsWith("addresses"))}>
      <Txt style={ui.small}>{t("addressHelp")}</Txt>
      {rows("addresses").map((row: any, index: number) => rowBox("addresses", row, index, <>
        <Select label={t("purpose")} value={row.purpose} options={options(addressPurposes)} onChange={(value: string) => updateRow("addresses", index, "purpose", value)} />
        <View style={[ui.wrap, { gap: 16 }]}>{["line1", "locality", "city", "district", "state", "country", "pin"].map(key => rowText("addresses", index, key, key, ["line1", "locality"].includes(key) ? 200 : key === "pin" ? 20 : 120, key === "city"))}</View>
      </>))}
      <Button variant="outline" disabled={rows("addresses").length >= 5} onPress={() => onChange("addresses", [...rows("addresses"), { id: id(), purpose: "current", line1: "", locality: "", city: "", district: "", state: "", country: "", pin: "" }])}>{t("addAddress")}</Button>
    </OptionalSection>
    <OptionalSection title={t("relatives")} invalid={errors.some((path: string) => path.startsWith("relatives"))}>
      <Txt style={ui.small}>{t("relativesHelp")}</Txt>
      {rows("relatives").map((row: any, index: number) => rowBox("relatives", row, index, <>
        <Select label={`${t("relation")} · ${t("required")}`} value={row.relation} options={options(["", ...relativeRelations])} onChange={(value: string) => updateRow("relatives", index, "relation", value)} />
        <View style={[ui.wrap, { gap: 16 }]}>
          {rowText("relatives", index, "name", "name", 120, true)}{rowText("relatives", index, "nameHi", "relativeNameHi")}
          {rowText("relatives", index, "relationDetails", "relationDetails", 120, row.relation === "other", t("relationExample"))}
          <Select style={fieldStyle} label={t("salutation")} value={row.salutation} options={options(relativeSalutations)} onChange={(value: string) => updateRow("relatives", index, "salutation", value)} />
          <Select style={fieldStyle} label={t("livingStatus")} value={row.livingStatus} options={options(relativeLivingStatuses)} onChange={(value: string) => updateRow("relatives", index, "livingStatus", value)} />
          {["spouseName", "spouseNameHi", "occupation", "organization", "city"].map(key => rowText("relatives", index, key))}{rowText("relatives", index, "originNote", "originNote", 300)}
        </View>
      </>))}
      <Button variant="outline" disabled={rows("relatives").length >= 30} onPress={() => onChange("relatives", [...rows("relatives"), { id: id(), relation: "", relationDetails: "", name: "", nameHi: "", salutation: "", livingStatus: "", spouseName: "", spouseNameHi: "", occupation: "", organization: "", city: "", originNote: "" }])}>{t("addRelative")}</Button>
    </OptionalSection>
  </View>;
}

export function ProfileDetailsSummary({ profile, lang }: any) {
  const t = (key: string) => profileDetailsTr(lang, key);
  const details: any = safeProfileDetails(profile), birth = details.birthDetails, community = details.communityDetails;
  const line = (label: string, value: any) => value ? <Txt key={label}>{t(label)}: {value}</Txt> : null;
  const section = (key: string, children: any) => <View key={key} style={{ gap: 8 }}><Txt accessibilityRole="header" style={ui.h3}>{t(key)}</Txt>{children}</View>;
  return <View style={{ gap: 22 }}>
    {(details.nameHi || details.fatherHi || details.motherHi) && section("names", ["nameHi", "fatherHi", "motherHi"].map(key => line(key, details[key])))}
    {(birth.timeStatus || birth.place) && section("birthDetails", <>{line("timeStatus", birth.timeStatus && t(birth.timeStatus))}{line("time", birth.time && (lang === "hi" ? birth.time.replace(/[0-9]/g, (digit: string) => "०१२३४५६७८९"[Number(digit)]) : birth.time))}{line("place", birth.place)}</>)}
    {(community.sect || community.gotra) && section("communityDetails", <>{line("sect", community.sect && t(community.sect))}{line("sectOther", community.sectOther)}{line("gotra", community.gotra)}</>)}
    {!!details.educationHistory.length && section("educationHistory", details.educationHistory.map((row: any) => <View key={row.id} style={{ gap: 5 }}>{["qualification", "specialization", "institution", "city"].map(key => line(key, row[key]))}{line("year", formatNumber(row.year, lang))}</View>))}
    {!!details.addresses.length && section("addresses", details.addresses.map((row: any) => <View key={row.id} style={{ gap: 5 }}><Txt style={ui.label}>{t(row.purpose)}</Txt>{["line1", "locality", "city", "district", "state", "country"].map(key => line(key, row[key]))}{line("pin", formatNumber(row.pin, lang))}</View>))}
    {!!details.relatives.length && section("relatives", <><Txt style={ui.small}>{t("relativesHelp")}</Txt>{details.relatives.map((row: any) => <View key={row.id} style={{ gap: 5, paddingTop: 8 }}><Txt style={ui.label}>{candidateDisplayName(row, lang)} · {t(row.relation)}</Txt>{line("salutation", row.salutation && t(row.salutation))}{line("livingStatus", row.livingStatus && t(row.livingStatus))}{line("relationDetails", row.relationDetails)}{line("spouseName", lang === "hi" && row.spouseNameHi ? row.spouseNameHi : row.spouseName)}{["occupation", "organization", "city", "originNote"].map(key => line(key, row[key]))}</View>)}</>)}
  </View>;
}
