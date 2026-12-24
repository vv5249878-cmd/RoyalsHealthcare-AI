import { GoogleGenAI } from '@google/genai';
import { db, logAudit } from './db.ts';
import type { AuthenticatedUser } from './auth.ts';
import { dispatchNotification } from './email.ts';
import {
  detectAssistantIntent,
  formatINR,
  getDoctorAvailableSlots,
} from '../src/shared/healthcareRules.ts';

export type AssistantLanguage = 'en' | 'te' | 'hi' | 'ta' | 'kn' | 'ml' | 'mr' | 'bn';

export const LANGUAGE_LABELS: Record<AssistantLanguage, string> = {
  en: 'English',
  te: 'Telugu (తెలుగు)',
  hi: 'Hindi (हिन्दी)',
  ta: 'Tamil (தமிழ்)',
  kn: 'Kannada (ಕನ್ನಡ)',
  ml: 'Malayalam (മലയാളം)',
  mr: 'Marathi (मराठी)',
  bn: 'Bengali (বাংলা)',
};

const LOCALIZED_STRINGS: Record<
  AssistantLanguage,
  {
    disclaimer: string;
    medicalRefusal: string;
    accessDenied: string;
    helpAdmin: string;
    helpPatient: string;
    foundDoctors: string;
    noDoctors: string;
    todayAppts: string;
    noTodayAppts: string;
    pendingAppts: string;
    noPendingAppts: string;
    pendingBills: string;
    noPendingBills: string;
    availRooms: string;
    summaryIntro: string;
    historyIntro: string;
  }
