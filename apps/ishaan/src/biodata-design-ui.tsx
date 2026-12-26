import React from "react";
import { Pressable, View } from "react-native";
import type { Language } from "./i18n";
import { biodataDesignTr } from "./biodata-design-i18n";
import { C, Txt, ui } from "./ui";

export type BiodataTemplate = "classic" | "modern";

export function BiodataDesignChoices({ lang, value, disabled, onChange }: {
  lang: Language;
  value: BiodataTemplate;
  disabled: boolean;
  onChange(value: BiodataTemplate): void;
}) {
  const t = (key: string) => biodataDesignTr(lang, key);
  return <View style={ui.wrap}>
    {(["classic", "modern"] as const).map(template => <Pressable
      key={template}
      accessibilityRole="radio"
      accessibilityLabel={`${t(template)}. ${t(`${template}Description`)}`}
      accessibilityState={{ checked: value === template, disabled }}
      disabled={disabled}
      onPress={() => onChange(template)}
      style={{ width: 228, maxWidth: "100%", gap: 10, padding: 14, borderWidth: 2, borderColor: value === template ? C.accent : C.line, borderRadius: 12, backgroundColor: C.white, opacity: disabled ? 0.65 : 1 }}
    >
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 112, gap: 9, padding: 12, backgroundColor: template === "classic" ? "#FFF9EE" : "#F1F6F5", borderWidth: template === "classic" ? 2 : 0, borderColor: C.gold }}>
        <View style={{ height: template === "classic" ? 12 : 22, width: template === "classic" ? "65%" : "100%", backgroundColor: template === "classic" ? C.gold : C.ink, alignSelf: template === "classic" ? "center" : "flex-start" }} />
        {["85%", "65%", "90%", "55%"].map((width, index) => <View key={index} style={{ height: 5, width: width as `${number}%`, backgroundColor: C.muted, opacity: 0.25 }} />)}
      </View>
      <Txt style={ui.h3}>{t(template)}</Txt>
      <Txt style={ui.small}>{t(`${template}Description`)}</Txt>
      <Txt style={ui.small}>{t("designSample")}</Txt>
    </Pressable>)}
  </View>;
}
