import React, { useState } from "react";
import { Image, View } from "react-native";
import { Button, C, Field, Icon, Pill, Portrait, Txt, ui } from "./ui";
import { formatNumber } from "./display.mjs";
import { moveGalleryPhoto, normalizePhotoGallery, validatePhotoGallery } from "./gallery.mjs";

const copy: Record<string, [string, string]> = {
  title: ["Profile photos", "प्रोफ़ाइल की तस्वीरें"], personal: ["Personal photos · required", "अपनी तस्वीरें · आवश्यक"], family: ["Family / extra photos · optional", "परिवार / अतिरिक्त तस्वीरें · वैकल्पिक"],
  help: ["Add at least one photo of yourself under Personal photos before publishing. The first photo in that section is your profile portrait. Additional photos are optional. Up to 5 photos in total across both tabs; JPEG or PNG, up to 2 MB each.", "प्रकाशित करने से पहले ‘अपनी तस्वीरें’ भाग में अपनी कम से कम एक तस्वीर जोड़ें। उस भाग की पहली तस्वीर आपकी मुख्य प्रोफ़ाइल तस्वीर होगी। अतिरिक्त तस्वीरें वैकल्पिक हैं। दोनों भागों में मिलाकर अधिकतम ५ तस्वीरें; जेपीईजी या पीएनजी, प्रत्येक अधिकतम २ एमबी।"],
  familyHelp: ["Add a family photo here, or another photo of yourself. This section is optional and does not set your profile portrait.", "यहाँ परिवार की तस्वीर या अपनी एक और तस्वीर जोड़ें। यह भाग वैकल्पिक है और यहाँ की तस्वीर मुख्य प्रोफ़ाइल तस्वीर नहीं बनती।"],
  addFamily: ["Add family or personal photo", "परिवार की या अपनी तस्वीर जोड़ें"],
  pauseBeforeRemove: ["Pause the profile before removing its last personal photo.", "आखिरी अपनी तस्वीर हटाने से पहले प्रोफ़ाइल रोकें।"],
  empty: ["No photos in this section.", "इस भाग में कोई तस्वीर नहीं है।"], noPhoto: ["No profile photo", "प्रोफ़ाइल तस्वीर नहीं है"],
  add: ["Add photo", "तस्वीर जोड़ें"], caption: ["Caption (optional, up to 160 characters)", "तस्वीर का विवरण (वैकल्पिक, अधिकतम १६० अक्षर)"], captionHelp: ["Use a short description. A caption does not identify or link a person’s account.", "संक्षिप्त विवरण दें। इससे किसी व्यक्ति की पहचान सत्यापित नहीं होती और कोई खाता नहीं जुड़ता।"],
  earlier: ["Move earlier", "पहले रखें"], later: ["Move later", "बाद में रखें"], remove: ["Remove photo", "तस्वीर हटाएँ"], main: ["Profile portrait", "मुख्य तस्वीर"], photo: ["Photo", "तस्वीर"], saveCaption: ["Save caption", "विवरण सहेजें"], invalidCaption: ["Use a plain single-line caption of up to 160 characters.", "एक पंक्ति में सामान्य पाठ का विवरण दें, अधिकतम १६० अक्षर।"],
  media_duplicate_category: ["This photo is already in the other category. Remove that copy first if you want to change its category.", "यह तस्वीर दूसरे भाग में पहले से है। भाग बदलने के लिए पहले वह प्रति हटाएँ।"],
  invalidGallery: ["Check the selected photos. Use different valid JPEG or PNG files, no more than five in total.", "चुनी गई तस्वीरें जाँचें। अलग-अलग सही जेपीईजी या पीएनजी फ़ाइलें चुनें, कुल अधिकतम पाँच।"],
};
export const galleryTr = (lang: string, key: string) => copy[key]?.[lang === "hi" ? 1 : 0] ?? (lang === "hi" ? "तस्वीर" : "Photo");
export const galleryFieldLabel = (lang: string, path: string) => /^photoGallery(?:\.|$)/.test(path) ? galleryTr(lang, path.endsWith("caption") ? "caption" : "title") : null;