> = {
  en: {
    disclaimer: 'Administrative assistant only — does not diagnose conditions or prescribe medication.',
    medicalRefusal:
      'I am an administrative scheduling and billing assistant only. I cannot diagnose medical conditions, recommend treatments, or prescribe medicines. Please book an appointment with a qualified doctor at the hospital or contact the emergency desk immediately for urgent symptoms.',
    accessDenied:
      'That information is restricted to the hospital administrator. As a patient, you can ask about your own appointments, room status, bills, or available doctors.',
    helpAdmin:
      'I can help with: "Show today\'s appointments", "Show pending requests", "Find available doctors", "Show available rooms", "Find pending bills", "Show hospital summary", or "Confirm appointment #1".',
    helpPatient:
      'I can help you check: "Show available doctors", "Show today\'s appointments", "Show my appointment history", "Show my pending bills", or "Show my room status".',
    foundDoctors: 'Found active confirmed doctors matching your request:',
    noDoctors: 'No active confirmed doctors matched your request.',
    todayAppts: 'Appointments scheduled for today:',
    noTodayAppts: 'No appointments are scheduled for today.',
    pendingAppts: 'Pending appointment requests:',
    noPendingAppts: 'There are no pending appointment requests right now.',
    pendingBills: 'Pending bills:',
    noPendingBills: 'There are no pending bills at the moment.',
    availRooms: 'Available rooms ready for allocation:',
    summaryIntro: 'Here is the live administrative summary from the hospital database:',
    historyIntro: 'Showing the most recent appointments:',
  },
  te: {
    disclaimer: 'పరిపాలనా సహాయకుడు మాత్రమే — వైద్య నిర్ధారణ లేదా మందుల సూచన ఇవ్వబడదు.',
    medicalRefusal:
      'నేను అపాయింట్‌మెంట్లు మరియు బిల్లింగ్ కోసం మాత్రమే పరిపాలనా సహాయకుడిని. నేను వ్యాధులను నిర్ధారించలేను లేదా మందులను సూచించలేను. దయచేసి అర్హత కలిగిన డాక్టర్‌తో అపాయింట్‌మెంట్ బుక్ చేసుకోండి లేదా అత్యవసర పరిస్థితిలో ఎమర్జెన్సీ నంబర్‌కు కాల్ చేయండి.',
    accessDenied:
      'ఈ సమాచారం హాస్పిటల్ అడ్మిన్‌కు మాత్రమే పరిమితం. రోగిగా మీరు మీ అపాయింట్‌మెంట్లు, గది స్థితి, బిల్లులు మరియు అందుబాటులో ఉన్న డాక్టర్ల గురించి అడగవచ్చు.',
    helpAdmin:
      'నేను నేటి అపాయింట్‌మెంట్లు, పెండింగ్ అభ్యర్థనలు, అందుబాటులో ఉన్న డాక్టర్లు, ఖాళీ గదులు, పెండింగ్ బిల్లులు మరియు హాస్పిటల్ సారాంశం చూపించగలను.',
    helpPatient:
      'నేను అందుబాటులో ఉన్న డాక్టర్లు, నేటి అపాయింట్‌మెంట్లు, మీ అపాయింట్‌మెంట్ చరిత్ర, పెండింగ్ బిల్లులు, గది స్థితి మరియు ప్లాన్ వివరాలను చూపించగలను.',
    foundDoctors: 'అందుబాటులో ఉన్న ధృవీకరించబడిన డాక్టర్లు:',
    noDoctors: 'ప్రస్తుతం సరిపోయే డాక్టర్లు అందుబాటులో లేరు.',
    todayAppts: 'ఈరోజు షెడ్యూల్ చేయబడిన అపాయింట్‌మెంట్లు:',
    noTodayAppts: 'ఈరోజు ఎలాంటి అపాయింట్‌మెంట్లు షెడ్యూల్ కాలేదు.',
    pendingAppts: 'పెండింగ్‌లో ఉన్న అపాయింట్‌మెంట్ అభ్యర్థనలు:',
    noPendingAppts: 'ప్రస్తుతం పెండింగ్ అభ్యర్థనలు ఏవీ లేవు.',
    pendingBills: 'పెండింగ్‌లో ఉన్న బిల్లులు:',
    noPendingBills: 'ప్రస్తుతం పెండింగ్ బిల్లులు ఏవీ లేవు.',
    availRooms: 'ఖాళీగా ఉన్న గదులు:',
    summaryIntro: 'హాస్పిటల్ డేటాబేస్ నుండి ప్రస్తుత పరిపాలనా సారాంశం:',
    historyIntro: 'ఇటీవలి అపాయింట్‌మెంట్ల వివరాలు:',
  },
  hi: {
    disclaimer: 'केवल प्रशासनिक सहायक — यह चिकित्सा सलाह या दवा नहीं बताता।',
    medicalRefusal:
      'मैं केवल अपॉइंटमेंट और बिलिंग के लिए एक प्रशासनिक सहायक हूँ। मैं बीमारी का निदान या दवा की सलाह नहीं दे सकता। कृपया योग्य डॉक्टर से अपॉइंटमेंट बुक करें या आपात स्थिति में इमरजेंसी नंबर पर तुरंत संपर्क करें।',
    accessDenied:
      'यह जानकारी केवल अस्पताल प्रशासक के लिए है। रोगी के रूप में आप अपने अपॉइंटमेंट, कमरे की स्थिति, बिल और उपलब्ध डॉक्टरों के बारे में पूछ सकते हैं।',
    helpAdmin:
      'मैं आज के अपॉइंटमेंट, लंबित अनुरोध, उपलब्ध डॉक्टर, खाली कमरे, लंबित बिल और अस्पताल सारांश दिखा सकता हूँ।',
    helpPatient:
      'मैं उपलब्ध डॉक्टर, आज के अपॉइंटमेंट, आपका अपॉइंटमेंट इतिहास, लंबित बिल, कमरे की स्थिति और प्लान विवरण दिखा सकता हूँ।',
    foundDoctors: 'उपलब्ध प्रमाणित डॉक्टर:',
    noDoctors: 'कोई उपलब्ध डॉक्टर नहीं मिला।',
    todayAppts: 'आज के निर्धारित अपॉइंटमेंट:',
    noTodayAppts: 'आज कोई अपॉइंटमेंट निर्धारित नहीं है।',
    pendingAppts: 'लंबित अपॉइंटमेंट अनुरोध:',
    noPendingAppts: 'अभी कोई लंबित अपॉइंटमेंट अनुरोध नहीं है।',
    pendingBills: 'लंबित बिल:',
    noPendingBills: 'अभी कोई लंबित बिल नहीं है।',
    availRooms: 'आवंटन के लिए उपलब्ध कमरे:',
    summaryIntro: 'अस्पताल डेटाबेस से लाइव प्रशासनिक सारांश:',
    historyIntro: 'हाल के अपॉइंटमेंट:',
  },
  ta: {
    disclaimer: 'நிர்வாக உதவியாளர் மட்டுமே — மருத்துவ ஆலோசனை வழங்கப்படாது.',
    medicalRefusal:
      'நான் சந்திப்புகள் மற்றும் பில்லிங்கிற்கான நிர்வாக உதவியாளர் மட்டுமே. நோய்களை கண்டறியவோ மருந்து பரிந்துரைக்கவோ முடியாது. தயவுசெய்து மருத்துவரை அணுகவும் அல்லது அவசர உதவி எண்ணை தொடர்பு கொள்ளவும்.',
    accessDenied:
      'இந்த தகவல் மருத்துவமனை நிர்வாகிக்கு மட்டுமே. நீங்கள் உங்கள் சந்திப்புகள், அறை நிலை, பில்கள் மற்றும் மருத்துவர்கள் பற்றி கேட்கலாம்.',
    helpAdmin: 'இன்றைய சந்திப்புகள், நிலுவை கோரிக்கைகள், மருத்துவர்கள், காலியான அறைகள் மற்றும் நிலுவை பில்களைக் காட்ட முடியும்.',
    helpPatient: 'உங்கள் சந்திப்புகள், கிடைக்கும் மருத்துவர்கள், அறை நிலை மற்றும் பில்களைப் பார்க்கலாம்.',
    foundDoctors: 'கிடைக்கும் உறுதிசெய்யப்பட்ட மருத்துவர்கள்:',
    noDoctors: 'பொருந்தும் மருத்துவர்கள் இல்லை.',
    todayAppts: 'இன்றைய சந்திப்புகள்:',
    noTodayAppts: 'இன்று சந்திப்புகள் இல்லை.',
    pendingAppts: 'நிலுவையில் உள்ள சந்திப்பு கோரிக்கைகள்:',
    noPendingAppts: 'நிலுவையில் கோரிக்கைகள் இல்லை.',
    pendingBills: 'நிலுவையில் உள்ள பில்கள்:',
    noPendingBills: 'நிலுவையில் பில்கள் இல்லை.',
    availRooms: 'கிடைக்கும் அறைகள்:',
    summaryIntro: 'மருத்துவமனை நிர்வாக சுருக்கம்:',
    historyIntro: 'சமீபத்திய சந்திப்புகள்:',
  },
  kn: {
    disclaimer: 'ಆಡಳಿತ ಸಹಾಯಕ ಮಾತ್ರ — ವೈದ್ಯಕೀಯ ಸಲಹೆ ನೀಡುವುದಿಲ್ಲ.',
    medicalRefusal:
      'ನಾನು ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಮತ್ತು ಬಿಲ್ಲಿಂಗ್ ಆಡಳಿತ ಸಹಾಯಕ ಮಾತ್ರ. ರೋಗನಿರ್ಣಯ ಅಥವಾ ಔಷಧಿ ಸಲಹೆ ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ವೈದ್ಯರನ್ನು ಭೇಟಿ ಮಾಡಿ.',
    accessDenied: 'ಈ ಮಾಹಿತಿ ಆಸ್ಪತ್ರೆ ಆಡಳಿತಾಧಿಕಾರಿಗೆ ಮಾತ್ರ ಮೀಸಲಾಗಿದೆ.',
    helpAdmin: 'ಇಂದಿನ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು, ಬಾಕಿ ವಿನಂತಿಗಳು, ಲಭ್ಯವಿರುವ ವೈದ್ಯರು, ಖಾಲಿ ಕೊಠಡಿಗಳು ಮತ್ತು ಬಾಕಿ ಬಿಲ್‌ಗಳನ್ನು ತೋರಿಸಬಹುದು.',
    helpPatient: 'ಲಭ್ಯವಿರುವ ವೈದ್ಯರು, ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು, ಕೊಠಡಿ ಸ್ಥಿತಿ ಮತ್ತು ಬಿಲ್‌ಗಳನ್ನು ನೋಡಬಹುದು.',
    foundDoctors: 'ಲಭ್ಯವಿರುವ ವೈದ್ಯರು:',
    noDoctors: 'ಯಾವುದೇ ವೈದ್ಯರು ಲಭ್ಯವಿಲ್ಲ.',
    todayAppts: 'ಇಂದಿನ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು:',
    noTodayAppts: 'ಇಂದು ಯಾವುದೇ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಇಲ್ಲ.',
    pendingAppts: 'ಬಾಕಿ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ವಿನಂತಿಗಳು:',
    noPendingAppts: 'ಬಾಕಿ ವಿನಂತಿಗಳಿಲ್ಲ.',
    pendingBills: 'ಬಾಕಿ ಬಿಲ್‌ಗಳು:',
    noPendingBills: 'ಬಾಕಿ ಬಿಲ್‌ಗಳಿಲ್ಲ.',
    availRooms: 'ಲಭ್ಯವಿರುವ ಕೊಠಡಿಗಳು:',
    summaryIntro: 'ಆಸ್ಪತ್ರೆಯ ನೇರ ಆಡಳಿತ ಸಾರಾಂಶ:',
    historyIntro: 'ಇತ್ತೀಚಿನ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು:',
  },
  ml: {
    disclaimer: 'ഭരണപരമായ സഹായി മാത്രം — വൈദ്യോപദേശം നൽകുന്നില്ല.',
    medicalRefusal:
      'ഞാൻ അപ്പോയിന്റ്മെന്റുകൾക്കും ബില്ലിംഗിനുമുള്ള സഹായി മാത്രമാണ്. രോഗനിർണ്ണയമോ മരുന്നുകളോ നിർദ്ദേശിക്കാൻ കഴിയില്ല. ദയവായി ഡോക്ടറെ കാണുക.',
    accessDenied: 'ഈ വിവരം ആശുപത്രി അഡ്മിന് മാത്രമുള്ളതാണ്.',
    helpAdmin: 'ഇന്നത്തെ അപ്പോയിന്റ്മെന്റുകൾ, ഡോക്ടർമാർ, ഒഴിവുള്ള മുറികൾ, ബില്ലുകൾ എന്നിവ കാണിക്കാം.',
    helpPatient: 'ലഭ്യമായ ഡോക്ടർമാർ, നിങ്ങളുടെ അപ്പോയിന്റ്മെന്റുകൾ, ബില്ലുകൾ എന്നിവ പരിശോധിക്കാം.',
    foundDoctors: 'ലഭ്യമായ ഡോക്ടർമാർ:',
    noDoctors: 'ഡോക്ടർമാരെ കണ്ടെത്താനായില്ല.',
    todayAppts: 'ഇന്നത്തെ അപ്പോയിന്റ്മെന്റുകൾ:',
    noTodayAppts: 'ഇന്ന് അപ്പോയിന്റ്മെന്റുകൾ ഇല്ല.',
    pendingAppts: 'തീരുമാനമാകാത്ത അപ്പോയിന്റ്മെന്റ് അഭ്യർത്ഥനകൾ:',
    noPendingAppts: 'തീരുമാനമാകാത്ത അഭ്യർത്ഥനകൾ ഇല്ല.',
    pendingBills: 'ബാക്കി നിൽക്കുന്ന ബില്ലുകൾ:',
    noPendingBills: 'ബാക്കി ബില്ലുകൾ ഇല്ല.',
    availRooms: 'ലഭ്യമായ മുറികൾ:',
    summaryIntro: 'ആശുപത്രി ഭരണ സംഗ്രഹം:',
    historyIntro: 'സമീപകാല അപ്പോയിന്റ്മെന്റുകൾ:',
  },
  mr: {
    disclaimer: 'फक्त प्रशासकीय सहाय्यक — वैद्यकीय सल्ला दिला जात नाही.',
    medicalRefusal:
      'मी फक्त अपॉइंटमेंट आणि बिलिंगसाठी प्रशासकीय सहाय्यक आहे. मी निदान किंवा औषधे सुचवू शकत नाही. कृपया डॉक्टरांचा सल्ला घ्या.',
    accessDenied: 'ही माहिती फक्त रुग्णालय प्रशासकासाठी आहे.',
    helpAdmin: 'आजच्या अपॉइंटमेंट्स, प्रलंबित विनंत्या, उपलब्ध डॉक्टर, रिकाम्या खोल्या आणि बिले मी दाखवू शकतो.',
    helpPatient: 'उपलब्ध डॉक्टर, तुमच्या अपॉइंटमेंट्स, खोलीची स्थिती आणि बिले तुम्ही पाहू शकता.',
    foundDoctors: 'उपलब्ध डॉक्टर:',
    noDoctors: 'कोणतेही डॉक्टर आढळले नाहीत.',
    todayAppts: 'आजच्या अपॉइंटमेंट्स:',
    noTodayAppts: 'आज कोणत्याही अपॉइंटमेंट्स नाहीत.',
    pendingAppts: 'प्रलंबित अपॉइंटमेंट विनंत्या:',
    noPendingAppts: 'सध्या कोणतीही प्रलंबित विनंती नाही.',
    pendingBills: 'प्रलंबित बिले:',
    noPendingBills: 'सध्या कोणतेही प्रलंबित बिल नाही.',
    availRooms: 'उपलब्ध खोल्या:',
    summaryIntro: 'रुग्णालयाचा थेट प्रशासकीय सारांश:',
    historyIntro: 'अलीकडील अपॉइंटमेंट्स:',
  },
  bn: {
    disclaimer: 'শুধুমাত্র প্রশাসনিক সহকারী — চিকিৎসা পরামর্শ দেওয়া হয় না।',
    medicalRefusal:
      'আমি শুধুমাত্র অ্যাপয়েন্টমেন্ট ও বিলিংয়ের জন্য প্রশাসনিক সহকারী। আমি রোগ নির্ণয় বা ওষুধের পরামর্শ দিতে পারি না। অনুগ্রহ করে ডাক্তারের সাথে যোগাযোগ করুন।',
    accessDenied: 'এই তথ্য শুধুমাত্র হাসপাতাল প্রশাসকের জন্য সংরক্ষিত।',
    helpAdmin: 'আমি আজকের অ্যাপয়েন্টমেন্ট, পেন্ডিং অনুরোধ, ডাক্তার, খালি রুম এবং বিল দেখাতে পারি।',
    helpPatient: 'আপনি ডাক্তার, আপনার অ্যাপয়েন্টমেন্ট, রুমের অবস্থা এবং বিল দেখতে পারেন।',
    foundDoctors: 'উপলব্ধ ডাক্তারগণ:',
    noDoctors: 'কোনো ডাক্তার পাওয়া যায়নি।',
    todayAppts: 'আজকের অ্যাপয়েন্টমেন্টসমূহ:',
    noTodayAppts: 'আজ কোনো অ্যাপয়েন্টমেন্ট নেই।',
    pendingAppts: 'পেন্ডিং অ্যাপয়েন্টমেন্ট অনুরোধ:',
    noPendingAppts: 'বর্তমানে কোনো পেন্ডিং অনুরোধ নেই।',
    pendingBills: 'বকেয়া বিল:',
    noPendingBills: 'বর্তমানে কোনো বকেয়া বিল নেই।',
    availRooms: 'খালি রুমসমূহ:',
    summaryIntro: 'হাসপাতালের প্রশাসনিক সারসংক্ষেপ:',
    historyIntro: 'সাম্প্রতিক অ্যাপয়েন্টমেন্ট:',
  },
};

