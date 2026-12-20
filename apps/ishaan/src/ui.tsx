import React from "react";
import {
  View,
  Text,
  Pressable,
  TextInput,
  StyleSheet,
  Platform,
  Image,
  ScrollView,
  Modal,
  useWindowDimensions,
} from "react-native";
import Svg, { Path, Circle, Rect, Ellipse, Line, G } from "react-native-svg";

export const C = {
  ink: "#213D3C",
  muted: "#6E7C7D",
  accent: "#B9523E",
  accentLight: "#FAEDE7",
  bg: "#F5F7F8",
  white: "#FFFFFF",
  line: "#E4EAEA",
  soft: "#E9F1EE",
  gold: "#B58B49",
  error: "#B44242",
};
export const ui = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  card: {
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 18,
    padding: 24,
  },
  title: { fontSize: 32, lineHeight: 40, fontWeight: "600", color: C.ink },
  body: { fontSize: 16, lineHeight: 25, color: C.muted },
  label: { fontSize: 14, lineHeight: 21, color: C.muted, fontWeight: "500" },
  input: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    color: C.ink,
    backgroundColor: C.white,
    minHeight: 48,
  },
  h2: { fontSize: 22, fontWeight: "600", color: C.ink, lineHeight: 30 },
  h3: { fontSize: 18, fontWeight: "600", color: C.ink, lineHeight: 26 },
  small: { fontSize: 13, lineHeight: 19, color: C.muted },
  divider: { height: 1, backgroundColor: C.line, marginVertical: 20 },
});
export function Txt({ children, style, ...props }: any) {
  return (
    <Text
      {...props}
      style={[
        {
          fontFamily:
            Platform.OS === "web"
              ? "Inter, Noto Sans Devanagari, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
              : undefined,
          color: C.ink,
          fontSize: 16,
          lineHeight: 24,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Icon({
  name,
  size = 22,
  color = C.ink,
  filled = false,
}: {
  name: string;
  size?: number;
  color?: string;
  filled?: boolean;
}) {
  const paths: Record<string, string> = {
    search: "M21 21l-5.2-5.2M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0",
    heart:
      "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8",
    bookmark: "M6 3h12v18l-6-4-6 4V3Z",
    family: "M12 8V4m0 4H5v6m7-6h7v6M2 15h6v6H2zM16 15h6v6h-6zM9 1h6v6H9z",
    user: "M20 21v-2a6 6 0 0 0-6-6h-4a6 6 0 0 0-6 6v2M16 5a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
    message: "M21 11a9 9 0 0 1-9 9H4l-3 2V11a10 10 0 0 1 20 0Z",
    settings:
      "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M3 4l3 3M18 18l3 3M3 21l3-3M18 7l3-3M12 1v4M12 19v4M1 12h4M19 12h4",
    chevron: "m8 4 8 8-8 8",
    down: "m6 9 6 6 6-6",
    close: "m6 6 12 12M6 18 18 6",
    plus: "M12 5v14M5 12h14",
    check: "m4 12 5 5L20 6",
    location:
      "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    work: "M3 7h18v14H3V7ZM8 7V3h8v4M3 12h18M10 12v3h4v-3",
    download: "M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5",
    globe:
      "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18",
    spark: "m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2Z",
    shield: "M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6l-9-4Z",
    phone: "M5 3h4l2 5-3 2c2 3 3 4 6 6l2-3 5 2v4c-1 6-22-12-16-16Z",
    filter: "M3 5h18M6 12h12M9 19h6",
    file: "M5 2h9l5 5v15H5V2Zm9 0v6h5M8 12h8M8 16h8",
    switch: "M4 7h16l-4-4M20 17H4l4 4",
    bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  };
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? color : "none"}
    >
      <Path
        d={paths[name] ?? paths.user}
        stroke={color}
        strokeWidth={1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
export function Brand({ small = false, lang = "en" }: { small?: boolean; lang?: string }) {
  return (
    <View style={ui.row}>
      <Svg width={small ? 32 : 40} height={small ? 32 : 40} viewBox="0 0 40 40">
        <Path
          d="M20 6C3 1 1 24 15 26M20 6c17-5 19 18 5 20M15 26c-6 10 16 13 10 0M15 26l5-12 5 12"
          stroke={C.accent}
          strokeWidth={2.4}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
      <Txt
        style={{
          fontSize: small ? 27 : 32,
          lineHeight: small ? 38 : 44,
          fontWeight: "600",
          letterSpacing: lang === "hi" ? 0 : -1.2,
        }}
      >
        {lang === "hi" ? "ईशान" : "ishaan"}<Txt style={{ color: C.accent, fontSize: small ? 27 : 32, lineHeight: small ? 38 : 44 }}>.</Txt>
      </Txt>
    </View>
  );
}
export function Button({
  children,
  onPress,
  variant = "primary",
  icon,
  disabled = false,
  style,
  testID,
}: any) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, hovered }: any) => [
        {
          minHeight: 46,
          paddingHorizontal: 18,
          paddingVertical: 11,
          borderRadius: 10,
          flexDirection: "row",
          gap: 9,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor:
            variant === "primary"
              ? C.accent
              : variant === "soft"
                ? C.accentLight
                : variant === "dark"
                  ? C.ink
                  : C.white,
          borderWidth: variant === "outline" ? 1 : 0,
          borderColor: C.line,
          opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
        },
        hovered && !disabled
          ? {
              backgroundColor:
                variant === "primary"
                  ? "#A74735"
                  : variant === "dark"
                    ? "#2D5150"
                    : "#F2F5F4",
            }
          : {},
        style,
      ]}
    >
      {icon && (
        <Icon
          name={icon}
          size={18}
          color={["primary", "dark"].includes(variant) ? C.white : C.accent}
        />
      )}
      <Txt
        style={{
          color: ["primary", "dark"].includes(variant)
            ? C.white
            : variant === "soft"
              ? C.accent
              : C.ink,
          fontSize: 15,
          fontWeight: "600",
          textAlign: "center",
        }}
      >
        {children}
      </Txt>
    </Pressable>
  );
}
export function IconButton({
  name,
  onPress,
  label,
  active = false,
  style,
}: any) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ hovered }: any) => [
        {
          width: 42,
          height: 42,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: active
            ? C.accentLight
            : hovered
              ? C.soft
              : "transparent",
        },
        style,
      ]}
    >
      <Icon
        name={name}
        color={active ? C.accent : C.muted}
        filled={active && name === "bookmark"}
      />
    </Pressable>
  );
}
export function Pill({ children, active = false, onPress, icon }: any) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={onPress ? { selected: active } : undefined}
      onPress={onPress}
      style={{
        borderWidth: 1,
        borderColor: active ? "#DBB3A7" : C.line,
        backgroundColor: active ? C.accentLight : C.white,
        borderRadius: 30,
        paddingVertical: 8,
        paddingHorizontal: 13,
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
      }}
    >
      {icon && (
        <Icon name={icon} size={15} color={active ? C.accent : C.muted} />
      )}
      <Txt
        style={{
          fontSize: 14,
          color: active ? C.accent : C.ink,
          fontWeight: active ? "600" : "400",
        }}
      >
        {children}
      </Txt>
    </Pressable>
  );
}
export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline = false,
  error,
  testID,
  style,
  maxLength,
  hint,
}: any) {
  return (
    <View style={[{ gap: 7 }, style]}>
      <Txt style={ui.label}>{label}</Txt>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value ?? ""}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#97A2A0"
        keyboardType={keyboardType}
        maxLength={maxLength}
        autoCapitalize={keyboardType === "email-address" ? "none" : "sentences"}
        autoCorrect={keyboardType === "email-address" ? false : undefined}
        multiline={multiline}
        style={[
          ui.input,
          multiline ? { minHeight: 100, textAlignVertical: "top" } : {},
          error ? { borderColor: C.error } : {},
        ]}
      />
      {hint && <Txt style={ui.small}>{hint}</Txt>}
    </View>
  );
}
export function Select({
  label,
  value,
  options,
  onChange,
  placeholder,
  style,
}: any) {
  const [open, setOpen] = React.useState(false);
  return (
    <View style={style}>
      {label && <Txt style={[ui.label, { marginBottom: 7 }]}>{label}</Txt>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label ?? ""}: ${options.find((o: any) => o.value === value)?.label ?? placeholder ?? value}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={[ui.input, ui.row, { justifyContent: "space-between" }]}
      >
        <Txt style={{ fontSize: 15, flex: 1 }}>
          {options.find((o: any) => o.value === value)?.label ??
            placeholder ??
            value}
        </Txt>
        <Icon name="down" size={16} />
      </Pressable>
      <Sheet
        visible={open}
        title={label ?? "Select"}
        onClose={() => setOpen(false)}
        narrow
      >
        <View style={{ gap: 6 }}>
          {options.map((option: any) => (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected: option.value === value }}
              onPress={() => {
                onChange(option.value);
                setOpen(false);
              }}
              style={{
                padding: 14,
                borderRadius: 9,
                backgroundColor:
                  option.value === value ? C.soft : "transparent",
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              <Txt>{option.label}</Txt>
              {option.value === value && <Icon name="check" size={18} />}
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}
export function Sheet({
  visible,
  onClose,
  title,
  children,
  narrow = false,
  footer,
}: any) {
  const { width, height } = useWindowDimensions();
  return (
    <Modal
      visible={!!visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(20,41,40,.42)",
          justifyContent: "center",
          alignItems: "center",
          padding: width > 600 ? 30 : 12,
        }}
      >
        <View
          style={{
            backgroundColor: C.white,
            borderRadius: 20,
            width: "100%",
            maxWidth: narrow ? 540 : 900,
            maxHeight: height - 40,
            overflow: "hidden",
          }}
        >
          <View
            style={[
              ui.row,
              {
                paddingHorizontal: 24,
                paddingVertical: 16,
                borderBottomWidth: 1,
                borderColor: C.line,
                justifyContent: "space-between",
              },
            ]}
          >
            <Txt accessibilityRole="header" style={[ui.h2, { flex: 1 }]}>
              {title}
            </Txt>
            <IconButton
              name="close"
              label="Close / बंद करें"
              onPress={onClose}
            />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 24, gap: 20 }}
          >
            {children}
          </ScrollView>
          {footer && (
            <View
              style={{ padding: 20, borderTopWidth: 1, borderColor: C.line }}
            >
              {footer}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
export function Portrait({
  variant = 0,
  width = 150,
  height = 180,
  uri,
  round = false,
}: any) {
  const palettes = [
    ["#D8E7E1", "#657E78", "#D9A181"],
    ["#EDD9D0", "#AB6559", "#B87D5D"],
    ["#DDE4ED", "#597494", "#CA9472"],
    ["#E6DED0", "#9A7A59", "#BC876B"],
    ["#DCDDEA", "#77749B", "#D8A383"],
    ["#DBE6DD", "#6A8874", "#AE7958"],
  ];
  const [bg, shirt, skin] = palettes[variant % palettes.length],
    female = [1, 2, 3, 4].includes(variant % 6);
  return (
    <View
      style={{
        width,
        height,
        borderRadius: round ? height / 2 : 12,
        overflow: "hidden",
        backgroundColor: bg,
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: "100%", height: "100%" }}
          resizeMode="cover"
        />
      ) : (
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 180 220"
          preserveAspectRatio="xMidYMid slice"
        >
          <Rect width="180" height="220" fill={bg} />
          <Circle cx="145" cy="28" r="54" fill="white" opacity=".25" />
          <Path d="M0 185Q80 145 180 181V220H0Z" fill="white" opacity=".22" />
          {female && (
            <Path
              d="M48 113V76Q46 20 91 23Q138 22 138 80V144H45Z"
              fill="#3D322E"
            />
          )}
          <Path d="M26 220v-28q3-43 64-43t64 43v28" fill={shirt} />
          <Path d="M77 130h26v27q-12 15-26 0Z" fill={skin} />
          <Ellipse cx="90" cy="90" rx="35" ry="48" fill={skin} />
          <Path
            d={
              female
                ? "M52 83Q47 24 91 31Q128 30 131 77Q99 60 83 47Q77 72 52 83Z"
                : "M54 75Q44 24 92 32Q132 21 127 78L116 65Q84 70 70 55Z"
            }
            fill="#3D322E"
          />
          <Path
            d="M68 91h8m28 0h8"
            stroke="#483329"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <Path
            d="M89 94l-3 14h7"
            stroke="#9B624B"
            strokeWidth="1.4"
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M79 119q12 8 23-1"
            stroke="#884E43"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
          {female && (
            <>
              <Circle cx="55" cy="108" r="3" fill="#EBD8A8" />
              <Circle cx="125" cy="108" r="3" fill="#EBD8A8" />
            </>
          )}
          <Path
            d="M64 156l26 24 27-24"
            stroke="white"
            strokeOpacity=".45"
            strokeWidth="2"
            fill="none"
          />
        </Svg>
      )}
    </View>
  );
}
export function Empty({ icon, title, body, children }: any) {
  return (
    <View
      style={{
        alignItems: "center",
        padding: 44,
        gap: 14,
        backgroundColor: C.white,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: C.line,
      }}
    >
      <View style={{ padding: 18, backgroundColor: C.soft, borderRadius: 50 }}>
        <Icon name={icon} size={30} />
      </View>
      <Txt style={[ui.h2, { textAlign: "center" }]}>{title}</Txt>
      <Txt style={[ui.body, { textAlign: "center", maxWidth: 440 }]}>
        {body}
      </Txt>
      {children}
    </View>
  );
}
export function Check({ label, value, onChange }: any) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[ui.row, { paddingVertical: 8 }]}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: value ? C.ink : C.line,
          backgroundColor: value ? C.ink : C.white,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {value && <Icon name="check" size={16} color="white" />}
      </View>
      <Txt style={{ fontSize: 14, flex: 1 }}>{label}</Txt>
    </Pressable>
  );
}
