/**
 * i18n.js — CaterDesk v2
 * Language display: 'both' (English – मराठी), 'en', 'mr', 'hi' (Hinglish, 5.6.0) or 'hd' (Hindi in Devanagari, 6.6.0).
 *
 * Hindi (6.6.0, owner): the same idea as Hinglish, written in Devanagari: the English side, with the words in the list
 * below shown in Hindi. Phrases not in the list stay in English. Stored data, typed names, documents and WhatsApp
 * messages are never changed.
 *
 * Hinglish: the English side, with the words people use every day swapped for familiar Roman-script Hindi
 * ("Kharcha jodo", "Udhaar"). Same rewriting of text nodes, same originals: stored data, typed names, documents and
 * WhatsApp messages are never changed (they do not pass through here). Phrases not in the list stay in English.
 *
 * The app's copy is written as "English – मराठी" pairs, and stored data
 * (expense heads, event types, payment modes) uses the same form. Rather than
 * rewrite every string, a MutationObserver rewrites text nodes as they are
 * rendered, keeping the original so switching language is instant.
 *
 * Sentences that don't split cleanly use <span class="t-en"> / <span class="t-mr">,
 * shown or hidden by CSS on html[data-lang].
 * Anything inside [data-nl] (user-typed names, notes) is never touched.
 */

const KEY   = 'ffv2_lang';
const MODES = ['both', 'en', 'mr', 'hi', 'hd'];
const DEV   = /[ऀ-ॿ]/;
// "<English> – <Marathi>": English side has no Devanagari, Marathi side has some
const PAIR  = /^(\s*)([^ऀ-ॿ]*?\S)\s+–\s+(.*[ऀ-ॿ].*?)(\s*)$/s;