export function GalleryImage({ uri, width = 180, height = 210 }: any) {
  return <Image source={{ uri }} resizeMode="contain" style={{ width, height, maxWidth: "100%", backgroundColor: C.soft, borderRadius: 10 }} />;
}

export function ProfilePortrait({ uri, primaryDemo = false, lang = "en", width = 150, height = 180, round = false, ...rest }: any) {
  if (uri || primaryDemo === true) return <Portrait uri={uri} width={width} height={height} round={round} {...rest} />;
  return <View accessible accessibilityRole="image" accessibilityLabel={galleryTr(lang, "noPhoto")} style={{ width, height, borderRadius: round ? height / 2 : 12, backgroundColor: C.soft, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.line }}><Icon name="user" size={Math.min(width, height) * .5} color={C.muted} /></View>;
}

/** Local form editing and read-only details share the same category order and portrait rule. */
export function ProfileGallery({ profile, lang, onChange, onAdd, busy = false }: any) {
  const [category, setCategory] = useState("personal");
  const t = (key: string) => galleryTr(lang, key);
  const editable = typeof onChange === "function";
  const gallery = editable && Array.isArray(profile.photoGallery) ? profile.photoGallery : normalizePhotoGallery(profile), photos = gallery.filter((photo: any) => photo.category === category);
  const validation = validatePhotoGallery(gallery), valid = validation.valid;
  return <View style={{ gap: 14, width: "100%" }}>
    <Txt accessibilityRole="header" style={ui.h3}>{t("title")}</Txt>
    <View style={ui.wrap}>{["personal", "family"].map(value => <Pill key={value} active={value === category} onPress={() => setCategory(value)}>{t(value)} · {formatNumber(gallery.filter((p: any) => p.category === value).length, lang)}</Pill>)}</View>
    {editable && <Txt style={ui.small}>{t("help")}</Txt>}
    {editable && category === "family" && <Txt style={ui.small}>{t("familyHelp")}</Txt>}
    {!photos.length && <Txt style={ui.small}>{t("empty")}</Txt>}
    <View style={[ui.wrap, { alignItems: "flex-start", gap: 18 }]}>{photos.map((photo: any, index: number) => <View key={photo.id} style={{ gap: 10, width: "100%", maxWidth: editable ? 400 : 260, padding: 14, borderWidth: 1, borderColor: C.line, borderRadius: 12 }}>
      <View accessible accessibilityRole="image" accessibilityLabel={`${t(category)} · ${t("photo")} ${formatNumber(index + 1, lang)}${photo.caption ? ` · ${photo.caption}` : ""}`}><GalleryImage uri={photo.uri} /></View>
      {category === "personal" && index === 0 && <Txt style={ui.small}>{t("main")}</Txt>}
      {editable ? <>
        <Field label={t("caption")} value={photo.caption} maxLength={160} onChangeText={(caption: string) => { if (!busy) onChange(gallery.map((item: any) => item.id === photo.id ? { ...item, caption } : item)); }} hint={t("captionHelp")} />
        {!valid && <Txt style={{ color: C.error }}>{t(validation.errors.some((field: string) => field.endsWith("caption")) ? "invalidCaption" : "invalidGallery")}</Txt>}
        <View style={ui.wrap}><Button variant="outline" disabled={busy || !valid || index === 0} onPress={() => onChange(moveGalleryPhoto(gallery, photo.id, "earlier"))}>{t("earlier")}</Button><Button variant="outline" disabled={busy || !valid || index === photos.length - 1} onPress={() => onChange(moveGalleryPhoto(gallery, photo.id, "later"))}>{t("later")}</Button><Button variant="soft" disabled={busy} onPress={() => onChange(gallery.filter((item: any) => item.id !== photo.id))}>{t("remove")}</Button></View>
      </> : !!photo.caption && <Txt>{photo.caption}</Txt>}
    </View>)}</View>
    {onAdd && <Button variant="outline" disabled={busy || gallery.length >= 5} onPress={() => onAdd(category)}>{category === "family" ? t("addFamily") : `${t("add")} · ${t(category)}`}</Button>}
  </View>;
}
