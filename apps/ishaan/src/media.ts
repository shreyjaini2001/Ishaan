import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { exampleBiodata } from "./biodata.mjs";

export async function pickBiodata() {
  const result = await DocumentPicker.getDocumentAsync({
    type: "application/pdf",
    copyToCacheDirectory: true,
    base64: true,
  });
  if (result.canceled) return null;
  const item = result.assets[0];
  if (
    (item.size ?? 0) > 3 * 1024 * 1024 ||
    !item.name.toLowerCase().endsWith(".pdf")
  )
    throw new Error("fileError");
  let data: string;
  if (Platform.OS === "web") {
    if (item.uri.startsWith("data:")) data = item.uri;
    else if (item.base64)
      data = item.base64.startsWith("data:")
        ? item.base64
        : `data:application/pdf;base64,${item.base64}`;
    else {
      const blob = await (await fetch(item.uri)).blob();
      data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
  } else
    data = `data:application/pdf;base64,${await FileSystem.readAsStringAsync(item.uri, { encoding: FileSystem.EncodingType.Base64 })}`;
  // A PDF must have a PDF signature, not just a renamed file extension.
  const encoded = data.split(",")[1] ?? "";
  const actualBytes =
    Math.floor((encoded.length * 3) / 4) -
    (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  if (!encoded.startsWith("JVBERi0") || actualBytes > 3 * 1024 * 1024)
    throw new Error("fileError");
  return {
    name: item.name,
    data,
    size: item.size,
    uploadedAt: new Date().toISOString(),
  };
}
export async function pickPhotos() {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: 4,
    base64: true,
    quality: 0.65,
  });
  if (result.canceled) return [];
  return result.assets.map((asset) => {
    if (!asset.base64 || asset.base64.length > 2_000_000)
      throw new Error("fileError");
    return `data:image/jpeg;base64,${asset.base64}`;
  });
}
export async function downloadBiodata(profile: any) {
  const fileName = `${profile.id}-biodata.pdf`;
  if (Platform.OS === "web") {
    const blob = profile.biodata
      ? await (await fetch(profile.biodata.data)).blob()
      : new Blob([exampleBiodata(profile)], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  } else {
    const path = `${FileSystem.cacheDirectory}${fileName}`;
    if (profile.biodata)
      await FileSystem.writeAsStringAsync(
        path,
        profile.biodata.data.split(",")[1],
        { encoding: FileSystem.EncodingType.Base64 },
      );
    else await FileSystem.writeAsStringAsync(path, exampleBiodata(profile));
    if (await Sharing.isAvailableAsync())
      await Sharing.shareAsync(path, {
        mimeType: "application/pdf",
        UTI: "com.adobe.pdf",
      });
    else throw new Error("fileError");
  }
}
