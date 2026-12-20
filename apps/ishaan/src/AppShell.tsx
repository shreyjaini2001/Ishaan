import React, { useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import DemoApp from "./App";
import ConnectedApp from "./ConnectedApp";
import { Brand, Button, C, Field, Select, Txt, ui } from "./ui";
import { createApiClient } from "./api-client.mjs";
import {
  createConnectedSession,
  resolveDevelopmentEndpoint,
} from "./connected-session.mjs";

const LANGUAGE_KEY = "ishaan-connected-language-v1";
export default function AppShell() {
  const [screen, setScreen] = useState("demo");
  const [lang, setLang] = useState("en");
  const [endpoint, setEndpoint] = useState("http://127.0.0.1:8787");
  const [error, setError] = useState(false);
  const [session, setSession] = useState<any>(null);
  const hi = lang === "hi";
  // A hosted page cannot reach this development server through its origin policy.
  const localBrowser =
    Platform.OS !== "web" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(globalThis.location?.hostname);
  useEffect(() => () => session?.dispose(), [session]);
  const language = (value: string) => {
    setLang(value === "hi" ? "hi" : "en");
    // Only the interface preference is durable. Identity and content stay in memory.
    void AsyncStorage.setItem(LANGUAGE_KEY, value === "hi" ? "hi" : "en").catch(
      () => {},
    );
  };
  const enter = async (demoLanguage: string) => {
    setLang(demoLanguage);
    setScreen("connect");
    setError(false);
    try {
      const stored = await AsyncStorage.getItem(LANGUAGE_KEY);
      if (stored === "hi" || stored === "en") setLang(stored);
    } catch {
      /* An unavailable preference store does not block sign-in. */
    }
  };
  const start = () => {
    try {
      const baseUrl = resolveDevelopmentEndpoint(endpoint);
      const next = createConnectedSession({
        client: createApiClient({ baseUrl }),
      });
      setSession(next);
      setScreen("connected");
      setError(false);
    } catch {
      setError(true);
    }
  };
  const exit = async () => {
    await session?.logout();
    session?.dispose();
    setSession(null);
    setScreen("connect");
  };
  if (screen === "demo") return <DemoApp onConnect={enter} />;
  if (screen === "connected" && session)
    return (
      <ConnectedApp
        session={session}
        lang={lang}
        onLanguage={language}
        onExit={exit}
      />
    );
  return (
    <ScrollView
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 24, flexGrow: 1 }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 680,
          alignSelf: "center",
          gap: 22,
          paddingVertical: 30,
        }}
      >
        <Brand lang={lang} />
        <Select
          label={hi ? "भाषा" : "Language"}
          value={lang}
          options={[
            { value: "en", label: "English" },
            { value: "hi", label: "हिन्दी" },
          ]}
          onChange={language}
        />
        <Txt style={ui.title}>
          {hi ? "सहेजे गए खातों के साथ जाँचें" : "Try connected accounts"}
        </Txt>
        <Txt style={ui.body}>
          {hi
            ? "यह स्थानीय विकास सेवा है। केवल काल्पनिक जानकारी इस्तेमाल करें। रिकॉर्ड आपके कंप्यूटर की सेवा में सहेजे जाते हैं। सत्यापन कोड स्क्रीन पर दिखता है; SMS नहीं भेजा जाता।"
            : "This is a local development service. Use fictional information only. Records are saved by the service on your computer. Verification codes appear on screen; no SMS is sent."}
        </Txt>
        <View style={[ui.card, { gap: 18 }]}>
          {localBrowser ? (
            <>
              <Field
                label={hi ? "स्थानीय सेवा का पता" : "Local service address"}
                value={endpoint}
                autoCapitalize="none"
                onChangeText={setEndpoint}
              />
              <Txt style={ui.small}>
                {hi
                  ? "सेवा शुरू करने के लिए apps/ishaan में npm run server:dev चलाएँ। फिर आगे बढ़ें।"
                  : "Start npm run server:dev in apps/ishaan, then continue."}
              </Txt>
              {error && (
                <Txt accessibilityRole="alert" style={{ color: C.error }}>
                  {hi
                    ? "localhost या 127.0.0.1 का HTTP पता दर्ज करें, जैसे http://127.0.0.1:8787।"
                    : "Use a loopback HTTP address such as http://127.0.0.1:8787, without a path or credentials."}
                </Txt>
              )}
              <Button onPress={start}>{hi ? "आगे बढ़ें" : "Continue"}</Button>
            </>
          ) : (
            <Txt style={ui.body}>
              {hi
                ? "कनेक्टेड मोड अभी स्थानीय वेबसाइट या सिम्युलेटर पर उपलब्ध है। इस प्रकाशित डेमो में दूरस्थ सेवा और वास्तविक SMS अभी जुड़े नहीं हैं। स्थानीय जाँच के लिए README देखें।"
                : "Connected mode currently runs on the local website or a simulator. This hosted demo is not connected to a remote service or real SMS. Follow the README for local review."}
            </Txt>
          )}
        </View>
        <Button variant="outline" onPress={() => setScreen("demo")}>
          {hi ? "डेमो पर लौटें" : "Back to demo"}
        </Button>
      </View>
    </ScrollView>
  );
}
