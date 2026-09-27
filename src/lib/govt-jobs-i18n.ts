/**
 * Internationalization (i18n) & Sarkari Terminology Dictionary for Govt Jobs
 * Plan B: High-performance dual-language (English / हिन्दी) presentation layer.
 */

export type GovtJobsLang = 'en' | 'hi';

export const GOVT_I18N = {
  en: {
    searchPlaceholder: "Search for Exams, Admissions, or Organizations...",
    searchButton: "Search",
    suggestedSearches: "Suggested Searches",
    filtersButton: "Filters",
    reset: "Reset",
    applyFilters: "Apply Filters",
    clearAll: "Clear All",
    noJobsFound: "No government jobs found matching your criteria.",
    showingResults: "Showing results",
    page: "Page",
    of: "of",
    previous: "Previous",
    next: "Next",
    
    // Category tabs
    categories: {
      all: { label: "All Jobs", description: "All Vacancies" },
      upsc: { label: "UPSC", description: "Civil Services & Central Exams" },
      ssc: { label: "SSC", description: "Staff Selection Commission" },
      rrb: { label: "RRB", description: "Railway Recruitment Board" },
    },

    // Card UI Labels
    card: {
      vacancies: "Total Vacancies",
      applicationStart: "Application Start",
      lastDate: "Last Date",
      extendedBadge: "Ext.",
      admitCard: "Admit Card",
      availableNow: "Available Now",
      examDate: "Exam Date",
      resultStatus: "Result Status",
      declared: "Declared",
      scoreCard: "Score Card",
      available: "Available",
      description: "Description",
      applyNow: "Apply Now",
      checkResult: "Check Result",
      officialWebsite: "Official Website",
      noticeOnly: "Notice Only",
      applyUnavailable: "Apply Unavailable",
      referNotice: "Refer Notice",
      notSpecified: "Not Specified",
      checkNotice: "Check Notice",
      closingSoon: "Closing Soon",
      expired: "Expired",
      active: "Active",
    },

    // Filter Panel Labels
    filterPanel: {
      title: "Filter Government Jobs",
      subtitle: "Refine by state, department, and age eligibility",
      stateRegion: "State / Region",
      allStates: "All States (Pan-India)",
      searchState: "Search state or UT...",
      ageLimit: "Age Limit",
      minAge: "Min Age",
      maxAge: "Max Age",
      years: "Years",
      quickSelect: "Quick Select",
      organization: "Organization / Board",
      searchOrg: "Search department / commission...",
      applicationStatus: "Application Status",
      activeFilters: "Active Filters",
    },

    // Detail Page Labels
    detail: {
      backToJobs: "Back to Government Jobs",
      officialVerification: "Official Source Verification",
      verificationNote: "This information was collected automatically from official government sources. Before applying or paying any fees, you must strictly verify all eligibility criteria directly on the official notification document.",
      shortInfo: "Short Information",
      applicationFee: "Application Fee",
      importantDates: "Important Dates",
      ageLimit: "Age Limit",
      vacancyDetails: "Vacancy Details",
      categoryWiseVacancy: "Category Wise Vacancy Details",
      importantLinks: "Important Links",
      importantLinksSub: "To proceed with your application or to read the detailed PDF notification, please use the verified links below.",
      applyOnline: "Apply Online",
      downloadNotification: "Download Official Notification",
      officialWebsite: "Official Website",
      starts: "Starts:",
      ends: "Ends:",
      extended: "(Extended)",
      vacancies: "Vacancies",
    },
  },

  hi: {
    searchPlaceholder: "परीक्षा, प्रवेश या विभाग खोजें...",
    searchButton: "खोजें",
    suggestedSearches: "सुझाए गए खोज शब्द",
    filtersButton: "फ़िल्टर्स",
    reset: "रीसेट करें",
    applyFilters: "फ़िल्टर लागू करें",
    clearAll: "सभी हटाएं",
    noJobsFound: "आपके चुने गए विकल्पों के अनुसार कोई सरकारी नौकरी नहीं मिली।",
    showingResults: "परिणाम प्रदर्शित",
    page: "पृष्ठ",
    of: "का",
    previous: "पिछला",
    next: "अगला",

    // Category tabs
    categories: {
      all: { label: "सभी नौकरियाँ", description: "सभी रिक्तियां" },
      upsc: { label: "यूपीएससी (UPSC)", description: "सिविल सेवा और केंद्रीय परीक्षाएं" },
      ssc: { label: "एसएससी (SSC)", description: "कर्मचारी चयन आयोग" },
      rrb: { label: "रेलवे भर्ती (RRB)", description: "रेलवे भर्ती बोर्ड" },
    },

    // Card UI Labels
    card: {
      vacancies: "कुल पद",
      applicationStart: "आवेदन शुरू",
      lastDate: "अंतिम तिथि",
      extendedBadge: "बढ़ी तिथि",
      admitCard: "प्रवेश पत्र",
      availableNow: "उपलब्ध है",
      examDate: "परीक्षा तिथि",
      resultStatus: "परिणाम स्थिति",
      declared: "घोषित",
      scoreCard: "स्कोर कार्ड",
      available: "उपलब्ध",
      description: "विवरण",
      applyNow: "ऑनलाइन आवेदन",
      checkResult: "परिणाम देखें",
      officialWebsite: "आधिकारिक वेबसाइट",
      noticeOnly: "केवल सूचना",
      applyUnavailable: "आवेदन अनुपलब्ध",
      referNotice: "नोटिस देखें",
      notSpecified: "निर्दिष्ट नहीं",
      checkNotice: "नोटिस देखें",
      closingSoon: "जल्द समाप्त",
      expired: "समाप्त",
      active: "सक्रिय",
    },

    // Filter Panel Labels
    filterPanel: {
      title: "सरकारी नौकरियाँ फ़िल्टर करें",
      subtitle: "राज्य, विभाग और आयु सीमा के अनुसार खोजें",
      stateRegion: "राज्य / क्षेत्र",
      allStates: "सभी राज्य (अखिल भारतीय)",
      searchState: "राज्य या केंद्र शासित प्रदेश खोजें...",
      ageLimit: "आयु सीमा",
      minAge: "न्यूनतम आयु",
      maxAge: "अधिकतम आयु",
      years: "वर्ष",
      quickSelect: "त्वरित चयन",
      organization: "विभाग / आयोग / बोर्ड",
      searchOrg: "विभाग या आयोग खोजें...",
      applicationStatus: "आवेदन स्थिति",
      activeFilters: "सक्रिय फ़िल्टर्स",
    },

    // Detail Page Labels
    detail: {
      backToJobs: "सरकारी नौकरियों पर वापस जाएं",
      officialVerification: "आधिकारिक स्रोत सत्यापन",
      verificationNote: "यह जानकारी आधिकारिक सरकारी स्रोतों से संकलित की गई है। आवेदन करने या कोई भी शुल्क जमा करने से पहले, आधिकारिक अधिसूचना (Notification) में सभी पात्रता नियमों की पुष्टि अवश्य कर लें।",
      shortInfo: "संक्षिप्त विवरण (Short Information)",
      applicationFee: "आवेदन शुल्क (Application Fee)",
      importantDates: "महत्वपूर्ण तिथियाँ (Important Dates)",
      ageLimit: "आयु सीमा (Age Limit)",
      vacancyDetails: "रिक्तियों का विवरण (Vacancy Details)",
      categoryWiseVacancy: "श्रेणीवार रिक्तियों का विवरण (Category Wise Vacancy)",
      importantLinks: "महत्वपूर्ण उपयोगी लिंक्स (Important Links)",
      importantLinksSub: "ऑनलाइन आवेदन करने या विस्तृत पीडीएफ अधिसूचना पढ़ने के लिए नीचे दिए गए सत्यापित लिंक्स का उपयोग करें।",
      applyOnline: "ऑनलाइन आवेदन करें (Apply Online)",
      downloadNotification: "आधिकारिक अधिसूचना (PDF) डाउनलोड करें",
      officialWebsite: "आधिकारिक वेबसाइट (Official Website)",
      starts: "आवेदन शुरू:",
      ends: "अंतिम तिथि:",
      extended: "(तिथि बढ़ाई गई)",
      vacancies: "कुल पद",
    },
  },
};