const HI = {
  'Home': 'Home',
  'Expenses': 'Kharche',
  'Today': 'Aaj',
  'Tomorrow': 'Kal',
  'Quick actions': 'Jaldi kaam',
  'New event': 'Naya event',
  'Add expense': 'Kharcha jodo',
  'Snap a bill': 'Bill ki photo lo',
  'Add vendor': 'Vendor jodo',
  'Quick event (small job)': 'Chhota event',
  'Quick event': 'Chhota event',
  'Pending work': 'Baaki kaam',
  'Nothing pending': 'Kuch baaki nahi',
  'Money overview': 'Paison ka hisaab',
  'Received': 'Mila',
  'Pending': 'Baaki',
  'Save': 'Save karo',
  'Cancel': 'Cancel karo',
  'Go back': 'Wapas jao',
  'Edit': 'Badlo',
  'Delete': 'Delete karo',
  'Share': 'Share karo',
  'Copy': 'Copy karo',
  'Back up': 'Backup lo',
  'What for': 'Kis liye',
  'More details': 'Aur details',
  'Added now': 'Abhi joda',
  'Paid now': 'Abhi diya',
  'On credit': 'Udhaar',
  'Paid': 'Diya',
  'Rate not set': 'Rate nahi dala',
  'Guests': 'Mehmaan',
  'Date': 'Tareekh',
  'Venue': 'Jagah',
  'Event name': 'Event ka naam',
  'Amount': 'Raqam',
  'For': 'Kis liye',
  'Notes': 'Notes',
  'Labour': 'Labour',
  'Labour sheet': 'Labour sheet',
  'Worker': 'Kaamgaar',
  'Contractor': 'Thekedaar',
  'By order': 'Order pe',
  'By shift': 'Shift pe',
  'Meal': 'Khana',
  'People': 'Log',
  'Dishes from the menu': 'Menu ki dishes',
  'Other work': 'Aur kaam',
  'Closing report': 'Hisaab report',
  'Guest count': 'Mehmaan ginti',
  'Final settlement': 'Final hisaab',
  'Find item': 'Item dhundo',
  'Usual items': 'Roz ke items',
  'Menu by meal': 'Khane ke hisaab se menu',
  'Add menu': 'Menu jodo',
  'Use these dishes': 'Ye dishes lo',
  'Contractors': 'Thekedaar',
  'Send list': 'List bhejo',
  'Pay': 'Pay karo',
  'Send on WhatsApp': 'WhatsApp pe bhejo',
  'I have sent it': 'Bhej diya',
  'Supplier confirmed': 'Supplier ne pakka kiya',
  "What's new": 'Naya kya hai',
  'Language': 'Bhasha',
  'Record costs': 'Kharche likho',
  'Expense': 'Kharcha',
  'What': 'Kya',
  'Place': 'Jagah',
  'Plates': 'Plates',
  'Received now ₹': 'Abhi mila ₹',
  'Bill ₹': 'Bill ₹',
  'Items already entered? Attach this bill': 'Items pehle likhe? Ye bill jodo',
  'To buy': 'Kharidna hai',
  'Order': 'Order karo',
  'Transport included': 'Bhada shaamil',
  'Note': 'Note',
  'Agreed ₹': 'Tay ₹',
  'Final ₹ (later)': 'Final ₹ (baad mein)',
  'Transport ₹': 'Bhada ₹',
  'Asked for (people)': 'Kitne bulaye',
  'How many came in each shift': 'Har shift mein kitne aaye',
  'Category': 'Category',
  'Supplier': 'Supplier',
  'Quantity': 'Kitna',
  'Unit': 'Unit',
  'Delivery date': 'Delivery ki tareekh',
  'Deliver by': 'Kab tak',
  'Delivery instructions': 'Delivery ki baat',
  'More items in this order': 'Isi order mein aur',
  'Contractor confirmed (no charge yet is fine)': 'Thekedaar ne haan kaha',
  'Requested': 'Maanga',
  'Confirmed': 'Pakka',
  'Charge agreed': 'Rate tay',
  'Final charge': 'Final rate',
  'Dismiss': 'Hatao',
  "See what's new": 'Naya dekho',
  'Current version': 'Abhi ka version',
  'Function sheet': 'Function sheet',
  'Payment plan': 'Payment plan',
  'Quote': 'Quotation',
  'Received by': 'Kaise mila',
  'Who does it': 'Kaun karega',
  // Items on the expense buttons (6.8.1); Boys, Ghati and Cook are said the same way
  'Grocery': 'Kirana', 'Other Grocery': 'Aur kirana', 'Vegetable': 'Sabzi', 'Fruits': 'Phal', 'Water': 'Paani', 'Milk & Dairy': 'Doodh-dahi', 'Ice': 'Baraf',
  'Pickle': 'Achaar', 'Sweet': 'Mithai', 'Dry Fruits': 'Mewa', 'Spices / Masala': 'Masale', 'Oil / Ghee': 'Tel / ghee', 'Coconut': 'Nariyal', 'Eggs': 'Ande',
  'Gas / Cylinder': 'Gas cylinder', 'Transport': 'Gaadi bhada', 'Water Tanker': 'Paani tanker', 'Rented Material': 'Kiraye ka saaman',
  'New Utensils': 'Naye bartan', 'Flowers / Decoration': 'Phool / sajawat', 'Cleaner / Washing': 'Safai / dhulai', 'Electricity Bill': 'Bijli bill', 'Rent': 'Kiraya',
  // 6.8.6: the client bill and its message
  'Final bill for the client': 'Client ka final bill', 'Bill for the client': 'Client ka bill', 'Subtotal': 'Sub-total', 'To give back': 'Wapas dena', 'Print / Save as PDF': 'Print / PDF save karo', 'Send the bill': 'Bill bhejo', 'Message language': 'Message ki bhasha', 'Message – you can change the words': 'Message – shabd badal sakte ho', 'No labour list': 'Labour list nahi',
  // Money words and the 6.8.5 texts
  'Pay vendors': 'Vendor ko dena', 'Meals total': 'Khane ka total', 'More': 'Aur', 'No events today or tomorrow': 'Aaj ya kal koi event nahi', 'Labour & cooks': 'Labour aur cook', 'Menu & orders': 'Menu aur order', 'Cost checks and tips': 'Kharche ki jaanch', 'Per plate and budget': 'Plate aur budget', 'Total': 'Kul',
  'Speak or type': 'Bolo ya likho', 'Payments received': 'Mile hue payment', 'Payments made': 'Diye hue payment', 'Contribution': 'Bachat', 'Margin': 'Bachat %', 'Contribution by event': 'Har event ki bachat',
  'Contribution / plate': 'Bachat / plate', 'Pending collections': 'Baaki vasooli', 'All payments collected': 'Saara payment mil gaya', 'No upcoming events': 'Aage koi event nahi', 'Bill for client': 'Client ka bill', 'Refund': 'Wapsi',
  'Remind': 'Yaad dilao', 'Send receipt': 'Raseed bhejo', 'Total bill': 'Kul bill', 'Total payable': 'Kul dena', 'Part paid': 'Kuch diya', 'Pay contractor': 'Thekedar ko do',
  'Biggest events': 'Sabse bade events', 'No payments yet': 'Abhi koi payment nahi', 'No expenses yet': 'Abhi koi kharcha nahi', 'Remove this meal': 'Yeh khana hatao', 'Photos': 'Photo', 'Supplied': 'Saamaan diya',
  // 6.10: unfinished entries
  'Not finished earlier': 'Pehle adhura', 'Continue': 'Aage badho', 'Correct the words above, then tap Understand again.': 'Upar ke shabd theek karo, phir Understand dabao.',
  // 6.9.0: simple labour
  'Amount ₹': 'Rakam ₹', 'For bill': 'Kaun sa bill', 'Oldest bills first': 'Purane bill pehle', 'Paying an earlier bill?': 'Pehle wala bill de rahe ho?', 'No, a new cost': 'Nahi, naya kharcha', 'Nothing is due to them on this event. The money goes to their oldest unpaid bill, or stays with them as an advance.': 'Is event ka unko kuch dena nahi hai. Paise purane bill mein lagenge ya advance rahenge.', 'Workers': 'Mazdoor', 'Worker type': 'Kaun se mazdoor', 'No contractor': 'Koi thekedaar nahi', 'Next day': 'Agla din', 'Loading': 'Loading', 'Morning': 'Subah', 'Evening': 'Shaam', 'Night': 'Raat', 'Paid ₹': 'Diya ₹', 'Paid now ₹': 'Abhi diya ₹', 'Paid on': 'Kab diya', 'Paid by': 'Kaise diya', 'Adjusted': 'Farak', 'Paid in advance': 'Advance diya', 'Bill not added': 'Bill baaki', 'Bill & pay': 'Bill aur payment', 'Adjust, all settled': 'Farak maano, hisaab pura', 'Keep as advance': 'Advance rakho', 'Pay the rest later': 'Baaki baad mein', 'Bill fully paid.': 'Bill pura diya.',
  'Tap what it was for': 'Kis liye tha, dabao'
};
/* Hindi (Devanagari), keyed by the English text exactly as the app shows it */
const HD = {
  'What for': 'किस लिए', 'More details': 'और जानकारी', 'Added now': 'अभी जोड़ा', 'How many people (optional)': 'कितने लोग', 'From (optional)': 'किससे',
  'Home': 'होम', 'Events': 'इवेंट', 'Expenses': 'खर्चे', 'Vendors': 'विक्रेता', 'Reports': 'रिपोर्ट',
  'Today': 'आज', 'Tomorrow': 'कल', 'Quick actions': 'जल्दी काम', 'New event': 'नया इवेंट', 'Add expense': 'खर्चा जोड़ें',
  'Snap a bill': 'बिल की फोटो लें', 'Add vendor': 'विक्रेता जोड़ें', 'Quick event (small job)': 'छोटा इवेंट', 'Quick event': 'छोटा इवेंट',
  'Speak or type': 'बोलें या लिखें', 'Pending work': 'बाकी काम', 'Nothing pending': 'कुछ बाकी नहीं', 'Money overview': 'पैसों का हिसाब',
  'Received': 'मिला', 'Pending': 'बाकी', 'Save': 'सेव करें', 'Cancel': 'रद्द करें', 'Go back': 'वापस जाएँ', 'Edit': 'बदलें',
  'Delete': 'हटाएँ', 'Remove': 'हटाएँ', 'Share': 'शेयर करें', 'Copy': 'कॉपी करें', 'Back up': 'बैकअप लें', 'Paid now': 'अभी दिया',
  'On credit': 'उधार', 'Paid': 'दिया', 'Rate not set': 'रेट नहीं डाला', 'Guests': 'मेहमान', 'Date': 'तारीख', 'Time': 'समय',
  'Venue': 'जगह', 'Event': 'इवेंट', 'Event name': 'इवेंट का नाम', 'Amount': 'रकम', 'For': 'किसके लिए', 'Notes': 'नोट', 'Note': 'नोट',
  'Labour': 'मज़दूर', 'Labour sheet': 'मज़दूर शीट', 'Worker': 'कामगार', 'Contractor': 'ठेकेदार', 'Contractors': 'ठेकेदार',
  'By order': 'ऑर्डर पर', 'By shift': 'शिफ्ट पर', 'Meal': 'खाना', 'Meals': 'खाने', 'People': 'लोग', 'Dishes': 'पकवान',
  'Dishes from the menu': 'मेनू के पकवान', 'Other work': 'और काम', 'Closing report': 'हिसाब रिपोर्ट', 'Guest count': 'मेहमान गिनती',
  'Final settlement': 'फ़ाइनल हिसाब', 'Find item': 'आइटम ढूँढें', 'Usual items': 'रोज़ के आइटम', 'Menu': 'मेनू', 'Menus': 'मेनू',
  'Menu by meal': 'खाने के हिसाब से मेनू', 'Add menu': 'मेनू जोड़ें', 'Save menu': 'मेनू सेव करें', 'Use these dishes': 'ये पकवान लें',
  'Send list': 'लिस्ट भेजें', 'Pay': 'पैसे दें', 'Send on WhatsApp': 'WhatsApp पर भेजें', 'I have sent it': 'भेज दिया',
  'Supplier confirmed': 'सप्लायर ने पक्का किया', "What's new": 'नया क्या है', "See what's new": 'नया देखें', 'Language': 'भाषा',
  'Record costs': 'खर्चे लिखें', 'Expense': 'खर्चा', 'Record expense': 'खर्चा लिखें', 'What': 'क्या', 'Place': 'जगह', 'Plates': 'प्लेट',
  'Received now ₹': 'अभी मिला ₹', 'Bill ₹': 'बिल ₹', 'Items already entered? Attach this bill': 'आइटम पहले लिखे? यह बिल जोड़ें',
  'To buy': 'खरीदना है', 'Order': 'ऑर्डर', 'Orders': 'ऑर्डर', 'Transport included': 'भाड़ा शामिल', 'Agreed ₹': 'तय ₹',
  'Final ₹ (later)': 'फ़ाइनल ₹ (बाद में)', 'Transport ₹': 'भाड़ा ₹', 'Asked for (people)': 'कितने बुलाए',
  'How many came in each shift': 'हर शिफ्ट में कितने आए', 'Category': 'कैटेगरी', 'Supplier': 'सप्लायर', 'Quantity': 'मात्रा',
  'Unit': 'यूनिट', 'Delivery date': 'डिलीवरी की तारीख', 'Deliver by': 'कब तक', 'Delivery instructions': 'डिलीवरी की बात',
  'More items in this order': 'इसी ऑर्डर में और', 'Contractor confirmed (no charge yet is fine)': 'ठेकेदार ने हाँ कहा',
  'Requested': 'माँगा', 'Confirmed': 'पक्का', 'Charge agreed': 'रेट तय', 'Final charge': 'फ़ाइनल रेट', 'Dismiss': 'हटाएँ',
  'Current version': 'अभी का वर्ज़न', 'Function sheet': 'फंक्शन शीट', 'Payment plan': 'पेमेंट प्लान', 'Quote': 'कोटेशन',
  'Received by': 'कैसे मिला', 'Who does it': 'कौन करेगा', 'Vendor': 'विक्रेता', 'Vendor name': 'विक्रेता का नाम', 'Phone': 'फ़ोन',
  'Mode': 'तरीका', 'Payment': 'पेमेंट', 'Payment received': 'पेमेंट मिला', 'Save payment': 'पेमेंट सेव करें', 'Pay vendor': 'विक्रेता को पैसे दें',
  'You owe vendors': 'विक्रेताओं को देना है', 'Pending collections': 'बाकी वसूली', 'Total spent': 'कुल खर्च', 'Item': 'आइटम',
  'Instructions': 'निर्देश', 'Message language': 'संदेश की भाषा', 'Labour order': 'मज़दूर ऑर्डर', 'Labour orders': 'मज़दूर ऑर्डर',
  'Labour contractor': 'मज़दूर ठेकेदार', 'Save sheet': 'शीट सेव करें', 'Save order': 'ऑर्डर सेव करें', 'Save event': 'इवेंट सेव करें',
  'Save vendor': 'विक्रेता सेव करें', 'Save & send': 'सेव करके भेजें', 'Plan': 'योजना', 'Attendance': 'हाज़िरी', 'Costs': 'खर्च',
  'Lunch': 'दोपहर का खाना', 'Dinner': 'रात का खाना', 'Breakfast': 'नाश्ता', 'High tea': 'हाई टी', 'Late night': 'देर रात',
  'Morning': 'सुबह', 'Evening': 'शाम', 'Night': 'रात', 'Full day': 'पूरा दिन', 'Loading': 'लोडिंग', 'Late': 'लेट',
  'Workers by shift': 'शिफ्ट वाले मज़दूर', 'Cooks by order': 'ऑर्डर वाले रसोइए', 'Fare and fees': 'भाड़ा और फ़ीस',
  '+ Workers': '+ मज़दूर', '+ Cook by order': '+ रसोइया', '+ Fare / fee': '+ भाड़ा / फ़ीस', 'Send menu': 'मेनू भेजें',
  'Send menu to cook': 'रसोइए को मेनू भेजें', 'Whole menu': 'पूरा मेनू', 'Only their dishes': 'सिर्फ़ उनके पकवान', 'Cooks': 'रसोइए',
  'Add': 'जोड़ें', 'Settings': 'सेटिंग', 'Theme': 'थीम', 'Business details': 'बिज़नेस की जानकारी', 'Contacts': 'संपर्क',
  'Search': 'खोजें', 'Close': 'बंद करें', 'Done': 'हो गया', 'Next': 'आगे', 'Back': 'पीछे', 'Yes': 'हाँ', 'No': 'नहीं',
  'Total': 'कुल', 'Due': 'देना', 'Balance': 'बाकी', 'Client': 'ग्राहक', 'Upcoming': 'आने वाले', 'Past': 'पुराने', 'All': 'सब',
  'Open order': 'ऑर्डर खोलें', 'Make order': 'ऑर्डर बनाएँ', 'Mark sent': 'भेजा हुआ मानें', 'Not sent yet': 'अभी नहीं भेजा',
  // Items on the expense buttons (6.8.1)
  'Grocery': 'किराना', 'Other Grocery': 'और किराना', 'Vegetable': 'सब्ज़ी', 'Fruits': 'फल', 'Juice': 'जूस', 'Water': 'पानी', 'Milk & Dairy': 'दूध-दही', 'Ice': 'बर्फ़', 'Bread': 'ब्रेड',
  'Pickle': 'अचार', 'Sweet': 'मिठाई', 'Dry Fruits': 'मेवा', 'Spices / Masala': 'मसाले', 'Oil / Ghee': 'तेल / घी', 'Banana Leaves': 'केले के पत्ते', 'Coconut': 'नारियल',
  'Papad / Fryums': 'पापड़', 'Farsan / Namkeen': 'नमकीन', 'Eggs': 'अंडे', 'Bakery': 'बेकरी', 'Ice Cream': 'आइसक्रीम',
  'Boys': 'बॉयज़', 'Ghati': 'घाटी', 'Cook': 'रसोइया', 'Chinese Cook': 'चाइनीज़ रसोइया', 'Specialist Cook': 'स्पेशल रसोइया', 'Helper Staff': 'हेल्पर', 'Cleaner / Washing': 'सफ़ाई / धुलाई',
  'Supervisor': 'सुपरवाइज़र', 'Manager': 'मैनेजर', 'House Keeping': 'हाउसकीपिंग', 'Security': 'सिक्योरिटी', 'Gas / Cylinder': 'गैस सिलेंडर', 'Transport': 'गाड़ी भाड़ा', 'Fuel / Diesel': 'डीज़ल',
  'Rented Material': 'किराए का सामान', 'Disposable': 'डिस्पोज़ेबल', 'New Utensils': 'नए बर्तन', 'Generator / Power': 'जनरेटर / बिजली', 'Water Tanker': 'पानी टैंकर',
  'Charcoal / Firewood': 'कोयला / लकड़ी', 'Flowers / Decoration': 'फूल / सजावट', 'Cleaning Material': 'सफ़ाई का सामान', 'Rent': 'किराया', 'Electricity Bill': 'बिजली बिल',
  // 6.8.6: the client bill and its message
  'Final bill for the client': 'ग्राहक का फ़ाइनल बिल', 'Bill for the client': 'ग्राहक का बिल', 'Subtotal': 'उप-योग', 'To give back': 'लौटाना है', 'Print / Save as PDF': 'प्रिंट / PDF सेव करें', 'Send the bill': 'बिल भेजें', 'Message – you can change the words': 'संदेश – शब्द बदल सकते हैं', 'No labour list': 'मज़दूर सूची नहीं',
  // Money words and the 6.8.5 texts
  'Pay vendors': 'विक्रेताओं को देना', 'Meals total': 'खाने का कुल', 'More': 'और', 'No events today or tomorrow': 'आज या कल कोई इवेंट नहीं', 'Labour & cooks': 'मज़दूर और रसोइए', 'Menu & orders': 'मेनू और ऑर्डर', 'Cost checks and tips': 'खर्चे की जाँच', 'Per plate and budget': 'प्लेट और बजट', 'Credit note': 'क्रेडिट नोट',
  'Bill': 'बिल', 'Payments received': 'मिले हुए पेमेंट', 'Payments made': 'दिए हुए पेमेंट', 'Contribution': 'बचत', 'Margin': 'बचत %', 'Contribution by event': 'हर इवेंट की बचत',
  'Contribution / plate': 'बचत / प्लेट', 'All payments collected': 'सारा पेमेंट मिल गया', 'No upcoming events': 'आगे कोई इवेंट नहीं', 'Final bill': 'फ़ाइनल बिल', 'Bill for client': 'ग्राहक का बिल', 'Refund': 'वापसी',
  'Remind': 'याद दिलाएँ', 'Send receipt': 'रसीद भेजें', 'Total bill': 'कुल बिल', 'Total payable': 'कुल देना', 'Part paid': 'कुछ दिया', 'Pay contractor': 'ठेकेदार को दें',
  'Biggest events': 'सबसे बड़े इवेंट', 'No payments yet': 'अभी कोई पेमेंट नहीं', 'No expenses yet': 'अभी कोई खर्चा नहीं', 'Remove this meal': 'यह खाना हटाएँ', 'Photos': 'फोटो', 'Supplied': 'सामान दिया',
  // 6.10: unfinished entries
  'Not finished earlier': 'पहले अधूरा', 'Continue': 'आगे बढ़ें', 'Correct the words above, then tap Understand again.': 'ऊपर के शब्द ठीक करें, फिर दोबारा दबाएँ।',
  // 6.9.0: simple labour
  'Amount ₹': 'रकम ₹', 'For bill': 'कौन सा बिल', 'Oldest bills first': 'पुराने बिल पहले', 'Paying an earlier bill?': 'पहले वाला बिल दे रहे हैं?', 'No, a new cost': 'नहीं, नया खर्च', 'Nothing is due to them on this event. The money goes to their oldest unpaid bill, or stays with them as an advance.': 'इस इवेंट का उन्हें कुछ देना नहीं है। पैसे पुराने बिल में लगेंगे या एडवांस रहेंगे।', 'Workers': 'मज़दूर', 'Worker type': 'कौन से मज़दूर', 'No contractor': 'कोई ठेकेदार नहीं', 'Next day': 'अगला दिन', 'Paid ₹': 'दिया ₹', 'Paid now ₹': 'अभी दिया ₹', 'Paid on': 'कब दिया', 'Paid by': 'कैसे दिया', 'Adjusted': 'फ़र्क', 'Paid in advance': 'एडवांस दिया', 'Bill not added': 'बिल बाकी', 'Bill & pay': 'बिल और पेमेंट', 'Adjust, all settled': 'फ़र्क मानें, हिसाब पूरा', 'Keep as advance': 'एडवांस रखें', 'Pay the rest later': 'बाकी बाद में', 'Bill fully paid.': 'बिल पूरा दिया।',
  'Tap what it was for': 'किस लिए था, दबाएँ'
};
const hd = s => Object.hasOwn(HD, s) ? HD[s] : s;
const hi = s => Object.hasOwn(HI, s) ? HI[s] : s;
// A whole text node of plain English ("Save") or the English side of a pair ("Save – जतन"), spacing kept
function hinglish(text, f = hi) {
  const m = PAIR.exec(text);
  if (m) return m[1] + f(m[2]) + m[4];
  const t = /^(\s*)(.*?)(\s*)$/s.exec(text);
  return t[1] + f(t[2]) + t[3];
}