function normalizeMultilingualQuery(message: string): string {
  const lower = message.trim();
  // Detect multilingual appointment booking phrases first while keeping any doctor name / date / time
  const bookingPatterns: RegExp[] = [
    /అపాయింట్[‌\s]*మెంట్.*(బుక్|చేయ|కావాలి|పెట్ట)|బుక్.*అపాయింట్|డాక్టర్.*(బుక్|కలవాలి|అపాయింట్)/i,
    /अपॉइंटमेंट.*(बुक|करना|करो|चाहिए|लेना)|बुक.*अपॉइंटमेंट|डॉक्टर.*(बुक|मिलना|अपॉइंटमेंट)/i,
    /அப்பாயிண்ட்மென்ட்.*(புக்|வேணும்|வேண்டும்)|சந்திப்பு.*(பதிவு|புக்)|மருத்துவர்.*(புக்|சந்திக்க)/i,
    /ಅಪಾಯಿಂಟ್[‌\s]*ಮೆಂಟ್.*(ಬುಕ್|ಮಾಡಿ|ಬೇಕು)|ವೈದ್ಯರು.*(ಬುಕ್|ಭೇಟಿ)/i,
    /അപ്പോയിന്റ്മെന്റ്.*(ബുക്ക്|വേണം|ചെയ്യുക)|ഡോക്ടർ.*(ബുക്ക്|കാണാൻ)/i,
    /अपॉइंटमेंट.*(बुक|करा|हवी)|डॉक्टर.*(बुक|भेटायचे)/i,
    /অ্যাপয়েন্টমেন্ট.*(বুক|করুন|চাই)|ডাক্তার.*(বুক|দেখাতে)/i,
    /\b(ticket|token|slot|doc|doctor)\s*(book|booking)\b/i,
  ];
  for (const re of bookingPatterns) {
    if (re.test(lower)) {
      const tomorrowHint = /రేపు|कल|நாளை|ನಾಳೆ|നാളെ|उद्या|আগামীকাল|tomorrow/i.test(lower) ? ' tomorrow' : '';
      const todayHint = /ఈరోజు|आज|இன்று|ಇಂದು|ഇന്ന്|आज|আজ|today/i.test(lower) ? ' today' : '';
      return `book appointment${tomorrowHint}${todayHint} ${lower}`;
    }
  }

  // Map common Indian-language administrative terms to English intent phrases so rule-based queries work natively too
  const rules: Array<[RegExp, string]> = [
    [/ఆపరేషన్|ऑपरेशन|அறுவை|ಆಪರೇಷನ್|ഓപ്പറേഷൻ|অপারেশন|operation|surgery/i, 'doctors in operation'],
    [/డాక్టర్|వైద్యుల|डॉक्टर|மருத்துவர்|ವೈದ್ಯರು|ഡോക്ടർ|ডাক্তার/i, 'available doctors'],
    [/ఈరోజు.*అపాయింట్|आज.*अपॉइंट|இன்றைய.*சந்தி|ಇಂದಿನ.*ಅಪಾಯಿಂಟ್|ഇന്നത്തെ.*അപ്പോ|আজকের.*অ্যাপ/i, 'today appointments'],
    [/పెండింగ్.*బిల్|लंबित.*बिल|பில்|ಬಾಕಿ.*ಬಿಲ್|ബാക്കി.*ബിൽ|प्रलंबित.*बिले|বকেয়া.*বিল/i, 'pending bills'],
    [/పెండింగ్|लंबित|நிலுவை|ಬಾಕಿ|തീരുമാനമാകാത്ത|प्रलंबित|পেন্ডিং/i, 'pending requests'],
    [/గదులు|గది|कमरे|कमरा|அறை|ಕೊಠಡಿ|മുറി|खोल्या|রুম/i, 'available rooms'],
    [/సారాంశం|सारांश|சுருக்கம்|ಸಾರಾಂಶ|സംഗ്രഹം|সারাংশ/i, 'hospital summary'],
    [/చరిత్ర|इतिहास|வரலாறு|ಇತಿಹಾಸ|ചരിത്രം|ইতিহাস/i, 'appointment history'],
  ];
  for (const [re, mapped] of rules) {
    if (re.test(lower)) return mapped;
  }
  return message;
}

