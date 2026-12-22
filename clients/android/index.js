import React, { useEffect, useRef, useState } from "react";
import { registerRootComponent } from "expo";
import { ActivityIndicator, BackHandler, Pressable, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { START, isKanUrl } from "./policy";

const source = { uri: START };

function Till() {
  const web = useRef(null);
  const back = useRef(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!web.current || !back.current) return false;
      web.current.goBack();
      return true;
    });
    return () => subscription.remove();
  }, []);

  function blocked() {
    setNotice("This link opens outside Kan. Use your browser for external sites.");
  }

  return (
    <SafeAreaView style={styles.frame}>
      <StatusBar barStyle="light-content" />
      {notice ? <Pressable accessibilityRole="button" onPress={() => setNotice("")} style={styles.notice}>
        <Text style={styles.light}>{notice}  Dismiss</Text>
      </Pressable> : null}
      {error ? (
        <View style={styles.center}>
          <Text accessibilityRole="header" style={styles.title}>Reopen your till</Text>
          <Text style={styles.copy}>Connect to the internet for the first setup. If the till closed during checkout, check Sales before recording the sale again.</Text>
          <Text style={styles.copy}>Keep the app installed. Clearing app storage removes unsynced sales.</Text>
          <Pressable accessibilityRole="button" style={styles.retry} onPress={() => {
            back.current = false;
            setAttempt(n => n + 1);
            setError(false);
          }}><Text style={styles.label}>Try again</Text></Pressable>
        </View>
      ) : (
        <WebView key={attempt} ref={web} source={source}
          // Apply the same URL check before either platform can open external links.
          limitsNavigationsToAppBoundDomains
          allowsBackForwardNavigationGestures
          onContentProcessDidTerminate={() => setError(true)}
          originWhitelist={["*"]}
          onShouldStartLoadWithRequest={request => {
            if (isKanUrl(request.url)) return true;
            blocked();
            return false;
          }}
          onOpenWindow={blocked}
          onNavigationStateChange={state => { back.current = state.canGoBack; }}
          onError={() => setError(true)}
          onRenderProcessGone={() => setError(true)}
          startInLoadingState
          renderLoading={() => <View style={[StyleSheet.absoluteFill, styles.center]}>
            <ActivityIndicator color="#070D35" size="large" />
            <Text style={styles.copy}>Opening Kan…</Text>
          </View>}
          domStorageEnabled cacheEnabled
          mixedContentMode="never"
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          thirdPartyCookiesEnabled={false}
          javaScriptCanOpenWindowsAutomatically={false}
          geolocationEnabled={false}
          webviewDebuggingEnabled={false}
        />
      )}
    </SafeAreaView>
  );
}

function App() {
  return <SafeAreaProvider><Till /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: "#070D35" },
  center: { flex: 1, backgroundColor: "#FAFAFF", justifyContent: "center", padding: 24, gap: 16 },
  title: { fontSize: 26, fontWeight: "700", color: "#070D35" },
  copy: { fontSize: 16, lineHeight: 24, color: "#070D35" },
  retry: { backgroundColor: "#42DFD1", borderRadius: 12, padding: 16, alignItems: "center" },
  label: { fontSize: 16, fontWeight: "700", color: "#070D35" },
  notice: { minHeight: 48, padding: 12 },
  light: { color: "white", fontSize: 15 },
});

registerRootComponent(App);
