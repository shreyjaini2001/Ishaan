import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { connectedTr } from "./connected-i18n";
import { pickConnectedBiodata, pickConnectedPhoto, saveConnectedBiodata } from "./media";
import type { Language } from "./i18n";
import { Button, C, Check, Field, Pill, Txt, ui } from "./ui";
import { GalleryImage, galleryTr, ProfilePortrait } from "./gallery-ui";
import { normalizePhotoCaption } from "./gallery.mjs";
import { formatNumber } from "./display.mjs";
import { candidateDisplayName } from "./profile-details-ui";
import { biodataDesignTr } from "./biodata-design-i18n";
import { BiodataDesignChoices, type BiodataTemplate } from "./biodata-design-ui";

type MediaItem = { id: string; mimeType: string; size: number; uploadedAt: string; category?: "personal" | "family"; caption?: string; source?: "uploaded" | "generated"; template?: BiodataTemplate; language?: Language; stale?: boolean };
type MediaManifest = { photos: MediaItem[]; biodata: MediaItem | null; biodataOptions?: { uploaded: MediaItem | null; generated: MediaItem | null } };
type Profile = { id: string; name: string; variant?: number; status?: string; primaryDemo?: boolean };
type MediaMode = "detail" | "owner" | "manager";
const biodataFieldLabels = {
  name: "name",
  dob: "dob",
  height: "heightCm",
  city: "currentCity",
  education: "education",
  job: "job",
  company: "company",
  workCity: "workCity",
  father: "fatherName",
  mother: "motherName",
} as const;
type BiodataField = keyof typeof biodataFieldLabels;
type BiodataSuggestion = { field: BiodataField; value: string };
type BiodataValues = Partial<Record<BiodataField, string>>;
type BiodataPreview = { status: "review" | "no_text" | "no_fields"; suggestions: BiodataSuggestion[] };
type MediaSession = {
  getSnapshot(): {
    phase: string;
    mediaScope: number;
    membership: string;
    account: { candidateId?: string | null } | null;
    detail: { profile: Profile } | null;
    represented: { profile: Profile; permissions: { edit: boolean } }[];
  };
  getProfileMedia(candidateId: string): Promise<MediaManifest>;
  getMediaFile(candidateId: string, fileId: string): Promise<{ data: string; mimeType: string }>;
  uploadProfileMedia(candidateId: string, kind: "photo" | "biodata", data: string, metadata?: { category?: string; caption?: string }): Promise<MediaManifest>;
  updateProfileMedia(candidateId: string, fileId: string, action: "remove" | "makePrimary" | { action: "caption"; caption: string } | { action: "move"; direction: "earlier" | "later" }): Promise<MediaManifest>;
  generateBiodata(candidateId: string, input: { template: BiodataTemplate; language: Language }): Promise<MediaManifest>;
  selectBiodata(candidateId: string, fileId: string | null): Promise<MediaManifest>;
};

export function mediaErrorText(lang: Language, error: unknown) {
  const code = (error as { code?: unknown; message?: unknown } | null)?.code ?? (error as { message?: unknown } | null)?.message;
  if (code === "media_duplicate_category") return galleryTr(lang, "media_duplicate_category");
  if (typeof code === "string" && biodataDesignTr(lang, code) !== code) return biodataDesignTr(lang, code);
  if (code === "validation" && (error as { fields?: string[] })?.fields?.some(field => field === "caption" || field.endsWith(".caption"))) return galleryTr(lang, "invalidCaption");
  const message = typeof code === "string" ? connectedTr(lang, code) : "";
  return message && message !== code ? message : connectedTr(lang, "mediaError");
}