export interface AssistantTableData {
  columns: string[];
  rows: string[][];
}

export interface AssistantActionProposal {
  actionType: 'confirm_appointment';
  entityId: number;
  label: string;
  description: string;
}

export interface AssistantUiAction {
  type: 'navigate';
  target: string;
}

export interface AssistantResponse {
  reply: string;
  intent: string;
  engine: 'rule_based' | 'gemini_enhanced';
  language?: AssistantLanguage;
  table?: AssistantTableData;
  proposal?: AssistantActionProposal;
  uiAction?: AssistantUiAction;
  actionPerformed?: boolean;
  disclaimer?: string;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Audio transcription and TTS require v1beta (SDK 3.0+ defaults to v1).
const audioAiClient = process.env.GEMINI_API_KEY?.trim()
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY.trim(),
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function getAudioGeminiClient(): GoogleGenAI | null {
  if (audioAiClient) return audioAiClient;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const TTS_LOCALE_MAP: Record<AssistantLanguage, string> = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN',
  ta: 'ta-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  mr: 'mr-IN',
  bn: 'bn-IN',
};

export async function transcribeVoiceAudio(
  base64Audio: string,
  mimeType: string,
  language: AssistantLanguage = 'en'
): Promise<{ transcript: string } | { error: string }> {
  const audioAi = getAudioGeminiClient();
  if (!audioAi) {
    return {
      error: 'Server voice transcription is not configured yet. Please enable microphone access in Chrome/Edge or type your request.',
    };
  }
  try {
    const langName = LANGUAGE_LABELS[language] || 'English';
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: base64Audio,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: `Transcribe the spoken hospital request accurately. The speaker is likely speaking ${langName} (or English with Indian doctor names). Output only the transcribed text with no extra explanation.`,
        },
      ],
      store: false,
    });
    const transcript = (interaction.output_text || '').trim();
    if (!transcript) {
      return { error: 'Could not hear clear speech. Please try speaking closer to the microphone.' };
    }
    return { transcript };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Transcription error';
    console.error('[ai/transcribe]', msg);
    return { error: 'Unable to transcribe audio right now. Please try again or type your message.' };
  }
}

