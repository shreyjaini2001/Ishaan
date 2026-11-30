import { tr, Language } from "./i18n";

const text: Record<string, readonly [string, string]> = {
  connectedTitle: [
    "Connected development workspace",
    "सर्वर से जुड़ा विकास कार्यक्षेत्र",
  ],
  connectedHelp: [
    "Fictional information only. Changes are saved to the local development server. Verification is simulated; no SMS or external messages are sent.",
    "केवल काल्पनिक जानकारी इस्तेमाल करें। बदलाव स्थानीय विकास सर्वर पर सहेजे जाते हैं। सत्यापन डेमो है; SMS या बाहरी संदेश नहीं भेजे जाते।",
  ],
  serviceFormHelp: [
    "Use fictional information. This service saves reviewed fields and an illustrated portrait. Photo/PDF uploads, extraction, and live verification are not connected.",
    "काल्पनिक जानकारी इस्तेमाल करें। यह सेवा समीक्षा की गई जानकारी और डेमो चित्र सहेजती है। तस्वीर/PDF अपलोड, जानकारी निकालना और वास्तविक सत्यापन अभी उपलब्ध नहीं हैं।",
  ],
  serviceIdentityHelp: [
    "The candidate signs in separately before a profile is created. Published contacts below are separate from that sign-in and do not grant account access.",
    "प्रोफ़ाइल बनाने से पहले उम्मीदवार अलग से साइन इन करते हैं। नीचे के प्रकाशित संपर्क साइन-इन से अलग हैं और खाते की अनुमति नहीं देते।",
  ],
  serviceDraftSaved: [
    "Draft kept in this session. Closing or signing out clears it.",
    "ड्राफ़्ट इस सत्र में रखा गया। बंद करने या साइन आउट करने पर हट जाएगा।",
  ],
  keepDraft: ["Keep draft for this session", "इस सत्र में ड्राफ़्ट रखें"],
  savePaused: ["Save as a paused profile", "रुकी हुई प्रोफ़ाइल सहेजें"],
  saveChanges: ["Save changes", "बदलाव सहेजें"],
  working: ["Please wait…", "कृपया प्रतीक्षा करें…"],
  retry: ["Try again", "फिर कोशिश करें"],
  refresh: ["Refresh", "ताज़ा करें"],
  signIn: ["Candidate or family sign-in", "उम्मीदवार या परिवार का साइन-इन"],
  signInHelp: [
    "Sign in as the person using the app. A parent uses their own account and requests candidate approval to help.",
    "ऐप चलाने वाले व्यक्ति के रूप में साइन इन करें। अभिभावक अपने खाते से उम्मीदवार की सहायता की अनुमति मांगते हैं।",
  ],
  accountName: ["Your name", "आपका नाम"],
  countryPhone: ["Your mobile with country code", "देश कोड सहित आपका मोबाइल"],
  requestCode: ["Request development code", "विकास कोड प्राप्त करें"],
  developmentCode: ["Development code (no SMS)", "विकास कोड (SMS नहीं)"],
  codeShown: [
    "Enter this displayed code. It expires after five minutes. This does not verify real phone ownership.",
    "यह दिखाया गया कोड दर्ज करें। यह पांच मिनट में समाप्त होता है। इससे वास्तविक मोबाइल स्वामित्व सत्यापित नहीं होता।",
  ],
  finishSignIn: ["Sign in with development code", "विकास कोड से साइन इन करें"],
  codeLabel: ["Enter code", "कोड दर्ज करें"],
  changePhone: ["Use another phone", "दूसरा मोबाइल इस्तेमाल करें"],
  signedInAs: ["Signed in as", "इस नाम से साइन इन हैं"],
  signOut: ["Sign out / change member", "साइन आउट / सदस्य बदलें"],
  signOutHelp: [
    "Changing members requires a fresh sign-in. Unsaved drafts and private views are cleared.",
    "सदस्य बदलने के लिए दोबारा साइन इन करना होगा। बिना सहेजे ड्राफ़्ट और निजी जानकारी हट जाएगी।",
  ],
  exitConnected: ["Leave connected workspace", "जुड़ा कार्यक्षेत्र छोड़ें"],
  prepareDraft: [
    "Prepare a candidate draft",
    "उम्मीदवार का ड्राफ़्ट तैयार करें",
  ],
  draftBeforeSignIn: [
    "A parent can help prepare these fields. The candidate must then sign in to own and save this profile.",
    "अभिभावक यह जानकारी तैयार कर सकते हैं। इसके बाद उम्मीदवार अपने खाते में साइन इन करके प्रोफ़ाइल सहेजेंगे।",
  ],
  continueCandidateSignIn: [
    "Continue to candidate sign-in",
    "उम्मीदवार के साइन-इन पर जाएं",
  ],
  draftReady: [
    "Draft ready. The candidate can now sign in, review it, and save it.",
    "ड्राफ़्ट तैयार है। उम्मीदवार अब साइन इन करके समीक्षा और सहेज सकते हैं।",
  ],
  reviewDraft: ["Review prepared draft", "तैयार ड्राफ़्ट की समीक्षा करें"],
  setupTitle: [
    "Start with a candidate or an approved family link",
    "उम्मीदवार या अनुमोदित पारिवारिक संबंध से शुरू करें",
  ],
  setupHelp: [
    "Create your own candidate profile, or request access to an existing candidate using their Ishaan ID. Browsing opens after either step is approved.",
    "अपनी उम्मीदवार प्रोफ़ाइल बनाएं या मौजूदा उम्मीदवार की ईशान ID से अनुमति मांगें। इनमें से एक चरण पूरा होने पर प्रोफ़ाइल देख सकेंगे।",
  ],
  requestFamily: ["Request a family link", "पारिवारिक संबंध का अनुरोध करें"],
  candidateId: ["Candidate’s Ishaan ID", "उम्मीदवार की ईशान ID"],
  requestedLevel: ["Requested access", "मांगी गई अनुमति"],
  preciseRelation: [
    "Specific relationship (for other relatives)",
    "सटीक रिश्ता (अन्य रिश्तेदारों के लिए)",
  ],
  permissionPending: [
    "Only the candidate can approve this relationship and access.",
    "केवल उम्मीदवार इस रिश्ते और अनुमति को मंजूर कर सकते हैं।",
  ],
  apiSearchHelp: [
    "Search names, Ishaan IDs or historical references. Use filters for age, work and family. Live AI is not connected.",
    "नाम, ईशान ID या पुराने संदर्भ खोजें। उम्र, कार्य और परिवार के लिए फ़िल्टर लगाएं। लाइव AI अभी उपलब्ध नहीं है।",
  ],
  apiSearch: ["Name or biodata ID", "नाम या बायोडाटा ID"],
  previousPage: ["Previous page", "पिछला पृष्ठ"],
  nextPage: ["Next page", "अगला पृष्ठ"],
  pageOf: ["Showing", "दिखाए जा रहे हैं"],
  ownAndManaged: [
    "Your candidate & approved family profiles",
    "आपकी उम्मीदवार और अनुमोदित पारिवारिक प्रोफ़ाइल",
  ],
  noOwnProfile: [
    "You do not have a candidate profile yet.",
    "आपकी उम्मीदवार प्रोफ़ाइल अभी नहीं है।",
  ],
  pausedCreated: [
    "Profile saved as paused. Review it before publishing or approving a helper.",
    "प्रोफ़ाइल रुकी हुई स्थिति में सहेजी गई। प्रकाशन या सहायक की मंजूरी से पहले समीक्षा करें।",
  ],
  publishProfile: ["Publish profile", "प्रोफ़ाइल प्रकाशित करें"],
  published: ["Profile published.", "प्रोफ़ाइल प्रकाशित हो गई।"],
  changesSaved: [
    "Changes saved to the development server.",
    "बदलाव विकास सर्वर पर सहेजे गए।",
  ],
  accessRequests: ["Family access requests", "परिवार के अनुमति अनुरोध"],
  publishWithApproval: [
    "Also publish my paused profile with this approval",
    "इस मंजूरी के साथ मेरी रुकी प्रोफ़ाइल प्रकाशित करें",
  ],
  grantUpdated: ["Family access updated.", "परिवार की अनुमति बदल गई।"],
  serviceRequestSaved: [
    "Request saved. The candidate can review it from their own account.",
    "अनुरोध सहेजा गया। उम्मीदवार अपने खाते से इसकी समीक्षा कर सकते हैं।",
  ],
  noGrants: ["No family requests yet.", "अभी कोई पारिवारिक अनुरोध नहीं है।"],
  noSaved: [
    "Your private saved profiles will appear here.",
    "आपकी निजी सहेजी हुई प्रोफ़ाइल यहां दिखेंगी।",
  ],
  serviceInbox: ["Your interest inbox", "आपके रुचि संदेश"],
  serviceInboxHelp: [
    "Only exchanges the server permits this account to see are shown. Private candidate exchanges stay private from family managers.",
    "केवल इस खाते को अनुमत संदेश दिखते हैं। उम्मीदवारों की निजी बातचीत पारिवारिक प्रबंधकों से निजी रहती है।",
  ],
  noInbox: ["No interests to show yet.", "अभी कोई रुचि संदेश नहीं है।"],
  serviceSend: [
    "Send interest to development inbox",
    "विकास इनबॉक्स में रुचि भेजें",
  ],
  servicePingSent: [
    "Interest saved in the development inbox. No external message was sent.",
    "रुचि विकास इनबॉक्स में सहेजी गई। बाहरी संदेश नहीं भेजा गया।",
  ],
  chooseRepresented: [
    "Candidate you are acting for",
    "जिस उम्मीदवार के लिए कार्य कर रहे हैं",
  ],
  audiencePreview: [
    "This exchange can be seen by",
    "यह बातचीत इन्हें दिखाई देगी",
  ],
  previewInterest: [
    "Review sender & audience",
    "भेजने वाले और दर्शकों की समीक्षा करें",
  ],
  responseRecorded: ["Response saved.", "उत्तर सहेजा गया।"],
  noPingAccess: [
    "This account cannot send interests for this profile.",
    "यह खाता इस प्रोफ़ाइल के लिए रुचि नहीं भेज सकता।",
  ],
  unavailableCapabilities: [
    "Photos, PDFs, email sign-in, live SMS, AI, and the family graph are not connected to this service yet.",
    "तस्वीरें, PDF, ईमेल साइन-इन, वास्तविक SMS, AI और पारिवारिक ग्राफ़ अभी इस सेवा से जुड़े नहीं हैं।",
  ],
  servicePhoto: ["Illustrated development portrait", "विकास के लिए डेमो चित्र"],
  verification: ["Published contacts", "प्रकाशित संपर्क"],
  review: ["Review & save", "समीक्षा और सहेजें"],
  photo: ["Illustrated portrait", "डेमो चित्र"],
  photoRequired: [
    "Choose an illustrated portrait for this development profile.",
    "इस विकास प्रोफ़ाइल के लिए डेमो चित्र चुनें।",
  ],
  retryMessage: [
    "Please retry. Your previous information is still on this screen.",
    "फिर कोशिश करें। पिछली जानकारी इसी स्क्रीन पर है।",
  ],
  errorGeneric: [
    "The request could not be completed. Check the development server and try again.",
    "अनुरोध पूरा नहीं हुआ। विकास सर्वर जांचकर फिर कोशिश करें।",
  ],
  authentication_required: [
    "Please sign in again to continue.",
    "जारी रखने के लिए दोबारा साइन इन करें।",
  ],
  forbidden: [
    "This account is not allowed to perform that action.",
    "इस खाते को यह कार्य करने की अनुमति नहीं है।",
  ],
  invalid_input: [
    "Please review the highlighted information.",
    "कृपया बताई गई जानकारी जांचें।",
  ],
  rate_limited: [
    "Too many requests. Wait before trying again.",
    "बहुत अधिक अनुरोध हुए। कुछ समय बाद फिर कोशिश करें।",
  ],
  quota_exhausted: [
    "This candidate’s side has used its three interests for this pair.",
    "इस जोड़ी के लिए उम्मीदवार के पक्ष के तीन रुचि संदेश पूरे हो गए हैं।",
  ],
  not_found: [
    "This record is unavailable to your account.",
    "यह रिकॉर्ड आपके खाते के लिए उपलब्ध नहीं है।",
  ],
  validation: [
    "Please complete or correct the listed fields.",
    "कृपया बताई गई जानकारी भरें या सुधारें।",
  ],
  invalid_phone: [
    "Enter a mobile number with its country prefix, for example +91. Do not omit the + sign.",
    "मोबाइल नंबर देश कोड सहित भरें, जैसे +91। + चिह्न न छोड़ें।",
  ],
  invalid_or_expired_code: [
    "The code is incorrect, expired, or already used. Request a new development code.",
    "कोड गलत है, समाप्त हो गया है या इस्तेमाल हो चुका है। नया विकास कोड प्राप्त करें।",
  ],
  candidate_only_status_change: [
    "Only the candidate can publish or pause this profile.",
    "केवल उम्मीदवार इस प्रोफ़ाइल को प्रकाशित या रोक सकते हैं।",
  ],
  publish_requires_approval: [
    "Publishing with a family link requires candidate approval of that link.",
    "पारिवारिक संबंध के साथ प्रकाशन के लिए उम्मीदवार को वह संबंध मंजूर करना होगा।",
  ],
  contacts: ["Published profile contacts", "प्रकाशित प्रोफ़ाइल संपर्क"],
  children: ["Children details", "संतान की जानकारी"],
  range: ["Minimum must not exceed maximum", "न्यूनतम मान अधिकतम से अधिक न हो"],
  pagination: ["Page selection", "पृष्ठ का चयन"],
  candidate_or_approved_link_required: [
    "Create a candidate profile or wait for approval of your family link before browsing.",
    "प्रोफ़ाइल देखने से पहले उम्मीदवार प्रोफ़ाइल बनाएं या पारिवारिक संबंध की मंजूरी की प्रतीक्षा करें।",
  ],
  invalid_development_endpoint: [
    "Connect only to the explicit local development service.",
    "केवल स्पष्ट स्थानीय विकास सेवा से जुड़ें।",
  ],
  development_auth_unavailable: [
    "Development sign-in is unavailable on this service. Check how the local server was started.",
    "इस सेवा पर विकास साइन-इन उपलब्ध नहीं है। स्थानीय सर्वर शुरू करने का तरीका जांचें।",
  ],
  challenge_required: [
    "Request a new development code first.",
    "पहले नया विकास कोड प्राप्त करें।",
  ],
  invalid_response: [
    "The service returned an unexpected response. Retry or restart the local service.",
    "सेवा ने अप्रत्याशित उत्तर दिया। फिर कोशिश करें या स्थानीय सेवा दोबारा शुरू करें।",
  ],
  refresh_failed: [
    "Your change was saved, but the latest view could not load. Refresh before taking another action.",
    "आपका बदलाव सहेजा गया, लेकिन ताज़ा जानकारी नहीं खुली। अगला कार्य करने से पहले ताज़ा करें।",
  ],
  logout_unconfirmed: [
    "This device is signed out, but server sign-out could not be confirmed. The server session will expire automatically.",
    "इस डिवाइस पर साइन आउट हो गया, पर सर्वर से पुष्टि नहीं मिली। सर्वर सत्र अपने आप समाप्त होगा।",
  ],
  authentication_superseded: [
    "A newer sign-in replaced this request. Continue with the current sign-in.",
    "नए साइन-इन ने इस अनुरोध की जगह ले ली। वर्तमान साइन-इन जारी रखें।",
  ],
  timeout: [
    "The development server took too long to respond. Check it and retry.",
    "विकास सर्वर ने उत्तर देने में अधिक समय लिया। जांचकर फिर कोशिश करें।",
  ],
  network_error: [
    "Cannot reach the development server. Check that it is running, then retry.",
    "विकास सर्वर से संपर्क नहीं हुआ। उसके चालू होने की जांच करके फिर कोशिश करें।",
  ],
  cannot_manage_self: [
    "Your own candidate profile already belongs to you; a family link is for another person’s profile.",
    "आपकी उम्मीदवार प्रोफ़ाइल पहले से आपकी है; पारिवारिक संबंध दूसरे व्यक्ति की प्रोफ़ाइल के लिए है।",
  ],
  grant_already_exists: [
    "A pending or approved request already exists. The candidate can review its access level.",
    "लंबित या मंजूर अनुरोध पहले से है। उम्मीदवार उसकी अनुमति की समीक्षा कर सकते हैं।",
  ],
  candidate_already_exists: [
    "This account already owns a candidate profile. Edit it from My profiles.",
    "इस खाते की उम्मीदवार प्रोफ़ाइल पहले से है। मेरी प्रोफ़ाइल से उसे संपादित करें।",
  ],
};

export function connectedTr(lang: Language, key: string) {
  return text[key]?.[lang === "hi" ? 1 : 0] ?? tr(lang, key);
}