/**
 * Standard Sarkari keyword map for instant local translation (0ms fallback)
 */
const SARKARI_KEYWORD_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bRecruitment\b/gi, "भर्ती"],
  [/\bOnline Form\b/gi, "ऑनलाइन फॉर्म"],
  [/\bApply Online\b/gi, "ऑनलाइन आवेदन"],
  [/\bAdmit Card\b/gi, "प्रवेश पत्र"],
  [/\bHall Ticket\b/gi, "प्रवेश पत्र"],
  [/\bResult\b/gi, "परिणाम"],
  [/\bScore Card\b/gi, "स्कोर कार्ड"],
  [/\bAnswer Key\b/gi, "उत्तर कुंजी"],
  [/\bCutoff\b/gi, "कटऑफ"],
  [/\bNotification\b/gi, "अधिसूचना"],
  [/\bSyllabus\b/gi, "पाठ्यक्रम"],
  [/\bPre Examination\b/gi, "प्रारंभिक परीक्षा"],
  [/\bMains Examination\b/gi, "मुख्य परीक्षा"],
  [/\bExam Date\b/gi, "परीक्षा तिथि"],
  [/\bVarious Post(s)?\b/gi, "विभिन्न पद"],
  [/\bPost(s)?\b/gi, "पद"],
  [/\bVacanc(y|ies)\b/gi, "रिक्तियां"],
  [/\bEligibility\b/gi, "पात्रता"],
  [/\bCivil Services\b/gi, "सिविल सेवा"],
  [/\bCombined Graduate Level\b/gi, "संयुक्त स्नातक स्तरीय"],
  [/\bStaff Selection Commission\b/gi, "कर्मचारी चयन आयोग"],
  [/\bRailway Recruitment Board\b/gi, "रेलवे भर्ती बोर्ड"],
  [/\bRailway Recruitment Cell\b/gi, "रेलवे भर्ती सेल"],
  [/\bHigh Court\b/gi, "उच्च न्यायालय"],
  [/\bSupreme Court\b/gi, "सर्वोच्च न्यायालय"],
  [/\bDistrict Court\b/gi, "जिला न्यायालय"],
  [/\bConstable\b/gi, "कांस्टेबल"],
  [/\bHead Constable\b/gi, "हेड कांस्टेबल"],
  [/\bSub Inspector\b/gi, "उप निरीक्षक (SI)"],
  [/\bInspector\b/gi, "निरीक्षक"],
  [/\bAssistant Loco Pilot\b/gi, "सहायक लोको पायलट"],
  [/\bAssistant Teacher\b/gi, "सहायक अध्यापक"],
  [/\bTeacher\b/gi, "शिक्षक"],
  [/\bLecturer\b/gi, "प्रवक्ता"],
  [/\bProfessor\b/gi, "प्रोफेसर"],
  [/\bAssistant Manager\b/gi, "सहायक प्रबंधक"],
  [/\bManager\b/gi, "प्रबंधक"],
  [/\bAssistant\b/gi, "सहायक"],
  [/\bClerk\b/gi, "लिपिक (क्लर्क)"],
  [/\bJunior Engineer\b/gi, "कनिष्ठ अभियंता (JE)"],
  [/\bApprentice\b/gi, "शिक्षु (Apprentice)"],
  [/\bPolice Department\b/gi, "पुलिस विभाग"],
  [/\bPolice\b/gi, "पुलिस"],
  [/\bDepartment\b/gi, "विभाग"],
  [/\bCommission\b/gi, "आयोग"],
  [/\bBoard\b/gi, "बोर्ड"],
  [/\bUniversity\b/gi, "विश्वविद्यालय"],
  [/\bAdmission\b/gi, "प्रवेश"],
  [/\bEntrance Exam\b/gi, "प्रवेश परीक्षा"],
  [/\bCorrection Form\b/gi, "संशोधन फॉर्म"],
  [/\bRe-Open\b/gi, "पुनः प्रारंभ"],
  [/\bDate Extended\b/gi, "अंतिम तिथि बढ़ाई गई"],
  [/\bInterview Letter\b/gi, "साक्षात्कार पत्र"],
  [/\bDocument Verification\b/gi, "दस्तावेज़ सत्यापन"],
  [/\bMedical Exam\b/gi, "चिकित्सा परीक्षण"],
];