export async function synthesizeVoiceSpeech(
  text: string,
  language: AssistantLanguage = 'en'
): Promise<{ audioBase64: string; mimeType: string } | { error: string }> {
  const audioAi = getAudioGeminiClient();
  if (!audioAi) {
    return { error: 'Server voice output is unavailable.' };
  }
  try {
    const cleanText = text.replace(/\s+/g, ' ').trim().slice(0, 600);
    if (!cleanText) return { error: 'Empty text.' };
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Warm, clear, polite hospital assistant',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: TTS_LOCALE_MAP[language] || 'en-IN',
            voice: 'Kore',
          },
        ],
      },
      store: false,
    });
    const audio = interaction.output_audio;
    if (!audio?.data) {
      return { error: 'No audio returned.' };
    }
    return { audioBase64: audio.data, mimeType: 'audio/wav' };
  } catch (err) {
    console.error('[ai/speak]', err instanceof Error ? err.message : err);
    return { error: 'Unable to generate voice audio right now.' };
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function runAdministrativeAssistant(
  user: AuthenticatedUser,
  message: string,
  language: AssistantLanguage = 'en'
): Promise<AssistantResponse> {
  const lang: AssistantLanguage = LOCALIZED_STRINGS[language] ? language : 'en';
  const loc = LOCALIZED_STRINGS[lang];
  const normalizedMsg = normalizeMultilingualQuery(message);
  const detected = detectAssistantIntent(normalizedMsg, user.role);
  const today = todayIso();

  logAudit(
    user.role,
    user.id,
    'AI_QUERY',
    'assistant',
    detected.intent,
    `Lang=${lang}; Intent=${detected.intent}; length=${message.length}`
  );

  if (detected.intent === 'medical_refusal') {
    return {
      intent: 'medical_refusal',
      engine: 'rule_based',
      language: lang,
      reply: loc.medicalRefusal,
      disclaimer: loc.disclaimer,
    };
  }

  if (detected.intent === 'access_denied') {
    return {
      intent: 'access_denied',
      engine: 'rule_based',
      language: lang,
      reply: loc.accessDenied,
    };
  }

  if (detected.missingInfo) {
    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      reply: detected.missingInfo,
    };
  }

  const lowerMsg = normalizedMsg.trim().toLowerCase();

  // ---- Hands-free navigation requests ----
  const navMatch =
    /\b(open|go to|take me to|switch to|navigate to|show me my)\b/.test(lowerMsg) ||
    lowerMsg.startsWith('open ');
  if (navMatch) {
    const targetMap: Array<[RegExp, string, string]> =
      user.role === 'admin'
        ? [
            [/pending.*(patient|user|approval)/i, 'patients', 'Patients'],
            [/\bpatients?\b/i, 'patients', 'Patients'],
            [/\bdoctors?\b/i, 'doctors', 'Doctors'],
            [/\brooms?\b|\badmission/i, 'rooms', 'Rooms'],
            [/\bbills?\b|\bbilling\b|\bpayment/i, 'billing', 'Billing'],
            [/\breports?\b|\bcsv\b/i, 'reports', 'Reports'],
            [/\bsetting|\bbackup|\bdatabase/i, 'settings', 'Settings & Database'],
            [/\bappointment/i, 'appointments', 'Appointments'],
            [/\boperation|\bsurger/i, 'operations', 'Operations'],
            [/\boverview|\bdashboard|\bhome/i, 'overview', 'Overview'],
          ]
        : [
            [/\bbills?\b|\bbilling\b|\bpay\b|\bpayment|\bupi\b/i, 'billing', 'Billing'],
            [/\bbook\b|\bappointment/i, 'appointments', 'Appointments'],
            [/\broom|\badmission/i, 'admissions', 'My Room'],
            [/\bprofile|\baccount|\bhistory|\bverif/i, 'profile', 'Profile'],
            [/\boverview|\bdashboard|\bhome/i, 'overview', 'Overview'],
          ];
    for (const [re, target, label] of targetMap) {
      if (re.test(lowerMsg) && !/\bbook\b.*(with|dr\.?|doctor|cardio|ortho|pediatr|neuro|tomorrow|today|at \d)/i.test(lowerMsg)) {
        return {
          intent: 'navigate',
          engine: 'rule_based',
          language: lang,
          reply: `Opening ${label} for you now.`,
          uiAction: { type: 'navigate', target },
        };
      }
    }
  }

  // ---- Doctors currently in operation (available to both patient & admin) ----
  if (
    /\b(in operation|operating|surgery|ot room|where is dr|where is doctor|doctor location)\b/i.test(lowerMsg)
  ) {
    const opDocs = db
      .prepare(`
        SELECT full_name, specialization, availability_status,
               is_in_operation, operation_details, operation_room,
               operation_start_time, operation_expected_end
        FROM doctors
        WHERE is_active = 1 AND is_confirmed = 1 AND is_in_operation = 1
        ORDER BY full_name ASC
      `)
      .all() as Array<{
      full_name: string;
      specialization: string;
      operation_details: string;
      operation_room: string;
      operation_start_time: string;
      operation_expected_end: string;
    }>;

    if (opDocs.length === 0) {
      return {
        intent: 'doctor_operations',
        engine: 'rule_based',
        language: lang,
        reply: 'No doctors are currently marked as being in an operation. All active doctors are following their regular schedules.',
      };
    }

    return {
      intent: 'doctor_operations',
      engine: 'rule_based',
      language: lang,
      reply: `${opDocs.length} doctor${opDocs.length === 1 ? ' is' : 's are'} currently in an operation:`,
      table: {
        columns: ['Doctor', 'Specialty', 'OT / Room', 'Procedure', 'Start', 'Expected End'],
        rows: opDocs.map((d) => [
          d.full_name,
          d.specialization,
          d.operation_room || 'OT',
          d.operation_details || 'Ongoing operation',
          d.operation_start_time || '—',
          d.operation_expected_end || '—',
        ]),
      },
    };
  }

  // ---- Patient hands-free auto appointment booking ----
  if (user.role === 'patient' && /\b(book|schedule|fix|reserve)\b.*\b(appointment|slot|visit|consultation|doctor|dr\.?)\b/i.test(lowerMsg)) {
    const activeDocs = db
      .prepare(`
        SELECT id, full_name, specialization, consultation_fee, available_days, start_time, end_time,
               availability_status, is_in_operation, operation_room, operation_expected_end
        FROM doctors
        WHERE is_active = 1 AND is_confirmed = 1
        ORDER BY full_name ASC
      `)
      .all() as Array<{
      id: number;
      full_name: string;
      specialization: string;
      consultation_fee: number;
      available_days: string;
      start_time: string;
      end_time: string;
      availability_status: string;
      is_in_operation: number;
      operation_room: string;
      operation_expected_end: string;
    }>;

    if (activeDocs.length === 0) {
      return {
        intent: 'book_appointment',
        engine: 'rule_based',
        language: lang,
        reply: 'There are no active confirmed doctors published yet. Please try again after the hospital administrator adds doctor schedules.',
      };
    }

    // Match doctor by name or specialization
    let matchedDoc = activeDocs.find((d) => {
      const cleanName = d.full_name.toLowerCase().replace(/^dr\.?\s*/, '');
      const parts = cleanName.split(/\s+/).filter((p) => p.length >= 3);
      return lowerMsg.includes(cleanName) || parts.some((p) => lowerMsg.includes(p));
    });
    if (!matchedDoc) {
      matchedDoc = activeDocs.find((d) =>
        lowerMsg.includes(d.specialization.toLowerCase().slice(0, 6))
      );
    }
    if (!matchedDoc) {
      const names = activeDocs.map((d) => `${d.full_name} (${d.specialization})`).join(', ');
      return {
        intent: 'book_appointment',
        engine: 'rule_based',
        language: lang,
        reply: `I can book that right away for you. Which doctor would you like to see? Available: ${names}. Example: "Book appointment with ${activeDocs[0].full_name} tomorrow".`,
      };
    }

    // Determine target date (supports YYYY-MM-DD, "today", "tomorrow", or next 7 days)
    let chosenDate: string | null = null;
    const isoDateMatch = normalizedMsg.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const addDays = (base: string, n: number) => {
      const dt = new Date(`${base}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() + n);
      return dt.toISOString().slice(0, 10);
    };
    const candidateDates: string[] = [];
    if (isoDateMatch && isoDateMatch[1] >= today) {
      candidateDates.push(isoDateMatch[1]);
    } else if (lowerMsg.includes('tomorrow')) {
      candidateDates.push(addDays(today, 1));
    } else if (lowerMsg.includes('today')) {
      candidateDates.push(today);
    }
    for (let i = 0; i < 14; i++) {
      const d = addDays(today, i);
      if (!candidateDates.includes(d)) candidateDates.push(d);
    }

    const existingRows = db
      .prepare(`
        SELECT id, doctor_id as doctorId, appointment_date as date, appointment_time as time, status
        FROM appointments
        WHERE doctor_id = ? AND status IN ('Pending','Confirmed','Rescheduled')
      `)
      .all(matchedDoc.id) as Array<{
      id: number;
      doctorId: number;
      date: string;
      time: string;
      status: 'Pending' | 'Confirmed' | 'Rescheduled';
    }>;

    // Parse optional requested time (e.g. "10:30" or "10 am" or "2 pm")
    let preferredTime: string | null = null;
    const hhmmMatch = lowerMsg.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    const ampmMatch = lowerMsg.match(/\b(1[0-2]|0?[1-9])\s*(am|pm)\b/i);
    if (hhmmMatch) {
      preferredTime = `${hhmmMatch[1].padStart(2, '0')}:${hhmmMatch[2]}`;
    } else if (ampmMatch) {
      let hr = Number(ampmMatch[1]);
      if (ampmMatch[2].toLowerCase() === 'pm' && hr < 12) hr += 12;
      if (ampmMatch[2].toLowerCase() === 'am' && hr === 12) hr = 0;
      preferredTime = `${String(hr).padStart(2, '0')}:00`;
    }

    let chosenTime: string | null = null;
    for (const dateCandidate of candidateDates) {
      const info = getDoctorAvailableSlots(
        {
          availableDays: matchedDoc.available_days,
          startTime: matchedDoc.start_time,
          endTime: matchedDoc.end_time,
        },
        matchedDoc.id,
        dateCandidate,
        existingRows
      );
      if (!info.daySupported) continue;
      if (preferredTime) {
        const hit = info.slots.find((s) => s.time === preferredTime && s.available);
        if (hit) {
          chosenDate = dateCandidate;
          chosenTime = hit.time;
          break;
        }
      }
      const firstOpen = info.slots.find((s) => s.available);
      if (firstOpen) {
        chosenDate = dateCandidate;
        chosenTime = firstOpen.time;
        break;
      }
    }

    if (!chosenDate || !chosenTime) {
      return {
        intent: 'book_appointment',
        engine: 'rule_based',
        language: lang,
        reply: `No open slots were found for ${matchedDoc.full_name} in the next 14 days (${matchedDoc.available_days}, ${matchedDoc.start_time}–${matchedDoc.end_time}).`,
      };
    }

    const insertRes = db
      .prepare(`
        INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, reason, status)
        VALUES (?, ?, ?, ?, ?, 'Pending')
      `)
      .run(user.id, matchedDoc.id, chosenDate, chosenTime, 'Booked via Personal AI Assistant');
    const newApptId = Number(insertRes.lastInsertRowid);

    await dispatchNotification({
      recipientRole: 'patient',
      recipientId: user.id,
      recipientEmail: user.email,
      eventType: 'appointment_booked',
      subject: `Appointment #${newApptId} requested with ${matchedDoc.full_name}`,
      bodyPreview: `Your Personal AI Assistant booked appointment #${newApptId} with ${matchedDoc.full_name} (${matchedDoc.specialization}) on ${chosenDate} at ${chosenTime}. Fee: ${formatINR(matchedDoc.consultation_fee)}. Current status: Pending admin confirmation.`,
    });
    logAudit(
      'patient',
      user.id,
      'AI_BOOKED_APPOINTMENT',
      'appointments',
      newApptId,
      `Booked with ${matchedDoc.full_name} on ${chosenDate} ${chosenTime}`
    );

    const opNote = matchedDoc.is_in_operation
      ? ` Note: ${matchedDoc.full_name} is currently in an operation (${matchedDoc.operation_room || 'OT'}${matchedDoc.operation_expected_end ? `, expected to finish around ${matchedDoc.operation_expected_end}` : ''}).`
      : '';

    return {
      intent: 'book_appointment',
      engine: 'rule_based',
      language: lang,
      actionPerformed: true,
      uiAction: { type: 'navigate', target: 'appointments' },
      reply: `Done! I booked Appointment #${newApptId} with ${matchedDoc.full_name} (${matchedDoc.specialization}) on ${chosenDate} at ${chosenTime}. Consultation fee: ${formatINR(matchedDoc.consultation_fee)}. A confirmation email has been sent to ${user.email}.${opNote}`,
    };
  }

  // ---- Patient hands-free cancel own appointment ----
  if (user.role === 'patient' && /\bcancel\b.*\bappointment\b/i.test(lowerMsg)) {
    const idMatch = lowerMsg.match(/(?:appointment\s*#?|#)\s*(\d+)/);
    const apptId = idMatch ? Number(idMatch[1]) : null;
    if (!apptId) {
      return {
        intent: 'cancel_appointment',
        engine: 'rule_based',
        language: lang,
        reply: 'Please tell me the appointment ID to cancel (for example: "Cancel appointment #3").',
      };
    }
    const existing = db
      .prepare('SELECT id, status, appointment_date, appointment_time FROM appointments WHERE id = ? AND patient_id = ?')
      .get(apptId, user.id) as
      | { id: number; status: string; appointment_date: string; appointment_time: string }
      | undefined;
    if (!existing) {
      return {
        intent: 'cancel_appointment',
        engine: 'rule_based',
        language: lang,
        reply: `Appointment #${apptId} was not found in your account.`,
      };
    }
    if (existing.status === 'Cancelled' || existing.status === 'Completed') {
      return {
        intent: 'cancel_appointment',
        engine: 'rule_based',
        language: lang,
        reply: `Appointment #${apptId} is already ${existing.status}.`,
      };
    }
    db.prepare("UPDATE appointments SET status = 'Cancelled', updated_at = datetime('now') WHERE id = ?").run(apptId);
    await dispatchNotification({
      recipientRole: 'patient',
      recipientId: user.id,
      recipientEmail: user.email,
      eventType: 'appointment_cancelled',
      subject: `Appointment #${apptId} cancelled`,
      bodyPreview: `Your appointment #${apptId} scheduled for ${existing.appointment_date} at ${existing.appointment_time} was cancelled via your AI Assistant.`,
    });
    return {
      intent: 'cancel_appointment',
      engine: 'rule_based',
      language: lang,
      actionPerformed: true,
      uiAction: { type: 'navigate', target: 'appointments' },
      reply: `Appointment #${apptId} (${existing.appointment_date} at ${existing.appointment_time}) has been cancelled. An update email was sent to ${user.email}.`,
    };
  }

  // ---- Patient approval status check ----
  if (user.role === 'patient' && /\b(approval|approved|pending status|am i confirmed|account status)\b/i.test(lowerMsg)) {
    const pRow = db
      .prepare('SELECT approval_status, details_verified, last_verified_at FROM patients WHERE id = ?')
      .get(user.id) as
      | { approval_status: string; details_verified: number; last_verified_at: string | null }
      | undefined;
    const status = pRow?.approval_status || 'Pending';
    const verified = pRow?.details_verified ? `Yes (last verified ${pRow.last_verified_at || 'recently'})` : 'Not verified yet — please verify your previous details & bills in Overview.';
    return {
      intent: 'account_status',
      engine: 'rule_based',
      language: lang,
      reply: `Your account approval status is ${status}. ${status === 'Pending' ? 'You appear in the admin Pending list while the hospital verifies your account, and you can still book appointments and use your portal.' : 'Your account is confirmed by the hospital administrator.'} Previous details verified: ${verified}`,
    };
  }

  // ---- Admin pending patient approvals list ----
  if (user.role === 'admin' && /\bpending\b.*\b(user|patient|approval|account|list)\b/i.test(lowerMsg)) {
    const rows = db
      .prepare(`
        SELECT id, full_name, email, mobile, created_at
        FROM patients
        WHERE approval_status = 'Pending'
        ORDER BY created_at DESC
        LIMIT 25
      `)
      .all() as Array<{ id: number; full_name: string; email: string; mobile: string; created_at: string }>;
    return {
      intent: 'pending_patients',
      engine: 'rule_based',
      language: lang,
      uiAction: { type: 'navigate', target: 'patients' },
      reply:
        rows.length > 0
          ? `There ${rows.length === 1 ? 'is 1 patient' : `are ${rows.length} patients`} waiting in the Pending Approval list.`
          : 'No patients are currently waiting in the Pending Approval list.',
      table:
        rows.length > 0
          ? {
              columns: ['ID', 'Name', 'Email', 'Mobile', 'Registered'],
              rows: rows.map((r) => [`#${r.id}`, r.full_name, r.email, r.mobile, r.created_at.slice(0, 10)]),
            }
          : undefined,
    };
  }

  if (detected.intent === 'confirm_appointment_prompt' && user.role === 'admin') {
    const apptId = detected.entities.appointmentId!;
    const row = db
      .prepare(`
        SELECT a.id, a.appointment_date, a.appointment_time, a.status,
               p.full_name as patient_name, d.full_name as doctor_name
        FROM appointments a
        JOIN patients p ON p.id = a.patient_id
        JOIN doctors d ON d.id = a.doctor_id
        WHERE a.id = ?
      `)
      .get(apptId) as
      | {
          id: number;
          appointment_date: string;
          appointment_time: string;
          status: string;
          patient_name: string;
          doctor_name: string;
        }
      | undefined;

    if (!row) {
      return {
        intent: detected.intent,
        engine: 'rule_based',
        reply: `Appointment #${apptId} was not found.`,
      };
    }
    if (row.status === 'Confirmed') {
      return {
        intent: detected.intent,
        engine: 'rule_based',
        reply: `Appointment #${apptId} for ${row.patient_name} with ${row.doctor_name} on ${row.appointment_date} at ${row.appointment_time} is already confirmed.`,
      };
    }
    return {
      intent: detected.intent,
      engine: 'rule_based',
      reply: `Please confirm that you want to update appointment #${row.id} (${row.patient_name} with ${row.doctor_name} on ${row.appointment_date} at ${row.appointment_time}) from ${row.status} to Confirmed.`,
      proposal: {
        actionType: 'confirm_appointment',
        entityId: row.id,
        label: `Confirm Appointment #${row.id}`,
        description: `${row.patient_name} · ${row.doctor_name} · ${row.appointment_date} ${row.appointment_time}`,
      },
    };
  }

  if (detected.intent === 'available_doctors') {
    const spec = detected.entities.specialization;
    const rows = (
      spec
        ? db
            .prepare(`
              SELECT full_name, specialization, consultation_fee, available_days, start_time, end_time,
                     availability_status, is_in_operation, operation_room, operation_expected_end
              FROM doctors
              WHERE is_active = 1 AND is_confirmed = 1 AND lower(specialization) LIKE ?
              ORDER BY full_name ASC
            `)
            .all(`%${spec.toLowerCase()}%`)
        : db
            .prepare(`
              SELECT full_name, specialization, consultation_fee, available_days, start_time, end_time,
                     availability_status, is_in_operation, operation_room, operation_expected_end
              FROM doctors
              WHERE is_active = 1 AND is_confirmed = 1
              ORDER BY full_name ASC
            `)
            .all()
    ) as Array<{
      full_name: string;
      specialization: string;
      consultation_fee: number;
      available_days: string;
      start_time: string;
      end_time: string;
      availability_status: string;
      is_in_operation: number;
      operation_room: string;
      operation_expected_end: string;
    }>;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      reply:
        rows.length > 0
          ? lang === 'en'
            ? `Found ${rows.length} active confirmed doctor${rows.length === 1 ? '' : 's'}${spec ? ` in ${spec}` : ''}.`
            : `${loc.foundDoctors} (${rows.length})`
          : loc.noDoctors,
      table: {
        columns: ['Doctor', 'Specialty', 'Fee', 'Hours', 'Status'],
        rows: rows.map((r) => [
          r.full_name,
          r.specialization,
          formatINR(r.consultation_fee),
          `${r.start_time}–${r.end_time}`,
          r.is_in_operation
            ? `In Operation (${r.operation_room || 'OT'}${r.operation_expected_end ? ` · till ${r.operation_expected_end}` : ''})`
            : r.availability_status,
        ]),
      },
    };
  }

  if (detected.intent === 'available_rooms' && user.role === 'admin') {
    const rows = db
      .prepare(`
        SELECT room_number, room_type, floor, daily_rate, status
        FROM rooms
        WHERE is_active = 1 AND status = 'Available'
        ORDER BY room_number ASC
      `)
      .all() as Array<{
      room_number: string;
      room_type: string;
      floor: string;
      daily_rate: number;
      status: string;
    }>;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      reply:
        rows.length > 0
          ? lang === 'en'
            ? `There ${rows.length === 1 ? 'is 1 available room' : `are ${rows.length} available rooms`} ready for allocation.`
            : `${loc.availRooms} (${rows.length})`
          : loc.availRooms,
      table: {
        columns: ['Room', 'Type', 'Floor', 'Daily Rate', 'Status'],
        rows: rows.map((r) => [
          r.room_number,
          r.room_type,
          `Floor ${r.floor}`,
          formatINR(r.daily_rate),
          r.status,
        ]),
      },
    };
  }

  if (detected.intent === 'today_appointments') {
    const rows = (
      user.role === 'admin'
        ? db
            .prepare(`
              SELECT a.id, a.appointment_time, p.full_name as patient_name, d.full_name as doctor_name, a.status
              FROM appointments a
              JOIN patients p ON p.id = a.patient_id
              JOIN doctors d ON d.id = a.doctor_id
              WHERE a.appointment_date = ?
              ORDER BY a.appointment_time ASC
            `)
            .all(today)
        : db
            .prepare(`
              SELECT a.id, a.appointment_time, d.full_name as doctor_name, a.status
              FROM appointments a
              JOIN doctors d ON d.id = a.doctor_id
              WHERE a.appointment_date = ? AND a.patient_id = ?
              ORDER BY a.appointment_time ASC
            `)
            .all(today, user.id)
    ) as Array<{
      id: number;
      appointment_time: string;
      patient_name?: string;
      doctor_name: string;
      status: string;
    }>;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      reply:
        rows.length > 0
          ? lang === 'en'
            ? `Found ${rows.length} appointment${rows.length === 1 ? '' : 's'} scheduled for today (${today}).`
            : `${loc.todayAppts} (${rows.length})`
          : loc.noTodayAppts,
      table:
        rows.length > 0
          ? {
              columns:
                user.role === 'admin'
                  ? ['ID', 'Time', 'Patient', 'Doctor', 'Status']
                  : ['ID', 'Time', 'Doctor', 'Status'],
              rows: rows.map((r) =>
                user.role === 'admin'
                  ? [`#${r.id}`, r.appointment_time, r.patient_name || '', r.doctor_name, r.status]
                  : [`#${r.id}`, r.appointment_time, r.doctor_name, r.status]
              ),
            }
          : undefined,
    };
  }

  if (detected.intent === 'pending_requests') {
    const rows = (
      user.role === 'admin'
        ? db
            .prepare(`
              SELECT a.id, a.appointment_date, a.appointment_time, p.full_name as patient_name, d.full_name as doctor_name, a.status
              FROM appointments a
              JOIN patients p ON p.id = a.patient_id
              JOIN doctors d ON d.id = a.doctor_id
              WHERE a.status = 'Pending'
              ORDER BY a.appointment_date ASC, a.appointment_time ASC
              LIMIT 20
            `)
            .all()
        : db
            .prepare(`
              SELECT a.id, a.appointment_date, a.appointment_time, d.full_name as doctor_name, a.status
              FROM appointments a
              JOIN doctors d ON d.id = a.doctor_id
              WHERE a.status = 'Pending' AND a.patient_id = ?
              ORDER BY a.appointment_date ASC, a.appointment_time ASC
            `)
            .all(user.id)
    ) as Array<{
      id: number;
      appointment_date: string;
      appointment_time: string;
      patient_name?: string;
      doctor_name: string;
      status: string;
    }>;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      reply:
        rows.length > 0
          ? lang === 'en'
            ? `Found ${rows.length} pending appointment request${rows.length === 1 ? '' : 's'}.`
            : `${loc.pendingAppts} (${rows.length})`
          : loc.noPendingAppts,
      table:
        rows.length > 0
          ? {
              columns:
                user.role === 'admin'
                  ? ['ID', 'Date', 'Time', 'Patient', 'Doctor']
                  : ['ID', 'Date', 'Time', 'Doctor'],
              rows: rows.map((r) =>
                user.role === 'admin'
                  ? [`#${r.id}`, r.appointment_date, r.appointment_time, r.patient_name || '', r.doctor_name]
                  : [`#${r.id}`, r.appointment_date, r.appointment_time, r.doctor_name]
              ),
            }
          : undefined,
    };
  }

  if (detected.intent === 'pending_bills') {
    const rows = (
      user.role === 'admin'
        ? db
            .prepare(`
              SELECT b.bill_number, p.full_name as patient_name, b.bill_date, b.due_date, b.grace_until, b.total_amount, b.payment_status
              FROM bills b
              JOIN patients p ON p.id = b.patient_id
              WHERE b.payment_status = 'Pending'
              ORDER BY COALESCE(b.grace_until, b.due_date, b.bill_date) ASC
              LIMIT 20
            `)
            .all()
        : db
            .prepare(`
              SELECT b.bill_number, b.bill_date, b.due_date, b.grace_until, b.total_amount, b.payment_status
              FROM bills b
              WHERE b.patient_id = ? AND b.payment_status = 'Pending'
              ORDER BY COALESCE(b.grace_until, b.due_date, b.bill_date) ASC
            `)
            .all(user.id)
    ) as Array<{
      bill_number: string;
      patient_name?: string;
      bill_date: string;
      due_date: string | null;
      grace_until: string | null;
      total_amount: number;
      payment_status: string;
    }>;

    const overdueCount = rows.filter((r) => {
      const effectiveDue = r.grace_until || r.due_date;
      return effectiveDue && effectiveDue < today;
    }).length;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      uiAction: user.role === 'patient' ? { type: 'navigate', target: 'billing' } : undefined,
      reply:
        rows.length > 0
          ? lang === 'en'
            ? `Found ${rows.length} pending bill${rows.length === 1 ? '' : 's'}${overdueCount > 0 ? ` (${overdueCount} overdue — please settle via Cash or UPI)` : ''}.`
            : `${loc.pendingBills} (${rows.length})`
          : loc.noPendingBills,
      table:
        rows.length > 0
          ? {
              columns:
                user.role === 'admin'
                  ? ['Bill #', 'Patient', 'Due / Grace', 'Total', 'Status']
                  : ['Bill #', 'Due / Grace', 'Total', 'Status'],
              rows: rows.map((r) => {
                const effDue = r.grace_until
                  ? `${r.grace_until} (Grace)`
                  : r.due_date || r.bill_date;
                const overdueTag =
                  (r.grace_until || r.due_date || '') && (r.grace_until || r.due_date || '') < today
                    ? 'Overdue'
                    : r.payment_status;
                return user.role === 'admin'
                  ? [r.bill_number, r.patient_name || '', effDue, formatINR(r.total_amount), overdueTag]
                  : [r.bill_number, effDue, formatINR(r.total_amount), overdueTag];
              }),
            }
          : undefined,
    };
  }

  if (detected.intent === 'appointment_history') {
    const rows = (
      user.role === 'admin'
        ? db
            .prepare(`
              SELECT a.id, a.appointment_date, a.appointment_time, p.full_name as patient_name, d.full_name as doctor_name, a.status
              FROM appointments a
              JOIN patients p ON p.id = a.patient_id
              JOIN doctors d ON d.id = a.doctor_id
              ORDER BY a.appointment_date DESC, a.appointment_time DESC
              LIMIT 15
            `)
            .all()
        : db
            .prepare(`
              SELECT a.id, a.appointment_date, a.appointment_time, d.full_name as doctor_name, a.status
              FROM appointments a
              JOIN doctors d ON d.id = a.doctor_id
              WHERE a.patient_id = ?
              ORDER BY a.appointment_date DESC, a.appointment_time DESC
              LIMIT 15
            `)
            .all(user.id)
    ) as Array<{
      id: number;
      appointment_date: string;
      appointment_time: string;
      patient_name?: string;
      doctor_name: string;
      status: string;
    }>;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      reply:
        rows.length > 0
          ? `Showing the ${rows.length} most recent appointment${rows.length === 1 ? '' : 's'}.`
          : 'No appointments found yet.',
      table:
        rows.length > 0
          ? {
              columns:
                user.role === 'admin'
                  ? ['ID', 'Date', 'Time', 'Patient', 'Doctor', 'Status']
                  : ['ID', 'Date', 'Time', 'Doctor', 'Status'],
              rows: rows.map((r) =>
                user.role === 'admin'
                  ? [`#${r.id}`, r.appointment_date, r.appointment_time, r.patient_name || '', r.doctor_name, r.status]
                  : [`#${r.id}`, r.appointment_date, r.appointment_time, r.doctor_name, r.status]
              ),
            }
          : undefined,
    };
  }

  if (detected.intent === 'find_patient_appointment' && user.role === 'admin') {
    const q = `%${(detected.entities.searchTerm || '').toLowerCase()}%`;
    const rows = db
      .prepare(`
        SELECT a.id, a.appointment_date, a.appointment_time, p.full_name as patient_name, d.full_name as doctor_name, a.status
        FROM appointments a
        JOIN patients p ON p.id = a.patient_id
        JOIN doctors d ON d.id = a.doctor_id
        WHERE lower(p.full_name) LIKE ? OR lower(p.email) LIKE ?
        ORDER BY a.appointment_date DESC
        LIMIT 15
      `)
      .all(q, q) as Array<{
      id: number;
      appointment_date: string;
      appointment_time: string;
      patient_name: string;
      doctor_name: string;
      status: string;
    }>;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      reply:
        rows.length > 0
          ? `Found ${rows.length} appointment${rows.length === 1 ? '' : 's'} matching "${detected.entities.searchTerm}".`
          : `No appointments matched "${detected.entities.searchTerm}".`,
      table:
        rows.length > 0
          ? {
              columns: ['ID', 'Date', 'Time', 'Patient', 'Doctor', 'Status'],
              rows: rows.map((r) => [
                `#${r.id}`,
                r.appointment_date,
                r.appointment_time,
                r.patient_name,
                r.doctor_name,
                r.status,
              ]),
            }
          : undefined,
    };
  }

  if (detected.intent === 'my_room' && user.role === 'patient') {
    const rows = db
      .prepare(`
        SELECT r.room_number, r.room_type, a.admitted_at, a.discharged_at, a.status
        FROM admissions a
        JOIN rooms r ON r.id = a.room_id
        WHERE a.patient_id = ?
        ORDER BY a.admitted_at DESC
      `)
      .all(user.id) as Array<{
      room_number: string;
      room_type: string;
      admitted_at: string;
      discharged_at: string | null;
      status: string;
    }>;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      reply:
        rows.length > 0
          ? `You have ${rows.length} admission record${rows.length === 1 ? '' : 's'} on file.`
          : 'You do not currently have any room allocations or admission records.',
      table:
        rows.length > 0
          ? {
              columns: ['Room', 'Type', 'Admitted', 'Discharged', 'Status'],
              rows: rows.map((r) => [
                r.room_number,
                r.room_type,
                r.admitted_at,
                r.discharged_at || '—',
                r.status,
              ]),
            }
          : undefined,
    };
  }

  if (detected.intent === 'my_subscription' && user.role === 'patient') {
    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      reply: 'Subscription plans are no longer required at ROYALS Hospital. Every patient has full access to appointment booking, live queue tracking, rooms, and billing.',
    };
  }

  if (detected.intent === 'hospital_summary' && user.role === 'admin') {
    const patients = (db.prepare('SELECT COUNT(*) as c FROM patients').get() as { c: number }).c;
    const doctors = (db.prepare('SELECT COUNT(*) as c FROM doctors WHERE is_active = 1 AND is_confirmed = 1').get() as { c: number }).c;
    const pendingAppts = (db.prepare("SELECT COUNT(*) as c FROM appointments WHERE status = 'Pending'").get() as { c: number }).c;
    const availRooms = (db.prepare("SELECT COUNT(*) as c FROM rooms WHERE is_active = 1 AND status = 'Available'").get() as { c: number }).c;
    const pendingBills = (db.prepare("SELECT COUNT(*) as c FROM bills WHERE payment_status = 'Pending'").get() as { c: number }).c;

    return {
      intent: detected.intent,
      engine: 'rule_based',
      language: lang,
      reply: loc.summaryIntro,
      table: {
        columns: ['Metric', 'Value'],
        rows: [
          ['Registered patients', String(patients)],
          ['Active confirmed doctors', String(doctors)],
          ['Pending appointment requests', String(pendingAppts)],
          ['Available rooms', String(availRooms)],
          ['Pending bills', String(pendingBills)],
        ],
      },
    };
  }

  // Optional Gemini enhancement strictly for open-ended administrative guidance in the selected Indian language
  const ai = getGeminiClient();
  if (ai) {
    try {
      const doctorCount = (
        db.prepare('SELECT COUNT(*) as c FROM doctors WHERE is_active = 1 AND is_confirmed = 1').get() as { c: number }
      ).c;
      const doctorsInOp = (
        db.prepare('SELECT COUNT(*) as c FROM doctors WHERE is_active = 1 AND is_confirmed = 1 AND is_in_operation = 1').get() as { c: number }
      ).c;
      const pendingUsers =
        user.role === 'admin'
          ? (db.prepare("SELECT COUNT(*) as c FROM patients WHERE approval_status = 'Pending'").get() as { c: number }).c
          : 0;
      const contextSummary =
        user.role === 'admin'
          ? `Role: Single-hospital administrator. Active confirmed doctors: ${doctorCount}. Doctors in operation: ${doctorsInOp}. Pending patient approvals: ${pendingUsers}. Today: ${today}.`
          : `Role: Patient (${user.fullName}). Active confirmed doctors: ${doctorCount}. Doctors currently in operation: ${doctorsInOp}. Today: ${today}. Can only access own records. Can ask AI to book/cancel appointments, check bills, doctor operation status, or open portal tabs.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `${contextSummary}\nPreferred response language: ${LANGUAGE_LABELS[lang]}.\n\nUser request: ${message}`,
        system_instruction: `You are a helpful hands-free Personal AI Assistant inside ROYALS Hospital's portal. ALWAYS respond strictly in ${LANGUAGE_LABELS[lang]} using its native script (unless English is selected). Answer the user's question directly and concisely (2-3 sentences). Never diagnose medical conditions, prescribe medication, or invent database numbers or private emails. When relevant, tell the user what exact command they can speak or type (e.g., "Book appointment with Dr. Name tomorrow", "Where is the doctor in operation?", "Show my pending bills", "Open billing").`,
        store: false,
      });

      if (interaction.output_text?.trim()) {
        return {
          intent: 'help',
          engine: 'gemini_enhanced',
          language: lang,
          reply: interaction.output_text.trim(),
          disclaimer: loc.disclaimer,
        };
      }
    } catch {
      // Gracefully fall through to localized rule-based guidance when Gemini key/quota is unavailable
    }
  }

  return {
    intent: 'help',
    engine: 'rule_based',
    language: lang,
    reply: user.role === 'admin' ? loc.helpAdmin : loc.helpPatient,
    disclaimer: loc.disclaimer,
  };
}
