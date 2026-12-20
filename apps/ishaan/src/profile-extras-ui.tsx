import React, { useState } from "react";
import { Linking, Platform, TextInput, View, useWindowDimensions } from "react-native";
import { Button, C, Field, Select, Txt, ui } from "./ui";
import { normalizeSocialLink, parentWorkTypes, safeProfileExtras } from "./profile-extras.mjs";
import { profileExtrasTr } from "./profile-extras-i18n";

const platforms = ["linkedin", "instagram", "facebook"];
const parents = ["father", "mother"];
const examples: Record<string, string> = {
  linkedin: "https://www.linkedin.com/in/your-profile",
  instagram: "https://www.instagram.com/your_profile/",
  facebook: "https://www.facebook.com/your.profile",
};

export function ProfileExtrasEditor({ lang, draft, errors, onChange }: {
  lang: string; draft: any; errors: string[]; onChange: (key: string, value: any) => void;
}) {
  const t = (key: string) => profileExtrasTr(lang, key);
  const { width } = useWindowDimensions();
  const fieldStyle = { width: width > 680 ? "48%" : "100%" } as any;
  const parentError = (parent: string, field: string) => errors.includes(`parentWork.${parent}.${field}`);
  return <View style={{ width: "100%", gap: 20 }}>
    <View style={{ gap: 12 }}>
      <Txt accessibilityRole="header" style={ui.h3}>{t("socialLinks")}</Txt>
      <Txt style={ui.small}>{t("socialHelp")}</Txt>
      {platforms.map(platform => <View key={platform} style={{ gap: 5 }}>
        <Txt style={ui.label}>{t(platform)}</Txt>
        <TextInput accessibilityLabel={t(platform)} value={draft.socialLinks?.[platform] ?? ""} placeholder={examples[platform]} maxLength={2048}
          keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholderTextColor="#97A2A0"
          style={[ui.input, errors.includes(`socialLinks.${platform}`) ? { borderColor: C.error } : {}]}
          onChangeText={(value: string) => onChange("socialLinks", { ...draft.socialLinks, [platform]: value })} />
        {errors.includes(`socialLinks.${platform}`) && <Txt style={{ color: C.error }}>{t("socialInvalid")}</Txt>}
      </View>)}
    </View>
    <Txt accessibilityRole="header" style={ui.h3}>{t("parentWork")}</Txt>
    <Txt style={ui.small}>{t("parentWorkHelp")}</Txt>
    {parents.map(parent => {
      const work = draft.parentWork?.[parent] ?? {};
      const update = (key: string, value: string) => onChange("parentWork", { ...draft.parentWork, [parent]: { ...work, [key]: value } });
      return <View key={parent} style={{ gap: 12 }}>
        <Txt style={ui.label}>{t(parent === "father" ? "fatherWork" : "motherWork")}</Txt>
        <Select label={`${t(parent === "father" ? "fatherWork" : "motherWork")} · ${t("type")}`} value={work.type ?? ""}
          options={parentWorkTypes.map((value: string) => ({ value, label: t(value || "unanswered") }))} onChange={(value: string) => update("type", value)} />
        {parentError(parent, "type") && <Txt style={{ color: C.error }}>{t("fieldInvalid")}</Txt>}
        <View style={[ui.wrap, { gap: 16 }]}>
          <Field style={fieldStyle} label={t("role")} placeholder={t("roleExample")} value={work.role ?? ""} maxLength={120} error={parentError(parent, "role")} onChangeText={(value: string) => update("role", value)} />
          <Field style={fieldStyle} label={t("organization")} placeholder={t("organizationExample")} value={work.organization ?? ""} maxLength={120} error={parentError(parent, "organization")} onChangeText={(value: string) => update("organization", value)} />
        </View>
      </View>;
    })}
    <View style={{ gap: 12 }}>
      <Txt accessibilityRole="header" style={ui.h3}>{t("familyBusiness")}</Txt>
      <Select label={t("familyBusinessStatus")} value={draft.familyBusiness?.status ?? ""}
        options={["", "yes", "no", "unknown"].map(value => ({ value, label: t(value || "unanswered") }))}
        onChange={(status: string) => onChange("familyBusiness", status === "yes"
          ? { ...draft.familyBusiness, status } : { status, name: "", details: "" })} />
      {errors.includes("familyBusiness.status") && <Txt style={{ color: C.error }}>{t("fieldInvalid")}</Txt>}
      {draft.familyBusiness?.status === "yes" && <>
        <Txt style={ui.small}>{t("familyBusinessHelp")}</Txt>
        <Field label={t("familyBusinessName")} placeholder={t("businessNameExample")} value={draft.familyBusiness.name ?? ""} maxLength={120} error={errors.includes("familyBusiness.name")}
          onChangeText={(value: string) => onChange("familyBusiness", { ...draft.familyBusiness, name: value })} />
        <Field label={t("familyBusinessDetails")} placeholder={t("businessDetailsExample")} value={draft.familyBusiness.details ?? ""} maxLength={500} multiline error={errors.includes("familyBusiness.details")}
          onChangeText={(value: string) => onChange("familyBusiness", { ...draft.familyBusiness, details: value })} />
      </>}
    </View>
  </View>;
}

