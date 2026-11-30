import { registerRootComponent } from "expo";
import React from "react";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import App from "./src/AppShell";

function Root() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#F5F7F8" }}>
        <App />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
registerRootComponent(Root);