export function BiodataReview({
  lang, draft, preview, canPreview, onApply, saving,
}: {
  lang: Language;
  draft: BiodataValues;
  preview(data: string): Promise<BiodataPreview>;
  canPreview(): boolean;
  onApply(values: BiodataValues): void;
  saving: boolean;
}) {
  const t = (key: string) => connectedTr(lang, key);
  const [review, setReview] = useState<BiodataPreview | null>(null);
  const [checked, setChecked] = useState<BiodataField[]>([]);
  const [reading, setReading] = useState(false);
  const [applied, setApplied] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const request = useRef<symbol | null>(null);
  useLayoutEffect(() => () => { request.current = null; }, []);

  async function read() {
    if (saving || request.current || !canPreview()) return;
    const id = Symbol("review");
    request.current = id;
    const stillCurrent = () => request.current === id && canPreview();
    setReading(true);
    setFailure(null);
    try {
      const file = await pickConnectedBiodata();
      if (!file || !stillCurrent()) return;
      setReview(null);
      setChecked([]);
      setApplied(false);
      const result = await preview(file.data);
      if (!stillCurrent()) return;
      // Treat server suggestions as draft input, and never apply keys beyond the supported fields.
      const suggestions = result.suggestions.filter(({ field, value }) => (
        Object.prototype.hasOwnProperty.call(biodataFieldLabels, field) &&
        typeof value === "string" && value.trim().length > 0
      ));
      setReview({ status: result.status, suggestions });
    } catch (error) {
      if (stillCurrent()) setFailure({ error });
    } finally {
      if (stillCurrent()) setReading(false);
      if (request.current === id) request.current = null;
    }
  }

  function apply() {
    if (!review || reading || saving || !canPreview()) return;
    const selected = review.suggestions.filter((suggestion) => checked.includes(suggestion.field));
    onApply(Object.fromEntries(selected.map(({ field, value }) => [field, value])));
    setReview(null);
    setChecked([]);
    setApplied(true);
  }

  return (
    <View style={{ backgroundColor: C.soft, padding: 16, borderRadius: 12, gap: 10 }}>
      <Txt style={ui.small}>{t("biodataReviewHelp")}</Txt>
      <Button variant="outline" icon="file" disabled={reading || saving} onPress={read}>
        {t("chooseBiodataReview")}
      </Button>
      {reading && <Txt accessibilityLiveRegion="polite">{t("biodataReading")}</Txt>}
      {failure && <Txt accessibilityRole="alert" style={{ color: C.error }}>{mediaErrorText(lang, failure.error)}</Txt>}
      {review && !review.suggestions.length && (
        <Txt accessibilityLiveRegion="polite">{t(review.status === "no_text" ? "biodataNoText" : "biodataNoFields")}</Txt>
      )}
      {!!review?.suggestions.length && (
        <>
          <Txt accessibilityRole="header" style={ui.h3}>{t("biodataReviewTitle")}</Txt>
          <Txt style={ui.small}>{t("biodataReviewInstructions")}</Txt>
          {review.suggestions.map(({ field, value }) => (
            <View key={field}>
              <Check
                label={`${t(biodataFieldLabels[field])} · ${value}`}
                value={checked.includes(field)}
                onChange={(select: boolean) => setChecked((previous) =>
                  select ? [...new Set([...previous, field])] : previous.filter((entry) => entry !== field)
                )}
              />
              {!!draft[field] && draft[field] !== value && (
                <Txt style={ui.small}>{t("biodataCurrentDraftValue")} · {draft[field]}</Txt>
              )}
            </View>
          ))}
          <Button disabled={!checked.length || reading || saving} onPress={apply}>
            {t("biodataApplySelected")}
          </Button>
        </>
      )}
      {applied && <Txt accessibilityLiveRegion="polite">{t("biodataFieldsApplied")}</Txt>}
    </View>
  );
}

export function ConnectedPortrait({
  session, scope, profile, fileId, width, height, label, lang = "en", wholeImage = false,
}: {
  session: MediaSession;
  scope: number;
  profile: Profile;
  fileId?: string;
  width: number;
  height: number;
  label: string;
  lang?: Language;
  wholeImage?: boolean;
}) {
  const source = fileId ? `${scope}:${profile.id}:${fileId}` : "";
  const [photo, setPhoto] = useState<{ source: string; uri: string } | null>(null);
  useEffect(() => {
    setPhoto(null);
    if (!fileId || session.getSnapshot().mediaScope !== scope) return;
    let active = true;
    session.getMediaFile(profile.id, fileId).then(({ mimeType, data }) => {
      if (!active || session.getSnapshot().mediaScope !== scope) return;
      if (mimeType === "image/jpeg" || mimeType === "image/png")
        setPhoto({ source, uri: `data:${mimeType};base64,${data}` });
    }).catch(() => {}); // A neutral placeholder stays in place if a photo is unavailable.
    return () => { active = false; };
  }, [session, scope, profile.id, fileId, source]);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      {wholeImage && photo?.source === source ? <GalleryImage uri={photo.uri} width={width} height={height} /> : <ProfilePortrait
        lang={lang}
        primaryDemo={!fileId && !wholeImage && profile.primaryDemo === true}
        width={width}
        height={height}
        variant={profile.variant ?? 0}
        uri={photo?.source === source ? photo.uri : undefined}
      />}
    </View>
  );
}