/** Supplied names and descriptions stay in the owner's script; only field labels are translated. */
export function ProfileExtrasSummary({ profile, lang, includeSocialText = false }: { profile: any; lang: string; includeSocialText?: boolean }) {
  const t = (key: string) => profileExtrasTr(lang, key);
  const parentRows = parents.filter(parent => Object.values(profile.parentWork?.[parent] ?? {}).some(Boolean));
  const socialRows = includeSocialText ? platforms.filter(platform => profile.socialLinks?.[platform]?.trim()) : [];
  const business = profile.familyBusiness;
  if (!parentRows.length && !socialRows.length && !business?.status) return null;
  return <View style={{ gap: 18 }}>
    {socialRows.length > 0 && <View style={{ gap: 8 }}>
      <Txt accessibilityRole="header" style={ui.h3}>{t("socialLinks")}</Txt>
      {socialRows.map(platform => <View key={platform} style={{ gap: 4 }}><Txt style={ui.label}>{t(platform)}</Txt><Txt selectable>{profile.socialLinks[platform]}</Txt></View>)}
    </View>}
    {parentRows.map(parent => {
      const work = profile.parentWork[parent];
      return <View key={parent} style={{ gap: 6 }}>
        <Txt accessibilityRole="header" style={ui.h3}>{t(parent === "father" ? "fatherWork" : "motherWork")}</Txt>
        {!!work.type && <Txt>{t("type")}: {t(work.type)}</Txt>}
        {!!work.role && <Txt>{t("role")}: {work.role}</Txt>}
        {!!work.organization && <Txt>{t("organization")}: {work.organization}</Txt>}
      </View>;
    })}
    {!!business?.status && <View style={{ gap: 7 }}>
      <Txt accessibilityRole="header" style={ui.h3}>{t("familyBusiness")}</Txt>
      <Txt>{t(business.status)}</Txt>
      {business.status === "yes" && <>
        {!!business.name && <Txt>{business.name}</Txt>}
        {!!business.details && <Txt style={ui.body}>{business.details}</Txt>}
      </>}
    </View>}
  </View>;
}

function SocialProfileLinks({ links, lang }: { links: any; lang: string }) {
  const t = (key: string) => profileExtrasTr(lang, key);
  const [failed, setFailed] = useState(false);
  const valid = platforms.flatMap(platform => {
    try { const url = normalizeSocialLink(platform, links?.[platform]); return url ? [{ platform, url }] : []; }
    catch { return []; }
  });
  if (!valid.length) return null;
  return <View style={{ gap: 12 }}>
    <Txt accessibilityRole="header" style={ui.h3}>{t("socialLinks")}</Txt>
    <View style={ui.wrap}>
      {valid.map(({ platform, url }) => Platform.OS === "web"
        ? <Txt key={platform} href={url} hrefAttrs={{ target: "_blank", rel: "noopener noreferrer" }} accessibilityRole="link" accessibilityLabel={`${t("openLink")} · ${t(platform)}`}
            style={{ paddingHorizontal: 18, paddingVertical: 12, minHeight: 46, borderWidth: 1, borderColor: C.line, borderRadius: 10, backgroundColor: C.white, color: C.accent, fontWeight: "600" }}>{t(platform)}</Txt>
        : <Button key={platform} variant="outline" icon="globe" onPress={async () => { setFailed(false); try { await Linking.openURL(url); } catch { setFailed(true); } }}>{t(platform)}</Button>)}
    </View>
    {failed && <Txt accessibilityRole="alert" style={{ color: C.error }}>{t("linkError")}</Txt>}
  </View>;
}

export function ProfileExtrasDetails({ profile, lang }: { profile: any; lang: string }) {
  const safe = safeProfileExtras(profile);
  return <View style={{ gap: 20 }}>
    <ProfileExtrasSummary profile={safe} lang={lang} />
    {profile.status === "active" && <SocialProfileLinks key={profile.id} links={safe.socialLinks} lang={lang} />}
  </View>;
}