let mode = 'en';   // default until the user picks a language in Settings
const originals = new WeakMap();   // text node → original "English – मराठी" string

export function L(text) {
  if (mode === 'hi' && text) return hinglish(text);
  if (mode === 'hd' && text) return hinglish(text, hd);
  if (mode === 'both' || !text || !DEV.test(text)) return text;
  const m = PAIR.exec(text);
  if (!m) return text;
  return m[1] + (mode === 'en' ? m[2] : m[3]) + m[4];
}

function skip(node) {
  const p = node.parentElement;
  return !p || p.closest('[data-nl], script, style, textarea');
}

function fixNode(node) {
  if (skip(node)) return;
  let orig = originals.get(node);
  // The app changed this node's text since we last saw it → that's the new original
  if (orig === undefined || node.data !== L(orig)) { orig = node.data; originals.set(node, orig); }
  const want = L(orig);
  if (node.data !== want) node.data = want;
}

function walk(root) {
  if (root.nodeType === Node.TEXT_NODE) { fixNode(root); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n; while ((n = w.nextNode())) fixNode(n);
}

export function initLang() {
  try { const s = localStorage.getItem(KEY); if (MODES.includes(s)) mode = s; } catch {}
  document.documentElement.dataset.lang = mode;
  walk(document.body);
  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'characterData') fixNode(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}

export function getLang() { return mode; }

export function setLang(next) {
  if (!MODES.includes(next)) return;
  mode = next;
  document.documentElement.dataset.lang = mode;
  try { localStorage.setItem(KEY, mode); } catch {}
  // Re-derive every node from its stored original
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (skip(n)) continue;
    const orig = originals.get(n);
    if (orig !== undefined) n.data = L(orig); else fixNode(n);
  }
}