/**
 * Instant local Sarkari title translation (runs in 0ms with zero network)
 */
export function fastTranslateTitle(title: string): string {
  if (!title) return "";
  let translated = title;
  for (const [regex, replacement] of SARKARI_KEYWORD_REPLACEMENTS) {
    translated = translated.replace(regex, replacement);
  }
  return translated;
}

/**
 * LocalStorage cache helper for translated titles
 */
const TITLE_CACHE_KEY = "govt_jobs_hi_titles_v1";

export function getCachedTitleTranslations(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(TITLE_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveTitleTranslations(newTranslations: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    const existing = getCachedTitleTranslations();
    const merged = { ...existing, ...newTranslations };
    // Keep cache size bounded (max 500 titles)
    const keys = Object.keys(merged);
    if (keys.length > 500) {
      const trimmed: Record<string, string> = {};
      keys.slice(-400).forEach((k) => {
        trimmed[k] = merged[k];
      });
      localStorage.setItem(TITLE_CACHE_KEY, JSON.stringify(trimmed));
    } else {
      localStorage.setItem(TITLE_CACHE_KEY, JSON.stringify(merged));
    }
  } catch (err) {
    console.warn("Failed to persist title translations to localStorage", err);
  }
}

/**
 * Sarkari detail text translator for dates, fees, and age strings
 */
export function translateSarkariDetailText(text: string, lang: GovtJobsLang): string {
  if (lang !== "hi" || !text) return text;
  let s = text;
  s = s.replace(/\bApplication Begin\b/gi, "आवेदन शुरू");
  s = s.replace(/\bLast Date for Apply Online\b/gi, "ऑनलाइन आवेदन की अंतिम तिथि");
  s = s.replace(/\bLast Date for Apply\b/gi, "आवेदन की अंतिम तिथि");
  s = s.replace(/\bLast Date\b/gi, "अंतिम तिथि");
  s = s.replace(/\bPay Exam Fee Last Date\b/gi, "परीक्षा शुल्क जमा करने की अंतिम तिथि");
  s = s.replace(/\bLast Date Pay Exam Fee\b/gi, "परीक्षा शुल्क जमा करने की अंतिम तिथि");
  s = s.replace(/\bCorrection Date\b/gi, "आवेदन संशोधन (Correction) तिथि");
  s = s.replace(/\bExam Date\b/gi, "परीक्षा तिथि");
  s = s.replace(/\bAdmit Card Available\b/gi, "प्रवेश पत्र (Admit Card) उपलब्ध");
  s = s.replace(/\bAnswer Key Available\b/gi, "उत्तर कुंजी (Answer Key) उपलब्ध");
  s = s.replace(/\bResult Declared\b/gi, "परीक्षा परिणाम घोषित");
  s = s.replace(/\bGeneral\b/gi, "सामान्य (General)");
  s = s.replace(/\bOBC\b/gi, "ओबीसी (OBC)");
  s = s.replace(/\bEWS\b/gi, "ईडब्ल्यूएस (EWS)");
  s = s.replace(/\bSC\b/gi, "एससी (SC)");
  s = s.replace(/\bST\b/gi, "एसटी (ST)");
  s = s.replace(/\bPH\b/gi, "दिव्यांग (PH)");
  s = s.replace(/\bNo Fee for\b/gi, "निःशुल्क (No Fee) -");
  s = s.replace(/\bPay the Examination Fee Through\b/gi, "परीक्षा शुल्क का भुगतान ऑनलाइन माध्यम से करें");
  s = s.replace(/\bMinimum Age\b/gi, "न्यूनतम आयु");
  s = s.replace(/\bMaximum Age\b/gi, "अधिकतम आयु");
  s = s.replace(/\bAge Relaxation Extra as per\b/gi, "नियमानुसार आयु सीमा में अतिरिक्त छूट");
  return s;
}
