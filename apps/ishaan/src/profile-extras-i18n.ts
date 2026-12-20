const messages: Record<string, readonly [string, string]> = {
  socialLinks: ["Social profiles (optional)", "सोशल प्रोफ़ाइल (वैकल्पिक)"],
  socialHelp: ["Paste the full HTTPS profile URL. Leave a field blank if you do not want to share it. Links appear on the complete published profile.", "प्रोफ़ाइल का पूरा HTTPS लिंक लिखें। जिसे साझा नहीं करना चाहते, उसे खाली छोड़ें। लिंक पूरी प्रकाशित प्रोफ़ाइल पर दिखेंगे।"],
  linkedin: ["LinkedIn", "लिंक्डइन"], instagram: ["Instagram", "इंस्टाग्राम"], facebook: ["Facebook", "फेसबुक"],
  socialInvalid: ["Use a valid HTTPS profile URL for this platform, not a username or handle.", "इस मंच की प्रोफ़ाइल का सही HTTPS लिंक लिखें, केवल उपयोगकर्ता नाम नहीं।"],
  openLink: ["Open profile", "प्रोफ़ाइल खोलें"], linkError: ["This link could not be opened. Please try again.", "यह लिंक नहीं खुल सका। कृपया फिर से कोशिश करें।"],
  parentWork: ["Parents’ work (optional)", "माता-पिता का कार्य (वैकल्पिक)"],
  parentWorkHelp: ["Share the work details your family wants to include. These details can be completed later.", "परिवार जो कार्य संबंधी जानकारी साझा करना चाहे, वही भरें। इसे बाद में भी पूरा कर सकते हैं।"],
  fatherWork: ["Father’s work", "पिता का कार्य"], motherWork: ["Mother’s work", "माता का कार्य"],
  type: ["Work type", "कार्य का प्रकार"], role: ["Role / occupation", "पद / व्यवसाय"], organization: ["Organization / business name", "संस्था / व्यवसाय का नाम"],
  roleExample: ["e.g. Teacher or business partner", "जैसे शिक्षक या व्यवसाय साझेदार"], organizationExample: ["e.g. Example School", "जैसे उदाहरण विद्यालय"],
  unanswered: ["Not filled in", "अभी नहीं भरा"], employed: ["Employed", "नौकरी"], business: ["Business", "व्यवसाय"], retired: ["Retired", "सेवानिवृत्त"], homemaker: ["Homemaker", "गृहकार्य"], notWorking: ["Not working", "अभी कार्यरत नहीं"], other: ["Other", "अन्य"], unknown: ["Unknown", "अज्ञात"],
  familyBusiness: ["Family business (optional)", "पारिवारिक व्यवसाय (वैकल्पिक)"], familyBusinessStatus: ["Does your family have a business?", "क्या आपके परिवार का व्यवसाय है?"], yes: ["Yes", "हाँ"], no: ["No", "नहीं"],
  familyBusinessName: ["Business name", "व्यवसाय का नाम"], familyBusinessDetails: ["About the business", "व्यवसाय के बारे में"],
  businessNameExample: ["e.g. Example Textiles", "जैसे उदाहरण वस्त्र व्यवसाय"], businessDetailsExample: ["e.g. Family-run wholesale textile business", "जैसे परिवार द्वारा संचालित कपड़ों का थोक व्यवसाय"],
  familyBusinessHelp: ["You may describe the type of work and the family’s involvement. Do not include income or private financial information.", "कार्य का प्रकार और परिवार की भूमिका बता सकते हैं। आय या निजी वित्तीय जानकारी न लिखें।"],
  fieldInvalid: ["Check this field.", "यह जानकारी जांचें।"],
  optionalReview: ["Optional profile details", "प्रोफ़ाइल के वैकल्पिक विवरण"],
};

export function profileExtrasTr(lang: string, key: string): string {
  return messages[key]?.[lang === "hi" ? 1 : 0] ?? key;
}

export function profileExtraFieldLabel(lang: string, path: string): string | null {
  const t = (key: string) => profileExtrasTr(lang, key);
  const parts = path.split(".");
  if (parts[0] === "socialLinks") return parts[1] && ["linkedin", "instagram", "facebook"].includes(parts[1]) ? t(parts[1]) : t("socialLinks");
  if (parts[0] === "parentWork") {
    const parent = parts[1] === "father" ? "fatherWork" : parts[1] === "mother" ? "motherWork" : "parentWork";
    return [t(parent), parts[2] && ["type", "role", "organization"].includes(parts[2]) ? t(parts[2]) : ""].filter(Boolean).join(" · ");
  }
  if (parts[0] === "familyBusiness") return t(({ status: "familyBusinessStatus", name: "familyBusinessName", details: "familyBusinessDetails" } as Record<string, string>)[parts[1]] ?? "familyBusiness");
  return null;
}
