import React from "react";
import { View } from "react-native";
import { Txt, ui, C } from "./ui";
import { displayText, formatNumber } from "./display.mjs";

export function InterestGroupHeader({ group, lang }: any) {
  return <View style={{ gap: 5, paddingBottom: 12, borderBottomWidth: 1, borderColor: C.line }}>
    <Txt accessibilityRole="header" style={ui.h2}>
      {displayText(group.primaryName, lang)}
      {!group.representedCandidateId && ` ↔ ${displayText(group.secondaryName, lang)}`}
    </Txt>
    <Txt style={ui.small}>
      {group.representedCandidateId
        ? `${lang === "hi" ? "इनके लिए" : "For"} ${displayText(group.secondaryName, lang)} · `
        : ""}
      {group.primaryId} ↔ {group.secondaryId}
    </Txt>
    <Txt style={ui.small}>
      {formatNumber(group.pings.length, lang)} {lang === "hi" ? "रुचि संदेश" : "interest messages"}
    </Txt>
  </View>;
}

export function InterestDirection({ direction, lang }: any) {
  const labels: Record<string, [string, string]> = {
    outgoing: ["Sent by your side", "आपकी ओर से भेजा गया"],
    incoming: ["Received by your side", "आपकी ओर प्राप्त हुआ"],
    exchange: ["Family exchange", "परिवारों के बीच संवाद"],
  };
  return <Txt style={[ui.small, { color: C.accent, fontWeight: "600" }]}>
    {(labels[direction] ?? labels.exchange)[lang === "hi" ? 1 : 0]}
  </Txt>;
}

export function InterestPrivacyHelp({ lang }: any) {
  return <View style={{ gap: 7 }}>
    <Txt style={ui.body}>{lang === "hi"
      ? "प्रत्येक उम्मीदवार जोड़ी में हर ओर से कुल तीन तय रुचि संदेश भेजे जा सकते हैं। यह सीमा उम्मीदवार और उनके स्वीकृत प्रतिनिधियों की साझा सीमा है। दोनों ओर से रुचि होने पर छोटे लिखित संदेश भी भेज सकते हैं।"
      : "Each candidate pair has a limit of three template pings per side, shared by that candidate and their approved representatives. Short text replies become available after mutual interest."}</Txt>
    <Txt style={ui.small}>{lang === "hi"
      ? "रुचि संदेश सार्वजनिक नहीं हैं। हर संदेश केवल उसके नीचे दिए गए दर्शकों को दिखता है। उम्मीदवारों के निजी संदेश माता-पिता या रिश्तेदार नहीं देख सकते।"
      : "Interests are not public. Each message is visible only to the people listed in its audience. Parents and relatives cannot see candidate-private exchanges."}</Txt>
  </View>;
}
