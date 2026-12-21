import React, { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { C, ui, Txt, Field, Select, Button, Pill, Check } from "./ui";
import { tr, relationshipLabel } from "./i18n";
import { displayText, formatNumber, formatPhone } from "./display.mjs";
import { connectedTr } from "./connected-i18n";
import { BiodataReview } from "./connected-media";
import { cities, validateDraft } from "./domain.mjs";
import { INITIAL_PARIVAARS } from "./catalogue.mjs";
import { ParivaarPicker } from "./catalogue-ui";
import { pickBiodata, pickPhotos } from "./media";
import { emptyProfileExtras } from "./profile-extras.mjs";
import { ProfileExtrasEditor, ProfileExtrasSummary } from "./profile-extras-ui";
import { profileExtraFieldLabel } from "./profile-extras-i18n";
import { emptyProfileDetails, profileDetailsInput, normalizeProfileDetails, validateProfileDetails } from "./profile-details.mjs";
import { candidateDisplayName, ProfileDetailsEditor, ProfileDetailsSummary } from "./profile-details-ui";
import { profileDetailFieldLabel, profileDetailsTr } from "./profile-details-i18n";
import { createGalleryPhoto, galleryProfileFields, normalizePhotoGallery, validatePhotoGallery } from "./gallery.mjs";
import { galleryFieldLabel, ProfileGallery, ProfilePortrait } from "./gallery-ui";
import {
  siblingCountKeys,
  contactRelations,
  cmToFeetInches,
  feetInchesToCm,
  asciiDigits,
  normalizeAdditionalProfileFields,
  validateAdditionalProfileFields,
} from "./profile-fields.mjs";
export const blankDraft = () => ({
  ...emptyProfileExtras(),
  ...emptyProfileDetails(),
  name: "",
  dob: "",
  gender: "",
  marital: "",
  height: "",
  city: "",
  education: "",
  work: "",
  job: "",
  company: "",
  workCity: "",
  father: "",
  mother: "",
  family: "Unknown",
  branches: {
    dada: "Unknown",
    dadi: "Unknown",
    nana: "Unknown",
    nani: "Unknown",
  },
  familyIds: { dada: null, dadi: null, nana: null, nani: null },
  phone: "",
  email: "",
  verified: false,
  emailVerified: false,
  photos: [],
  photoGallery: [],
  primaryDemo: false,
  variant: 1,
  biodata: null,
  formerId: "",
  about: "",
  siblingSummary: {
    brothersMarried: "",
    brothersUnmarried: "",
    sistersMarried: "",
    sistersUnmarried: "",
  },
  children: { status: "", count: "", details: "" },
  eventId: { code: "", eventName: "", year: "" },
  contacts: [],
});
export function ProfileForm({
  lang,
  initial,
  onSave,
  onDraft,
  editing = false,
  canEditIdentity = true,
  serviceMode = false,
  saving = false,
  submitLabel,
  notify,
  connectedPortrait,
  biodataPreview,
  parivaarEntries = INITIAL_PARIVAARS,
  onCatalogueRequest,
}: any) {
  const t = (key: string) =>
    serviceMode ? connectedTr(lang, key) : tr(lang, key);
  const [draft, setDraft] = useState<any>(() =>
    initial
      ? {
          ...blankDraft(),
          ...initial,
          birthDetails: { ...emptyProfileDetails().birthDetails, ...initial.birthDetails },
          communityDetails: { ...emptyProfileDetails().communityDetails, ...initial.communityDetails },
          photoGallery: normalizePhotoGallery(initial),
          photos: normalizePhotoGallery(initial).filter((photo: any) => photo.category === "personal").map((photo: any) => photo.uri),
          height: String(initial.height ?? ""),
          branches: { ...blankDraft().branches, ...initial.branches },
          familyIds: Object.hasOwn(initial, "familyIds") ? { ...initial.familyIds } : undefined,
          socialLinks: { ...emptyProfileExtras().socialLinks, ...initial.socialLinks },
          parentWork: {
            father: { ...emptyProfileExtras().parentWork.father, ...initial.parentWork?.father },
            mother: { ...emptyProfileExtras().parentWork.mother, ...initial.parentWork?.mother },
          },
          familyBusiness: { ...emptyProfileExtras().familyBusiness, ...initial.familyBusiness },
          phone: initial.phone ?? "",
          siblingSummary: {
            ...blankDraft().siblingSummary,
            ...initial.siblingSummary,
          },
          children: { ...blankDraft().children, ...initial.children },
          eventId: { ...blankDraft().eventId, ...initial.eventId },
          contacts: (initial.contacts ?? []).map(
            (contact: any, index: number) => ({
              ...contact,
              whatsapp: contact.whatsapp ?? false,
              preferred:
                contact.preferred ??
                (index === 0 &&
                  !initial.contacts.some((c: any) => c.preferred)),
            }),
          ),
          primaryDemo: !serviceMode && initial.primaryDemo === true,
          verified: editing || initial.verified,
        }
      : blankDraft(),
  );
  const [step, setStep] = useState(0),
    [code, setCode] = useState(""),
    [emailCode, setEmailCode] = useState(""),
    [errors, setErrors] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [optionalOpen, setOptionalOpen] = useState(false),
    [heightUnit, setHeightUnit] = useState("cm"),
    [imperial, setImperial] = useState(() => cmToFeetInches(initial?.height)),
    [otherCity, setOtherCity] = useState(
      !!initial?.city && !cities.includes(initial.city),
    );
  const { width } = useWindowDimensions();
  const wide = width > 680;
  const fieldStyle = { width: wide ? "48%" : "100%" } as any;
  const set = (key: string, value: any) =>
    setDraft((d: any) => ({
      ...d,
      [key]: value,
      ...(key === "phone" ? { verified: false } : {}),
      ...(key === "email" ? { emailVerified: false } : {}),
      ...(key === "family" ? { branches: { ...d.branches, dada: value } } : {}),
      ...(key === "marital" && value === "never"
        ? { children: blankDraft().children }
        : {}),
    }));
  const choices = (keys: string[], empty = true) => [
    ...(empty ? [{ value: "", label: t("chooseAnswer") }] : []),
    ...keys.map((value) => ({ value, label: t(value) })),
  ];
  const setBranch = (branch: string, name: string, id: string | null) =>
    setDraft((previous: any) => ({
      ...previous,
      ...(branch === "dada" ? { family: name } : {}),
      branches: { ...previous.branches, [branch]: name },
      familyIds: { ...previous.familyIds, [branch]: id },
    }));
  const portrait = (width: number, height: number) => connectedPortrait?.(width, height) ?? (
    <ProfilePortrait lang={lang} width={width} height={height} variant={draft.variant} primaryDemo={draft.primaryDemo} uri={draft.photos?.[0]} />
  );
  const applyReviewedBiodata = (values: { city?: string; height?: string }) => {
    setDraft((previous: any) => ({ ...previous, ...values }));
    if (values.city) setOtherCity(!cities.includes(values.city));
    if (values.height) setImperial(cmToFeetInches(values.height));
  };
  const save = () => {
    let problems: string[] = [];
    try {
      problems = [
        ...new Set([
          ...validateDraft(draft, {
            skipVerification: serviceMode || (editing && !canEditIdentity),
            requirePhoto: !serviceMode && (!editing || draft.status === "active"),
          }),
          ...validateAdditionalProfileFields(draft),
          ...validateProfileDetails(profileDetailsInput(draft)).errors,
          ...(!serviceMode ? validatePhotoGallery(draft.photoGallery).errors : []),
        ]),
      ];
    } catch {
      problems = ["dob"];
    }
    setErrors(problems);
    if (problems.length) {
      if (problems.some(field => profileDetailFieldLabel(lang, field) || profileExtraFieldLabel(lang, field))) { setOptionalOpen(true); setStep(1); }
      else if (problems.some(field => field === "photo" || galleryFieldLabel(lang, field))) setStep(0);
      return;
    }
    if (!saving)
      onSave({ ...draft, ...normalizeAdditionalProfileFields(draft), ...normalizeProfileDetails(profileDetailsInput(draft)), ...(!serviceMode ? galleryProfileFields(draft.photoGallery) : {}) });
  };
  const setImperialValue = (key: string, value: string) => {
    const next = { ...imperial, [key]: asciiDigits(value) };
    setImperial(next);
    const cm = feetInchesToCm(next.feet, next.inches);
    set("height", cm === null ? "" : Number.isNaN(cm) ? "invalid" : String(cm));
  };
  const editContact = (index: number, key: string, value: any) => {
    set(
      "contacts",
      draft.contacts.map((contact: any, i: number) => {
        const { accountId, ...unlinked } = contact;
        return key === "preferred"
          ? { ...unlinked, preferred: i === index }
          : i === index
            ? { ...unlinked, [key]: value }
            : contact;
      }),
    );
  };
  const addContact = (candidate = false) => {
    set("contacts", [
      ...draft.contacts,
      {
        name: candidate ? draft.name : "",
        relation: candidate ? "self" : "",
        phone: candidate ? draft.phone : "",
        whatsapp: false,
        preferred: draft.contacts.length === 0,
        relationDetails: "",
      },
    ]);
  };
  const setGallery = (gallery: any[]) => setDraft((previous: any) => ({ ...previous, photoGallery: gallery, photos: gallery.filter(photo => photo.category === "personal").map(photo => photo.uri) }));
  const upload = async (kind: string, category = "personal") => {
    setBusy(true);
    try {
      if (kind === "pdf") {
        const result = await pickBiodata();
        if (result) set("biodata", result);
      } else {
        const result = await pickPhotos();
        const remaining = Math.max(0, 5 - draft.photoGallery.length);
        if (result.length > remaining) {
          notify(t("photoSelectionLimit").replace("{remaining}", formatNumber(remaining, lang)));
          return;
        }
        if (result.length) setGallery([...draft.photoGallery, ...result.map(uri => createGalleryPhoto(uri, category))]);
      }
    } catch (error: any) {
      const code = error?.code ?? error?.message;
      notify(t(["photoTooLarge", "photoInvalid", "photoReadFailed"].includes(code) ? code : "fileError"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 22 }}>
      <View style={ui.wrap}>
        {["basics", "workFamily", "verification", "review"].map((key, i) => (
          <Pill key={key} active={step === i} onPress={() => setStep(i)}>
            {formatNumber(i + 1, lang)}. {t(key)}
          </Pill>
        ))}
      </View>
      <View style={{ backgroundColor: C.soft, borderRadius: 12, padding: 14 }}>
        <Txt style={ui.small}>
          {t(serviceMode ? "serviceFormHelp" : "previewDetail")}
        </Txt>
      </View>
      <View style={{ gap: 8 }}><Txt style={ui.label}>{profileDetailsTr(lang, "essentials")}</Txt><Txt style={ui.small}>{profileDetailsTr(lang, "essentialsHelp")}</Txt></View>
      {step === 0 && (
        <>
          {biodataPreview && (
            <BiodataReview
              key={biodataPreview.scope}
              lang={lang}
              draft={draft}
              preview={biodataPreview.read}
              canPreview={biodataPreview.canRead}
              onApply={applyReviewedBiodata}
              saving={saving}
            />
          )}
          {serviceMode ? <View style={{ gap: 10 }}>{portrait(100, 120)}<Txt style={ui.small}>{t(connectedPortrait ? initial?.primaryDemo === true && !initial?.primaryPhotoId ? "sampleLabel" : "mainPhoto" : "servicePhoto")}</Txt><Txt style={ui.small}>{t("connectedPhotoHelp")}</Txt></View> : <>
            <ProfileGallery profile={draft} lang={lang} onChange={setGallery} onAdd={(category: string) => upload("photo", category)} busy={busy} />
            {draft.primaryDemo === true && !draft.photos.length && <View style={{ gap: 8 }}>{portrait(100, 120)}<Txt style={ui.small}>{t("sampleLabel")}</Txt></View>}
          </>}
          {!serviceMode && (
            <>
              <Button
                variant="outline"
                icon="file"
                onPress={() => upload("pdf")}
                disabled={busy}
              >
                {draft.biodata ? draft.biodata.name : t("uploadPdf")}
              </Button>
              <Txt style={ui.small}>{t("pdfHelp")}</Txt>
            </>
          )}
          <View style={[ui.wrap, { columnGap: 22, rowGap: 18 }]}>
            <Field
              style={fieldStyle}
              label={`${t("name") } · ${profileDetailsTr(lang, "required")}`}
              value={draft.name}
              onChangeText={(v: string) => set("name", v)}
              error={errors.includes("name")}
            />
            <Field
              style={fieldStyle}
              label={`${t("dob") } · ${profileDetailsTr(lang, "required")}`}
              placeholder="1998-06-15"
              value={draft.dob}
              onChangeText={(v: string) => set("dob", v)}
              error={errors.includes("dob")}
            />
            <Select
              style={fieldStyle}
              label={`${t("candidateGender") } · ${profileDetailsTr(lang, "required")}`}
              value={draft.gender}
              options={choices(["female", "male"])}
              onChange={(v: string) => set("gender", v)}
            />
            <Select
              style={fieldStyle}
              label={`${t("marital") } · ${profileDetailsTr(lang, "required")}`}
              value={draft.marital}
              options={choices(["never", "divorced", "widowed"])}
              onChange={(v: string) => set("marital", v)}
            />
            <View style={[fieldStyle, { gap: 10 }]}>
              <Txt style={ui.label}>{t("height")}</Txt>
              <View style={ui.wrap}>
                {["cm", "ft"].map((unit) => (
                  <Pill
                    key={unit}
                    active={heightUnit === unit}
                    onPress={() => {
                      if (unit === "ft")
                        setImperial(cmToFeetInches(draft.height));
                      setHeightUnit(unit);
                    }}
                  >
                    {t(unit === "cm" ? "centimetres" : "feetInches")}
                  </Pill>
                ))}
              </View>
              {heightUnit === "cm" ? (
                <Field
                  label={t("heightCm")}
                  placeholder={t("unknown")}
                  value={draft.height === "invalid" ? "" : formatNumber(draft.height, lang)}
                  keyboardType="decimal-pad"
                  error={errors.includes("height")}
                  onChangeText={(v: string) => set("height", asciiDigits(v))}
                />
              ) : (
                <View style={ui.row}>
                  <Field
                    style={{ flex: 1 }}
                    label={t("feet")}
                    value={formatNumber(imperial.feet, lang)}
                    keyboardType="numeric"
                    onChangeText={(v: string) => setImperialValue("feet", v)}
                    error={errors.includes("height")}
                  />
                  <Field
                    style={{ flex: 1 }}
                    label={t("inches")}
                    value={formatNumber(imperial.inches, lang)}
                    keyboardType="decimal-pad"
                    onChangeText={(v: string) => setImperialValue("inches", v)}
                    error={errors.includes("height")}
                  />
                </View>
              )}
              <Txt style={ui.small}>{t("heightHelp")}</Txt>
            </View>
            <View style={[fieldStyle, { gap: 10 }]}>
              <Select
                label={`${t("currentCity") } · ${profileDetailsTr(lang, "required")}`}
                value={otherCity ? "__other" : draft.city}
                options={[
                  { value: "", label: t("chooseAnswer") },
                  ...cities.map((value) => ({ value, label: displayText(value, lang) })),
                  { value: "__other", label: t("otherCity") },
                ]}
                onChange={(v: string) => {
                  setOtherCity(v === "__other");
                  set("city", v === "__other" ? "" : v);
                }}
              />
              {otherCity && (
                <Field
                  label={t("cityName")}
                  value={draft.city}
                  onChangeText={(v: string) => set("city", v)}
                  error={errors.includes("city")}
                />
              )}
              <Txt style={ui.small}>{t("cityHelp")}</Txt>
            </View>
          </View>
        </>
      )}
      {step === 1 && (
        <View style={[ui.wrap, { columnGap: 22, rowGap: 18 }]}>
          <Field
            style={fieldStyle}
            label={`${t("education") } · ${profileDetailsTr(lang, "required")}`}
            value={draft.education}
            onChangeText={(v: string) => set("education", v)}
          />
          <Select
            style={fieldStyle}
            label={`${t("work") } · ${profileDetailsTr(lang, "required")}`}
            value={draft.work}
            options={choices([
              "employed",
              "business",
              "freelance",
              "studying",
              "homemaker",
              "notWorking",
              "unknown",
              "other",
            ])}
            onChange={(v: string) => set("work", v)}
          />
          <Field
            style={fieldStyle}
            label={t("job")}
            value={draft.job}
            onChangeText={(v: string) => set("job", v)}
          />
          <Field
            style={fieldStyle}
            label={t("company")}
            value={draft.company}
            onChangeText={(v: string) => set("company", v)}
          />
          <Field
            style={fieldStyle}
            label={t("workCity")}
            placeholder={t("workCityPlaceholder")}
            value={draft.workCity}
            onChangeText={(v: string) => set("workCity", v)}
          />
          <Field
            style={fieldStyle}
            label={t("fatherName")}
            placeholder={t("unknown")}
            value={draft.father}
            onChangeText={(v: string) => set("father", v)}
          />
          <Field
            style={fieldStyle}
            label={t("motherName")}
            placeholder={t("unknown")}
            value={draft.mother}
            onChangeText={(v: string) => set("mother", v)}
          />
          <ParivaarPicker
            style={fieldStyle}
            lang={lang}
            label={t("dada")}
            value={draft.family}
            entryId={draft.familyIds?.dada}
            entries={parivaarEntries}
            serviceMode={serviceMode}
            onRequest={onCatalogueRequest ? (name: string) => onCatalogueRequest(draft, name) : undefined}
            onChange={(name: string, id: string | null) => setBranch("dada", name, id)}
          />
          <Txt style={[ui.small, { width: "100%" }]}>{t("branchHelp")}</Txt>
          <View style={{ width: "100%", gap: 16 }}>
            <Button
              variant="soft"
              onPress={() => setOptionalOpen(!optionalOpen)}
            >
              {t(optionalOpen ? "hideOptionalDetails" : "addOptionalDetails")}
            </Button>
            <Txt style={ui.small}>{t("optionalDetailsHelp")}</Txt>
          </View>
          {optionalOpen && (
            <>
              <ProfileExtrasEditor lang={lang} draft={draft} errors={errors} onChange={set} />
              <ProfileDetailsEditor lang={lang} draft={draft} errors={errors} onChange={set} />
              {["dadi", "nana", "nani"].map((branch) => (
                <ParivaarPicker
                  key={branch}
                  style={fieldStyle}
                  lang={lang}
                  label={t(branch)}
                  value={draft.branches?.[branch] ?? "Unknown"}
                  entryId={draft.familyIds?.[branch]}
                  entries={parivaarEntries}
                  serviceMode={serviceMode}
                  onRequest={onCatalogueRequest ? (name: string) => onCatalogueRequest(draft, name) : undefined}
                  onChange={(name: string, id: string | null) => setBranch(branch, name, id)}
                />
              ))}
              <Txt
                accessibilityRole="header"
                style={[ui.h3, { width: "100%" }]}
              >
                {t("siblingSummary")}
              </Txt>
              <Txt style={[ui.small, { width: "100%" }]}>
                {t("siblingHelp")}
              </Txt>
              {siblingCountKeys.map((key) => (
                <Field
                  key={key}
                  style={fieldStyle}
                  label={t(key)}
                  value={
                    draft.siblingSummary[key] == null
                      ? ""
                      : formatNumber(draft.siblingSummary[key], lang)
                  }
                  placeholder={t("unanswered")}
                  keyboardType="numeric"
                  error={errors.includes(key)}
                  onChangeText={(v: string) =>
                    set("siblingSummary", { ...draft.siblingSummary, [key]: asciiDigits(v) })
                  }
                />
              ))}
              {["divorced", "widowed"].includes(draft.marital) && (
                <View style={{ width: "100%", gap: 14 }}>
                  <Txt accessibilityRole="header" style={ui.h3}>
                    {t("childrenSection")}
                  </Txt>
                  <Txt style={ui.small}>{t("childrenHelp")}</Txt>
                  <Select
                    label={t("childrenStatus")}
                    value={draft.children.status}
                    options={[
                      { value: "", label: t("unanswered") },
                      { value: "none", label: t("noChildren") },
                      { value: "yes", label: t("hasChildren") },
                      { value: "unknown", label: t("unknown") },
                      { value: "notDisclosed", label: t("notDisclosed") },
                    ]}
                    onChange={(status: string) =>
                      set("children", { status, count: "", details: "" })
                    }
                  />
                  {draft.children.status === "yes" && (
                    <>
                      <Field
                        label={t("childrenCount")}
                        value={
                          draft.children.count == null
                            ? ""
                            : formatNumber(draft.children.count, lang)
                        }
                        keyboardType="numeric"
                        error={errors.includes("childrenCount")}
                        onChangeText={(v: string) =>
                          set("children", { ...draft.children, count: asciiDigits(v) })
                        }
                      />
                      <Field
                        label={t("childrenDetails")}
                        value={draft.children.details}
                        multiline
                        maxLength={500}
                        onChangeText={(v: string) =>
                          set("children", { ...draft.children, details: v })
                        }
                      />
                    </>
                  )}
                </View>
              )}
              <Txt
                accessibilityRole="header"
                style={[ui.h3, { width: "100%" }]}
              >
                {t("historicalIdentifiers")}
              </Txt>
              <Field
                style={fieldStyle}
                label={t("formerId")}
                value={draft.formerId}
                onChangeText={(v: string) => set("formerId", v)}
              />
              <Txt style={[ui.small, { width: "100%" }]}>{t("eventHelp")}</Txt>
              <Field
                style={fieldStyle}
                label={t("eventCode")}
                value={draft.eventId.code}
                onChangeText={(v: string) =>
                  set("eventId", { ...draft.eventId, code: v })
                }
                error={errors.includes("eventCode")}
              />
              <Field
                style={fieldStyle}
                label={t("eventName")}
                value={draft.eventId.eventName}
                onChangeText={(v: string) =>
                  set("eventId", { ...draft.eventId, eventName: v })
                }
                error={errors.includes("eventName")}
              />
              <Field
                style={fieldStyle}
                label={t("eventYear")}
                value={formatNumber(draft.eventId.year, lang)}
                keyboardType="numeric"
                maxLength={4}
                onChangeText={(v: string) =>
                  set("eventId", { ...draft.eventId, year: asciiDigits(v) })
                }
                error={errors.includes("eventYear")}
              />
              <Field
                style={{ width: "100%" }}
                label={t("about")}
                multiline
                value={draft.about}
                onChangeText={(v: string) => set("about", v)}
              />
            </>
          )}
        </View>
      )}
      {step === 2 && (
        <View style={{ gap: 18 }}>
          {serviceMode ? (
            <Txt style={ui.body}>{t("serviceIdentityHelp")}</Txt>
          ) : (
            <>
              <Txt accessibilityRole="header" style={ui.h3}>
                {t("candidateVerification")}
              </Txt>
              {editing && !canEditIdentity ? (
                <Txt style={ui.body}>{t("identityOwnerOnly")}</Txt>
              ) : (
                <>
                  <Txt style={ui.body}>{t("verifyHelp")}</Txt>
                  <Field
                    label={`${t("verificationPhone") } · ${profileDetailsTr(lang, "required")}`}
                    value={draft.phone}
                    keyboardType="phone-pad"
                    placeholder="+91 00000 00000"
                    onChangeText={(v: string) => set("phone", v)}
                  />
                  <Txt style={ui.small}>{t("verificationContactHelp")}</Txt>
                  <View style={[ui.row, { alignItems: "flex-end" }]}>
                    <Field
                      style={{ flex: 1 }}
                      label={t("code")}
                      value={code}
                      keyboardType="numeric"
                      onChangeText={setCode}
                    />
                    <Button
                      variant={draft.verified ? "soft" : "primary"}
                      onPress={() => {
                        if (code === "123456") set("verified", true);
                        else notify(t("wrongCode"));
                      }}
                    >
                      {t(draft.verified ? "verified" : "verify")}
                    </Button>
                  </View>
                  <Field
                    label={t("email")}
                    value={draft.email}
                    keyboardType="email-address"
                    onChangeText={(v: string) => set("email", v)}
                  />
                  {!!draft.email && (
                    <View style={[ui.row, { alignItems: "flex-end" }]}>
                      <Field
                        style={{ flex: 1 }}
                        label={t("code")}
                        value={emailCode}
                        onChangeText={setEmailCode}
                      />
                      <Button
                        variant="outline"
                        onPress={() => {
                          if (emailCode === "123456")
                            set("emailVerified", true);
                          else notify(t("wrongCode"));
                        }}
                      >
                        {t(draft.emailVerified ? "verified" : "emailVerify")}
                      </Button>
                    </View>
                  )}
                </>
              )}
            </>
          )}
          <View style={ui.divider} />
          <Txt accessibilityRole="header" style={ui.h3}>
            {t("publishedContacts")}
          </Txt>
          <Txt style={ui.body}>{t("publishedContactsHelp")}</Txt>
          {draft.contacts.map((contact: any, index: number) => (
            <View key={index} style={[ui.card, { gap: 14, padding: 18 }]}>
              <View
                style={[
                  ui.row,
                  { justifyContent: "space-between", flexWrap: "wrap" },
                ]}
              >
                <Txt style={ui.h3}>
                  {t("contact")} {formatNumber(index + 1, lang)}
                </Txt>
                <Button
                  variant="outline"
                  onPress={() => {
                    const next = draft.contacts.filter(
                      (_: any, i: number) => i !== index,
                    );
                    if (next.length && !next.some((c: any) => c.preferred))
                      next[0] = { ...next[0], preferred: true };
                    set("contacts", next);
                  }}
                >
                  {t("removeContact")}
                </Button>
              </View>
              <View style={[ui.wrap, { columnGap: 22, rowGap: 16 }]}>
                <Field
                  style={fieldStyle}
                  label={`${t("contactName") } · ${profileDetailsTr(lang, "required")}`}
                  value={contact.name}
                  maxLength={120}
                  onChangeText={(v: string) => editContact(index, "name", v)}
                  error={errors.includes("contactName")}
                />
                <Select
                  style={fieldStyle}
                  label={`${t("contactRelation") } · ${profileDetailsTr(lang, "required")}`}
                  value={contact.relation}
                  options={choices(contactRelations)}
                  onChange={(v: string) => editContact(index, "relation", v)}
                />
                {contact.relation === "relative" && (
                  <Field
                    style={fieldStyle}
                    label={t("contactRelationDetails")}
                    placeholder={t("relationExample")}
                    value={contact.relationDetails}
                    maxLength={120}
                    onChangeText={(v: string) =>
                      editContact(index, "relationDetails", v)
                    }
                    error={errors.includes("contactRelationDetails")}
                  />
                )}
                <Field
                  style={fieldStyle}
                  label={`${t("contactPhone") } · ${profileDetailsTr(lang, "required")}`}
                  value={contact.phone}
                  keyboardType="phone-pad"
                  onChangeText={(v: string) => editContact(index, "phone", v)}
                  error={errors.includes("contactPhone")}
                />
              </View>
              <Check
                label={t("whatsappAvailable")}
                value={contact.whatsapp}
                onChange={(v: boolean) => editContact(index, "whatsapp", v)}
              />
              <Check
                label={t("preferredContact")}
                value={contact.preferred}
                onChange={() => editContact(index, "preferred", true)}
              />
              {!!contact.name && !!contact.relation && (
                <Txt style={ui.small}>
                  {relationshipLabel(
                    lang,
                    contact.name,
                    contact.relation,
                    draft.name || t("self"),
                    contact.relationDetails,
                  )}
                </Txt>
              )}
            </View>
          ))}
          <View style={ui.wrap}>
            <Button
              variant="outline"
              onPress={() => addContact()}
              disabled={draft.contacts.length >= 10}
            >
              {t("addContact")}
            </Button>
            {!serviceMode &&
              canEditIdentity &&
              draft.verified &&
              !!draft.phone && (
                <Button
                  variant="soft"
                  onPress={() => addContact(true)}
                  disabled={draft.contacts.length >= 10}
                >
                  {t("publishOwnNumber")}
                </Button>
              )}
          </View>
        </View>
      )}
      {step === 3 && (
        <View style={{ gap: 18 }}>
          <View style={ui.row}>
            {portrait(70, 85)}
            <View style={{ flex: 1 }}>
              <Txt style={ui.h2}>{candidateDisplayName(draft, lang) || t("name")}</Txt>
              <Txt style={ui.body}>
                {[draft.city, draft.job].filter(Boolean).map((value) => displayText(value, lang)).join(" · ")}
              </Txt>
              <Txt style={ui.label}>
                {candidateDisplayName(draft, lang, "father") || t("unknown")} · {candidateDisplayName(draft, lang, "mother") || t("unknown")}
              </Txt>
            </View>
          </View>
          <ProfileExtrasSummary profile={draft} lang={lang} includeSocialText />
          <ProfileDetailsSummary profile={draft} lang={lang} />
          <Txt style={ui.body}>{t("accessBody")}</Txt>
          <Txt style={ui.small}>{t("accessPrivacy")}</Txt>
          <View
            style={{
              gap: 8,
              padding: 16,
              backgroundColor: C.soft,
              borderRadius: 12,
            }}
          >
            <Txt style={ui.h3}>{t("publishedContacts")}</Txt>
            <Txt style={ui.small}>{t("reviewContactsHelp")}</Txt>
            {draft.contacts.map((contact: any, index: number) => (
              <View key={index} style={{ gap: 3 }}>
                <Txt>
                  {relationshipLabel(
                    lang,
                    contact.name || t("contactName"),
                    contact.relation || "relative",
                    draft.name || t("self"),
                    contact.relationDetails,
                  )}
                </Txt>
                <Txt style={ui.small}>
                  {formatPhone(contact.phone, lang) || t("contactPhone")}
                  {contact.preferred ? ` · ${t("preferred")}` : ""}
                  {contact.whatsapp ? " · WhatsApp" : ""}
                </Txt>
              </View>
            ))}
            {!draft.contacts.length && (
              <Txt style={{ color: C.error }}>{t("contactRequired")}</Txt>
            )}
          </View>
        </View>
      )}
      {errors.length > 0 && (
        <Txt accessibilityRole="alert" style={{ color: C.error }}>
          {t("fixFields")}: {errors.map((e) => e === "photo" ? t("photoRequired") : profileExtraFieldLabel(lang, e) ?? profileDetailFieldLabel(lang, e) ?? galleryFieldLabel(lang, e) ?? t(e)).join(", ")}
        </Txt>
      )}
      <View
        style={[ui.row, { justifyContent: "space-between", flexWrap: "wrap" }]}
      >
        <Button
          variant="outline"
          onPress={() => {
            onDraft(draft);
            notify(t(serviceMode ? "serviceDraftSaved" : "draftSaved"));
          }}
        >
          {t(serviceMode ? "keepDraft" : "saveDraft")}
        </Button>
        <View style={ui.row}>
          {step > 0 && (
            <Button variant="outline" onPress={() => setStep(step - 1)}>
              {t("back")}
            </Button>
          )}
          {step < 3 ? (
            <Button onPress={() => setStep(step + 1)}>{t("continue")}</Button>
          ) : (
            <Button onPress={save} disabled={saving}>
              {saving
                ? t("working")
                : (submitLabel ??
                  t(
                    serviceMode
                      ? editing
                        ? "saveChanges"
                        : "savePaused"
                      : editing
                        ? "done"
                        : "publish",
                  ))}
            </Button>
          )}
        </View>
      </View>
    </View>
  );
}