type MediaOperation = (stillCurrent: () => boolean) => Promise<void>;

export function ConnectedMedia({
  session, scope, profile, lang, mode,
}: {
  session: MediaSession;
  scope: number;
  profile: Profile;
  lang: Language;
  mode: MediaMode;
}) {
  const t = (key: string) => connectedTr(lang, key);
  const managed = mode !== "detail";
  const owner = mode === "owner";
  const bt = (key: string) => biodataDesignTr(lang, key);
  const candidateId = profile.id;
  const [manifest, setManifest] = useState<MediaManifest | null>(null);
  const [selection, setSelection] = useState("");
  const [category, setCategory] = useState("personal");
  const [caption, setCaption] = useState("");
  const [captionError, setCaptionError] = useState(false);
  const [pendingPdf, setPendingPdf] = useState<{ name: string; data: string } | null>(null);
  const [consent, setConsent] = useState(false);
  const [template, setTemplate] = useState<BiodataTemplate>("classic");
  const [documentLanguage, setDocumentLanguage] = useState<Language>(lang);
  const [reviewId, setReviewId] = useState("");
  const [previewedId, setPreviewedId] = useState("");
  const [hideDownload, setHideDownload] = useState(false);
  const [remove, setRemove] = useState<{ id: string; kind: "photo" | "biodata" | "privateBiodata"; source?: "uploaded" | "generated" } | null>(null);
  const [operation, setOperation] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [notice, setNotice] = useState("");
  const mounted = useRef(false);
  const currentOperation = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      currentOperation.current = null;
    };
  }, []);
  // Interface language is independent of the PDF language, but a review consent
  // must never carry over to a changed selection or a different review context.
  useEffect(() => { setConsent(false); setPreviewedId(""); setReviewId(""); setPendingPdf(null); setHideDownload(false); }, [lang, scope, candidateId, mode]);

  const canAccess = useCallback(() => {
    if (!mounted.current) return false;
    const state = session.getSnapshot();
    if (state.phase !== "ready" || state.mediaScope !== scope || state.membership !== "member") return false;
    if (mode === "owner") return state.account?.candidateId === candidateId;
    if (mode === "manager")
      return state.represented.some((entry) => entry.profile.id === candidateId && entry.permissions.edit);
    return state.detail?.profile.id === candidateId;
  }, [session, scope, mode, candidateId]);

  const run = useCallback(async (name: string, work: MediaOperation) => {
    if (!canAccess() || currentOperation.current) return;
    const token = Symbol(name);
    currentOperation.current = token;
    const stillCurrent = () => currentOperation.current === token && canAccess();
    setOperation(name);
    setFailure(null);
    setNotice("");
    try {
      await work(stillCurrent);
    } catch (error) {
      if (stillCurrent()) {
        const code = (error as { code?: string } | null)?.code;
        // A timed-out write may already have been saved on the service.
        if ((name === "write" || name === "addPhoto") && (code === "timeout" || code === "network_error"))
          setNeedsRefresh(true);
        if (code === "biodata_stale" || code === "biodata_source_changed") setNeedsRefresh(true);
        setFailure({ error });
      }
    } finally {
      if (stillCurrent()) setOperation("");
      if (currentOperation.current === token) currentOperation.current = null;
    }
  }, [canAccess]);

  const refresh = useCallback(() => run("read", async (stillCurrent) => {
    const current = await session.getProfileMedia(candidateId);
    if (stillCurrent()) {
      setManifest(current);
      setRemove(null);
      setReviewId(""); setPreviewedId(""); setConsent(false); setPendingPdf(null); setHideDownload(false);
      setNeedsRefresh(false);
    }
  }), [run, session, candidateId]);
  useEffect(() => { void refresh(); }, [refresh]);

  const disabled = !!operation || needsRefresh;
  const photos = manifest?.photos ?? [];
  const pdf = manifest?.biodata;
  const options = owner ? [manifest?.biodataOptions?.uploaded, manifest?.biodataOptions?.generated].filter((file): file is MediaItem => !!file) : [];
  const reviewPdf = options.find(file => file.id === reviewId);
  const showGallery = managed || photos.length > 0;
  const categoryPhotos = photos.filter(photo => (photo.category ?? "personal") === category);
  const selectedPhoto = categoryPhotos.find((photo) => photo.id === selection) ?? categoryPhotos[0];
  const photoIndex = selectedPhoto ? categoryPhotos.indexOf(selectedPhoto) : -1;
  const lastPublishedPersonal = profile.status === "active" && profile.primaryDemo !== true && category === "personal" && categoryPhotos.length === 1;
  useEffect(() => { setCaption(selectedPhoto?.caption ?? ""); setCaptionError(false); }, [selectedPhoto?.id, selectedPhoto?.caption]);
  const makePrimary = (id: string) => run("write", async (stillCurrent) => {
    const updated = await session.updateProfileMedia(candidateId, id, "makePrimary");
    if (stillCurrent()) {
      setManifest(updated);
      setNotice("primaryPhotoSaved");
    }
  });
  const addPhoto = () => run("addPhoto", async (stillCurrent) => {
    const data = await pickConnectedPhoto();
    if (!data || !stillCurrent()) return;
    const updated = await session.uploadProfileMedia(candidateId, "photo", data, { category });
    if (stillCurrent()) {
      setManifest(updated);
      setNotice("profilePhotoSaved");
    }
  });
  const saveCaption = () => {
    if (!selectedPhoto) return;
    let normalized: string;
    try { normalized = normalizePhotoCaption(caption); setCaptionError(false); }
    catch { setCaptionError(true); return; }
    return run("write", async (stillCurrent) => {
      const updated = await session.updateProfileMedia(candidateId, selectedPhoto.id, { action: "caption", caption: normalized });
      if (stillCurrent()) { setManifest(updated); setCaption(normalized); setNotice("photoCaptionSaved"); }
    });
  };
  const movePhoto = (direction: "earlier" | "later") => selectedPhoto && run("write", async (stillCurrent) => {
    const updated = await session.updateProfileMedia(candidateId, selectedPhoto.id, { action: "move", direction });
    if (stillCurrent()) { setManifest(updated); setNotice("photoOrderSaved"); }
  });
  const download = (file: MediaItem, forReview = false) => run("download", async (stillCurrent) => {
    const received = await session.getMediaFile(candidateId, file.id);
    if (received.mimeType !== "application/pdf") throw new Error("Unexpected file type");
    if (stillCurrent()) await saveConnectedBiodata(candidateId, received.data, stillCurrent);
    if (forReview && stillCurrent()) setPreviewedId(file.id);
  });
  const chooseBiodata = () => run("pick", async (stillCurrent) => {
    const file = await pickConnectedBiodata();
    if (file && stillCurrent()) {
      setPendingPdf(file);
      setConsent(false);
      setReviewId(""); setPreviewedId(""); setHideDownload(false);
    }
  });
  function discardBiodata() {
    setPendingPdf(null);
    setConsent(false);
  }
  function resetPdfReview() {
    setPendingPdf(null); setConsent(false); setReviewId(""); setPreviewedId(""); setHideDownload(false);
  }
  function generateBiodata() {
    if (!owner) return;
    resetPdfReview();
    return run("write", async (stillCurrent) => {
      const updated = await session.generateBiodata(candidateId, { template, language: documentLanguage });
      if (stillCurrent()) {
        setManifest(updated);
        setReviewId(updated.biodataOptions?.generated?.id ?? "");
        setNotice("generatedReady");
      }
    });
  }
  function selectBiodata(file: MediaItem | null) {
    if (!owner || (file && (!consent || previewedId !== file.id || file.stale))) return;
    return run("write", async (stillCurrent) => {
      const updated = await session.selectBiodata(candidateId, file?.id ?? null);
      if (stillCurrent()) {
        setManifest(updated);
        resetPdfReview();
        setNotice(file ? "selectionSaved" : "selectionHidden");
      }
    });
  }
  function attachBiodata() {
    if (!pendingPdf || !owner || !consent) return;
    return run("write", async (stillCurrent) => {
      const updated = await session.uploadProfileMedia(candidateId, "biodata", pendingPdf.data);
      if (stillCurrent()) {
        setManifest(updated);
        discardBiodata();
        setReviewId(""); setPreviewedId(""); setHideDownload(false);
        setNotice("biodataAttached");
      }
    });
  }
  function removeFile() {
    if (!remove) return;
    return run("write", async (stillCurrent) => {
      const updated = await session.updateProfileMedia(candidateId, remove.id, "remove");
      if (stillCurrent()) {
        setManifest(updated);
        setSelection("");
        setRemove(null);
        resetPdfReview();
        setNotice(remove.kind === "privateBiodata" ? "alternativeRemoved" : "profileFileRemoved");
      }
    });
  }

  return (
    <View style={{ gap: 16 }}>
      <Txt accessibilityRole="header" style={ui.h2}>
        {managed ? candidateDisplayName(profile, lang) : t("profileFiles")}
      </Txt>
      {operation && (
        <Txt accessibilityLiveRegion="polite" style={ui.small}>{t("working")}</Txt>
      )}
      {failure && (
        <View accessibilityRole="alert" style={{ gap: 8 }}>
          <Txt style={{ color: C.error }}>{mediaErrorText(lang, failure.error)}</Txt>
          {needsRefresh && <Txt style={ui.small}>{t("refreshFilesAfterError")}</Txt>}
          <Button variant="outline" disabled={!!operation} onPress={refresh}>{t("refreshFiles")}</Button>
        </View>
      )}
      {!!notice && (
        <Txt accessibilityLiveRegion="polite" style={ui.label}>{bt(notice) === notice ? t(notice) : bt(notice)}</Txt>
      )}
      {manifest && (
        <>
          {showGallery && (
            <>
              <View style={{ gap: 10 }}>
                <Txt accessibilityRole="header" style={ui.h3}>{galleryTr(lang, "title")}</Txt>
                <View style={ui.wrap}>{["personal", "family"].map(value => <Pill key={value} active={category === value} onPress={disabled || remove ? undefined : () => { setCategory(value); setSelection(""); }}>{galleryTr(lang, value)} · {formatNumber(photos.filter(photo => (photo.category ?? "personal") === value).length, lang)}</Pill>)}</View>
                {!categoryPhotos.length && <Txt style={ui.small}>{galleryTr(lang, "empty")}</Txt>}
                {selectedPhoto && (
                  <>
                    <ConnectedPortrait
                      lang={lang}
                      wholeImage
                      session={session}
                      scope={scope}
                      profile={profile}
                      fileId={selectedPhoto.id}
                      width={172}
                      height={208}
                      label={`${candidateDisplayName(profile, lang)} · ${galleryTr(lang, category)} · ${formatNumber(photoIndex + 1, lang)}${selectedPhoto.caption ? ` · ${selectedPhoto.caption}` : ""}`}
                    />
                    {categoryPhotos.length > 1 && (
                      <View style={ui.wrap}>
                        {categoryPhotos.map((photo, index) => (
                          <Pill
                            key={photo.id}
                            active={photo.id === selectedPhoto.id}
                            onPress={disabled || remove ? undefined : () => setSelection(photo.id)}
                          >
                            {t("galleryPhoto")} {formatNumber(index + 1, lang)}{category === "personal" && index === 0 ? ` · ${t("mainPhoto")}` : ""}
                          </Pill>
                        ))}
                      </View>
                    )}
                    {!!selectedPhoto.caption && !managed && <Txt>{selectedPhoto.caption}</Txt>}
                    {managed && (
                      <><Field label={galleryTr(lang, "caption")} value={caption} maxLength={160} error={captionError} onChangeText={(value: string) => { if (!disabled) { setCaption(value); setCaptionError(false); } }} hint={galleryTr(lang, "captionHelp")} />
                      {captionError && <Txt accessibilityRole="alert" style={{ color: C.error }}>{galleryTr(lang, "invalidCaption")}</Txt>}
                      <View style={ui.wrap}>
                        <Button variant="outline" disabled={disabled || !!remove || caption === (selectedPhoto.caption ?? "")} onPress={saveCaption}>{galleryTr(lang, "saveCaption")}</Button>
                        <Button variant="outline" disabled={disabled || !!remove || photoIndex === 0} onPress={() => movePhoto("earlier")}>{galleryTr(lang, "earlier")}</Button>
                        <Button variant="outline" disabled={disabled || !!remove || photoIndex === categoryPhotos.length - 1} onPress={() => movePhoto("later")}>{galleryTr(lang, "later")}</Button>
                        {category === "personal" && photoIndex > 0 && (
                          <Button variant="outline" disabled={disabled || !!remove} onPress={() => makePrimary(selectedPhoto.id)}>
                            {t("makePrimaryPhoto")}
                          </Button>
                        )}
                        <Button variant="soft" disabled={disabled || !!remove || lastPublishedPersonal} onPress={() => setRemove({ id: selectedPhoto.id, kind: "photo" })}>
                          {t("removePhoto")}
                        </Button>
                      </View>{lastPublishedPersonal && <Txt style={ui.small}>{galleryTr(lang, "pauseBeforeRemove")}</Txt>}</>
                    )}
                  </>
                )}
                {managed && (
                  <>
                    <Txt style={ui.small}>{galleryTr(lang, "help")}</Txt>
                    {category === "family" && <Txt style={ui.small}>{galleryTr(lang, "familyHelp")}</Txt>}
                    <Button variant="outline" disabled={disabled || !!remove || photos.length >= 5} onPress={addPhoto}>
                      {category === "family" ? galleryTr(lang, "addFamily") : `${t("addOnePhoto")} · ${galleryTr(lang, category)}`}
                    </Button>
                  </>
                )}
              </View>
              <View style={ui.divider} />
            </>
          )}
          <View style={{ gap: 10 }}>
            <Txt accessibilityRole="header" style={ui.h3}>{t("biodata")}</Txt>
            {pdf ? (
              <>
                {owner && <Txt style={ui.label}>{bt("selected")} · {bt(pdf.source === "generated" ? "generated" : "uploaded")}</Txt>}
                <Txt style={ui.small}>
                  {t("biodataUploadDate")} · {new Date(pdf.uploadedAt).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN")}
                </Txt>
                <View style={ui.wrap}>
                  <Button variant="outline" icon="file" disabled={disabled || !!remove} onPress={() => download(pdf)}>
                    {t("download")}
                  </Button>
                  {owner && (
                    <Button variant="soft" disabled={disabled || !!remove} onPress={() => setRemove({ id: pdf.id, kind: "biodata" })}>
                      {t("removeBiodata")}
                    </Button>
                  )}
                </View>
                {owner && pdf.source === "generated" && <Txt style={ui.small}>{bt(pdf.stale ? "stale" : "snapshot")}</Txt>}
              </>
            ) : <Txt style={ui.small}>{bt("noSelected")}</Txt>}
            {mode === "manager" && <Txt style={ui.small}>{bt("managedHelp")}</Txt>}
            {owner && (
              <>
                {pdf && <>
                  <Button variant="outline" disabled={disabled || !!remove} onPress={() => { resetPdfReview(); setHideDownload(true); }}>{bt("hide")}</Button>
                  {hideDownload && <View style={{ gap: 9, borderRadius: 12, padding: 14, backgroundColor: C.soft }}>
                    <Txt>{bt("hideHelp")}</Txt>
                    <View style={ui.wrap}>
                      <Button disabled={disabled || !!remove} onPress={() => selectBiodata(null)}>{bt("confirmHide")}</Button>
                      <Button variant="outline" disabled={disabled} onPress={() => setHideDownload(false)}>{t("cancel")}</Button>
                    </View>
                  </View>}
                </>}
                <View style={ui.divider} />
                <Txt accessibilityRole="header" style={ui.h3}>{bt("designTitle")}</Txt>
                <Txt style={ui.small}>{bt("designHelp")}</Txt>
                <Txt style={ui.small}>{bt("savedDetails")}</Txt>
                <BiodataDesignChoices lang={lang} value={template} disabled={disabled || !!remove} onChange={value => { resetPdfReview(); setTemplate(value); }} />
                <Txt style={ui.label}>{bt("documentLanguage")}</Txt>
                <View style={ui.wrap}>{(["en", "hi"] as const).map(language => <Pill key={language} active={documentLanguage === language} onPress={disabled || remove ? undefined : () => { resetPdfReview(); setDocumentLanguage(language); }}>{bt(language)}</Pill>)}</View>
                <Txt style={ui.small}>{bt("languageHelp")}</Txt>
                <Button icon="file" disabled={disabled || !!remove} onPress={generateBiodata}>{bt("generate")}</Button>
                {!!options.length && <>
                  <View style={ui.divider} />
                  <Txt accessibilityRole="header" style={ui.h3}>{bt("available")}</Txt>
                  <Txt style={ui.small}>{bt("optionsHelp")}</Txt>
                  {options.map(file => <View key={file.id} style={{ gap: 9, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: file.id === reviewId ? C.accent : C.line, backgroundColor: C.white }}>
                    <Txt style={ui.h3}>{bt(file.source === "generated" ? "generated" : "uploaded")}</Txt>
                    <Txt style={ui.label}>{bt(file.id === pdf?.id ? "selected" : "privateDraft")}</Txt>
                    {file.source === "generated" && <Txt style={ui.small}>{bt(file.template ?? "classic")} · {bt(file.language ?? "en")}</Txt>}
                    <Txt style={ui.small}>{new Date(file.uploadedAt).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN")}</Txt>
                    {file.stale && <Txt style={{ color: C.error }}>{bt("stale")}</Txt>}
                    <Button variant="outline" disabled={disabled || !!remove} onPress={() => { resetPdfReview(); setReviewId(file.id); }}>{bt("reviewOption")}</Button>
                    {file.id !== pdf?.id && <Button variant="soft" disabled={disabled || !!remove} onPress={() => { resetPdfReview(); setRemove({ id: file.id, kind: "privateBiodata", source: file.source }); }}>{bt("removeAlternative")}</Button>}
                    {reviewPdf?.id === file.id && <>
                      <Txt style={ui.small}>{bt("reviewFirst")}</Txt>
                      <Button variant="outline" icon="download" disabled={disabled || !!remove} onPress={() => download(file, true)}>{bt("preview")}</Button>
                      {file.id !== pdf?.id && !file.stale && previewedId === file.id && <>
                        <Check label={bt("reviewed")} value={consent} onChange={(value: boolean) => { if (!disabled && previewedId === file.id) setConsent(value); }} />
                        <Button disabled={disabled || !!remove || !consent || previewedId !== file.id} onPress={() => selectBiodata(file)}>{bt("select")}</Button>
                      </>}
                    </>}
                  </View>)}
                </>}
                <View style={ui.divider} />
                <Button variant="outline" disabled={disabled || !!remove} onPress={chooseBiodata}>
                  {t(pdf ? "chooseReplacementBiodata" : "chooseBiodataAttachment")}
                </Button>
                {pendingPdf && (
                  <View style={{ gap: 9, borderRadius: 12, padding: 14, backgroundColor: C.soft }}>
                    <Txt style={ui.label}>{pendingPdf.name}</Txt>
                    <Txt style={ui.small}>{t(pdf ? "replaceBiodataHelp" : "attachBiodataHelp")}</Txt>
                    <Check
                      label={t("confirmBiodataVisibility")}
                      value={consent}
                      onChange={(value: boolean) => { if (!disabled) setConsent(value); }}
                    />
                    <View style={ui.wrap}>
                      <Button disabled={disabled || !!remove || !consent} onPress={attachBiodata}>
                        {t(pdf ? "replaceBiodata" : "uploadPdf")}
                      </Button>
                      <Button variant="soft" disabled={disabled} onPress={discardBiodata}>
                        {t("discardBiodataSelection")}
                      </Button>
                    </View>
                  </View>
                )}
              </>
            )}
          </View>
          {remove && (
            <View style={{ gap: 9, borderRadius: 12, padding: 14, backgroundColor: C.soft }}>
              <Txt accessibilityRole="alert" style={ui.label}>
                {remove.kind === "privateBiodata"
                  ? `${bt(remove.source === "generated" ? "generated" : "uploaded")} · ${bt("confirmRemoveAlternative")}`
                  : t(remove.kind === "photo" ? "confirmRemovePhoto" : "confirmRemoveBiodata")}
              </Txt>
              <View style={ui.wrap}>
                <Button disabled={disabled} onPress={removeFile}>
                  {t("confirmRemoveFile")}
                </Button>
                <Button variant="outline" disabled={disabled} onPress={() => setRemove(null)}>{t("cancel")}</Button>
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}
