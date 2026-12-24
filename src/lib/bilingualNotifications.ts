export interface BilingualTextPair {
  en: string;
  ur: string;
}

export interface BilingualNotificationPayload {
  titleEn: string;
  titleUr: string;
  messageEn: string;
  messageUr: string;
}

export type BilingualNotificationCategory =
  | 'order_new'
  | 'order_confirmed'
  | 'order_cancelled'
  | 'order_shipped'
  | 'order_delivered'
  | 'payment_received'
  | 'payment_pending'
  | 'payment_successful'
  | 'delivery_update'
  | 'complaint_received'
  | 'complaint_resolved'
  | 'complaint_update'
  | 'account_created'
  | 'account_registration'
  | 'account_approved'
  | 'account_approval'
  | 'account_rejected'
  | 'login_alert'
  | 'security_alert'
  | 'account_security'
  | 'new_message'
  | 'employee_activity'
  | 'shop_activity'
  | 'admin_announcement'
  | 'referral_registered'
  | 'referral_reward'
  | 'promotional'
  | 'system_update';

export const BILINGUAL_TEMPLATES: Record<
  BilingualNotificationCategory,
  BilingualNotificationPayload
> = {
  order_new: {
    titleEn: 'New Order Received',
    titleUr: 'نیا آرڈر موصول ہوا ہے',
    messageEn: 'A new order has been placed and is ready for review.',
    messageUr: 'ایک نیا آرڈر موصول ہو گیا ہے اور جائزے کے لیے تیار ہے۔',
  },
  order_confirmed: {
    titleEn: 'Order Confirmed',
    titleUr: 'آرڈر کنفرم ہو گیا ہے',
    messageEn: 'Your order has been successfully confirmed.',
    messageUr: 'آپ کا آرڈر کامیابی سے کنفرم ہو گیا ہے۔',
  },
  order_cancelled: {
    titleEn: 'Order Cancelled',
    titleUr: 'آرڈر منسوخ کر دیا گیا ہے',
    messageEn: 'This order has been cancelled and records have been updated.',
    messageUr: 'یہ آرڈر منسوخ کر دیا گیا ہے اور ریکارڈ اپڈیٹ ہو گیا ہے۔',
  },
  order_shipped: {
    titleEn: 'Order Shipped',
    titleUr: 'آرڈر روانہ کر دیا گیا ہے',
    messageEn: 'Your order has been shipped and is on its way to you.',
    messageUr: 'آپ کا آرڈر روانہ کر دیا گیا ہے اور راستے میں ہے۔',
  },
  order_delivered: {
    titleEn: 'Order Delivered',
    titleUr: 'آرڈر ڈیلیور ہو گیا ہے',
    messageEn: 'Your order has been delivered successfully. Thank you for shopping with us.',
    messageUr: 'آپ کا آرڈر کامیابی سے ڈیلیور ہو گیا ہے۔ خریداری کا شکریہ۔',
  },
  payment_received: {
    titleEn: 'Payment Received',
    titleUr: 'ادائیگی موصول ہو گئی ہے',
    messageEn: 'Your payment has been received.',
    messageUr: 'آپ کی ادائیگی موصول ہو گئی ہے۔',
  },
  payment_pending: {
    titleEn: 'Payment Pending',
    titleUr: 'ادائیگی زیر التوا ہے',
    messageEn: 'Your payment is pending verification. Please wait for approval.',
    messageUr: 'آپ کی ادائیگی کی تصدیق زیر التوا ہے۔ براہِ کرم منظوری کا انتظار کریں۔',
  },
  payment_successful: {
    titleEn: 'Payment Successful',
    titleUr: 'ادائیگی کامیاب ہو گئی ہے',
    messageEn: 'Your payment has been completed and verified successfully.',
    messageUr: 'آپ کی ادائیگی کامیابی سے مکمل اور تصدیق ہو گئی ہے۔',
  },
  delivery_update: {
    titleEn: 'Delivery Update',
    titleUr: 'ڈیلیوری کی تازہ صورتحال',
    messageEn: 'Your order delivery status has been updated.',
    messageUr: 'آپ کے آرڈر کی ڈیلیوری کی صورتحال اپڈیٹ کر دی گئی ہے۔',
  },
  complaint_received: {
    titleEn: 'Complaint Received',
    titleUr: 'شکایت موصول ہو گئی ہے',
    messageEn: 'Your complaint has been received and our support team is reviewing it.',
    messageUr: 'آپ کی شکایت موصول ہو گئی ہے اور ہماری ٹیم اس کا جائزہ لے رہی ہے۔',
  },
  complaint_resolved: {
    titleEn: 'Complaint Resolved',
    titleUr: 'شکایت حل ہو گئی ہے',
    messageEn: 'Your complaint has been resolved. Please let us know if you need further help.',
    messageUr: 'آپ کی شکایت حل کر دی گئی ہے۔ مزید مدد کے لیے ہم سے رابطہ کریں۔',
  },
  complaint_update: {
    titleEn: 'Complaint Update',
    titleUr: 'شکایت کی تازہ صورتحال',
    messageEn: 'There is an update on your submitted complaint ticket.',
    messageUr: 'آپ کی جمع کرائی گئی شکایت کے بارے میں نئی اپڈیٹ موجود ہے۔',
  },
  account_created: {
    titleEn: 'Account Created',
    titleUr: 'اکاؤنٹ بن گیا ہے',
    messageEn: 'Your Muzammil Collection account has been created successfully.',
    messageUr: 'آپ کا مزمل کلیکشن اکاؤنٹ کامیابی سے بن گیا ہے۔',
  },
  account_registration: {
    titleEn: 'Account Registration',
    titleUr: 'اکاؤنٹ رجسٹریشن مکمل',
    messageEn: 'Your account registration was completed successfully.',
    messageUr: 'آپ کے اکاؤنٹ کی رجسٹریشن کامیابی سے مکمل ہو گئی ہے۔',
  },
  account_approved: {
    titleEn: 'Account Approved',
    titleUr: 'اکاؤنٹ منظور ہو گیا ہے',
    messageEn: 'Congratulations! Your account has been approved and is now active.',
    messageUr: 'مبارک ہو! آپ کا اکاؤنٹ منظور کر کے فعال کر دیا گیا ہے۔',
  },
  account_approval: {
    titleEn: 'Account Approval',
    titleUr: 'اکاؤنٹ کی منظوری',
    messageEn: 'Your account approval status has been updated.',
    messageUr: 'آپ کے اکاؤنٹ کی منظوری کی صورتحال اپڈیٹ کر دی گئی ہے۔',
  },
  account_rejected: {
    titleEn: 'Account Rejected',
    titleUr: 'اکاؤنٹ مسترد کر دیا گیا ہے',
    messageEn: 'Your account request could not be approved at this time. Please contact support.',
    messageUr: 'فی الحال آپ کے اکاؤنٹ کی درخواست منظور نہیں ہو سکی۔ براہِ کرم سپورٹ سے رابطہ کریں۔',
  },
  login_alert: {
    titleEn: 'Login Alert',
    titleUr: 'لاگ ان الرٹ',
    messageEn: 'A new login was detected on your account.',
    messageUr: 'آپ کے اکاؤنٹ میں ایک نیا لاگ ان ریکارڈ ہوا ہے۔',
  },
  security_alert: {
    titleEn: 'Security Alert',
    titleUr: 'سیکیورٹی الرٹ',
    messageEn: 'An important security event occurred on your account. Please review it immediately.',
    messageUr: 'آپ کے اکاؤنٹ پر ایک اہم سیکیورٹی سرگرمی ہوئی ہے۔ براہِ کرم فوراً جائزہ لیں۔',
  },
  account_security: {
    titleEn: 'Account Security Alert',
    titleUr: 'اکاؤنٹ سیکیورٹی اطلاع',
    messageEn: 'A security event occurred on your account. Please review it.',
    messageUr: 'آپ کے اکاؤنٹ پر ایک سیکیورٹی سرگرمی ہوئی ہے۔ براہِ کرم اس کا جائزہ لیں۔',
  },
  new_message: {
    titleEn: 'New Message',
    titleUr: 'نیا پیغام موصول ہوا ہے',
    messageEn: 'You have received a new message. Open the app to read it.',
    messageUr: 'آپ کو ایک نیا پیغام موصول ہوا ہے۔ پڑھنے کے لیے ایپ کھولیں۔',
  },
  employee_activity: {
    titleEn: 'Employee Notification',
    titleUr: 'ملازم کی اطلاع',
    messageEn: 'A new employee activity has been recorded for your shop.',
    messageUr: 'آپ کی دکان کے لیے ملازم کی نئی سرگرمی ریکارڈ کی گئی ہے۔',
  },
  shop_activity: {
    titleEn: 'Shop Notification',
    titleUr: 'دکان کی اطلاع',
    messageEn: 'Your shop profile or operational status has been updated.',
    messageUr: 'آپ کی دکان کا پروفائل یا صورتحال اپڈیٹ کر دی گئی ہے۔',
  },
  admin_announcement: {
    titleEn: 'Admin Announcement',
    titleUr: 'ایڈمن کا اعلان',
    messageEn: 'An official announcement has been published by the platform administrator.',
    messageUr: 'پلیٹ فارم ایڈمن کی جانب سے ایک باضابطہ اعلان جاری کیا گیا ہے۔',
  },
  referral_registered: {
    titleEn: 'New Referral Registration',
    titleUr: 'نئی ریفرل رجسٹریشن',
    messageEn: 'A new user has registered using your referral link.',
    messageUr: 'ایک نیا صارف آپ کے ریفرل لنک کے ذریعے رجسٹر ہو گیا ہے۔',
  },
  referral_reward: {
    titleEn: 'Referral Notification',
    titleUr: 'ریفرل انعام کی اطلاع',
    messageEn: 'Your referral reward status has been updated by the administrator.',
    messageUr: 'ایڈمن نے آپ کے ریفرل انعام کی صورتحال اپڈیٹ کر دی ہے۔',
  },
  promotional: {
    titleEn: 'Special Offer & Promotion',
    titleUr: 'خصوصی پیشکش اور آفر',
    messageEn: 'New discounts and promotional offers are now live on Muzammil Collection.',
    messageUr: 'مزمل کلیکشن پر نئی رعایتیں اور خصوصی پیشکشیں دستیاب ہیں۔',
  },
  system_update: {
    titleEn: 'System Update',
    titleUr: 'سسٹم اپڈیٹ',
    messageEn: 'An important system update is available for Muzammil Collection.',
    messageUr: 'مزمل کلیکشن کے لیے ایک اہم سسٹم اپڈیٹ دستیاب ہے۔',
  },
};

export const ALL_BILINGUAL_CATEGORIES: BilingualNotificationCategory[] = Object.keys(
  BILINGUAL_TEMPLATES
) as BilingualNotificationCategory[];

const MESSAGE_TRANSLATION_RULES: Array<{ test: RegExp; en: string; ur: string }> = [
  {
    test: /notification preferences saved|نوٹیفکیشن ترجیحات محفوظ/i,
    en: 'Notification preferences saved.',
    ur: 'نوٹیفکیشن ترجیحات محفوظ ہو گئیں۔',
  },
  {
    test: /all notifications marked read|تمام اطلاعات پڑھی ہوئی/i,
    en: 'All notifications marked read.',
    ur: 'تمام اطلاعات پڑھی ہوئی مارک ہو گئیں۔',
  },
  {
    test: /order has been.*confirmed|order confirmed|order accepted|آرڈر.*کنفرم|آرڈر منظور/i,
    en: 'Your order has been successfully confirmed.',
    ur: 'آپ کا آرڈر کامیابی سے کنفرم ہو گیا ہے۔',
  },
  {
    test: /order.*shipped|dispatched|آرڈر روانہ|بھیج دیا/i,
    en: 'Your order has been shipped and is on its way.',
    ur: 'آپ کا آرڈر روانہ کر دیا گیا ہے اور راستے میں ہے۔',
  },
  {
    test: /order.*delivered|آرڈر ڈیلیور/i,
    en: 'Your order has been delivered successfully.',
    ur: 'آپ کا آرڈر کامیابی سے ڈیلیور ہو گیا ہے۔',
  },
  {
    test: /order.*cancelled|order.*canceled|آرڈر.*منسوخ/i,
    en: 'Order has been cancelled.',
    ur: 'آرڈر منسوخ کر دیا گیا ہے۔',
  },
  {
    test: /new order|order placed|آرڈر موصول/i,
    en: 'A new order has been received.',
    ur: 'ایک نیا آرڈر موصول ہو گیا ہے۔',
  },
  {
    test: /payment successful|payment.*verified|payment.*completed|ادائیگی کامیاب|ادائیگی کی تصدیق/i,
    en: 'Your payment has been completed and verified successfully.',
    ur: 'آپ کی ادائیگی کامیابی سے مکمل اور تصدیق ہو گئی ہے۔',
  },
  {
    test: /payment.*approved|payment.*received|ادائیگی موصول|ادائیگی منظور/i,
    en: 'Your payment has been received.',
    ur: 'آپ کی ادائیگی موصول ہو گئی ہے۔',
  },
  {
    test: /payment.*submitted|payment.*pending|ادائیگی.*جمع|زیر التوا/i,
    en: 'Your payment is pending verification. Please wait for approval.',
    ur: 'آپ کی ادائیگی کی تصدیق زیر التوا ہے۔ براہِ کرم منظوری کا انتظار کریں۔',
  },
  {
    test: /delivery otp|ڈیلیوری او ٹی پی|ڈیلیوری otp/i,
    en: 'Delivery OTP update received.',
    ur: 'ڈیلیوری او ٹی پی کی اطلاع موصول ہوئی ہے۔',
  },
  {
    test: /delivery.*failed|ناکام.*ڈیلیوری/i,
    en: 'Delivery attempt was unsuccessful. Please check order details.',
    ur: 'ڈیلیوری کی کوشش ناکام ہوئی ہے۔ براہِ کرم آرڈر کی تفصیلات دیکھیں۔',
  },
  {
    test: /delivery|ڈیلیوری/i,
    en: 'Your order delivery status has been updated.',
    ur: 'آپ کے آرڈر کی ڈیلیوری کی صورتحال اپڈیٹ کر دی گئی ہے۔',
  },
  {
    test: /complaint.*resolved|شکایت حل/i,
    en: 'Your complaint has been resolved.',
    ur: 'آپ کی شکایت حل کر دی گئی ہے۔',
  },
  {
    test: /complaint.*received|complaint.*submitted|شکایت موصول|شکایت جمع/i,
    en: 'Your complaint has been received and is under review.',
    ur: 'آپ کی شکایت موصول ہو گئی ہے اور جائزہ لیا جا رہا ہے۔',
  },
  {
    test: /complaint|شکایت/i,
    en: 'Complaint status updated.',
    ur: 'شکایت کی صورتحال اپڈیٹ کر دی گئی ہے۔',
  },
  {
    test: /account created|account registered|اکاؤنٹ بن گیا|اکاؤنٹ رجسٹریشن/i,
    en: 'Your account has been created successfully.',
    ur: 'آپ کا اکاؤنٹ کامیابی سے بن گیا ہے۔',
  },
  {
    test: /account approved|join request approved|اکاؤنٹ منظور|درخواست منظور/i,
    en: 'Your account has been approved successfully.',
    ur: 'آپ کا اکاؤنٹ کامیابی سے منظور ہو گیا ہے۔',
  },
  {
    test: /account rejected|join request declined|اکاؤنٹ مسترد|درخواست مسترد/i,
    en: 'Your account request was rejected.',
    ur: 'آپ کے اکاؤنٹ کی درخواست مسترد کر دی گئی ہے۔',
  },
  {
    test: /new login|login alert|signed in|لاگ ان الرٹ|نیا لاگ ان/i,
    en: 'A new login was detected on your account.',
    ur: 'آپ کے اکاؤنٹ میں ایک نیا لاگ ان ریکارڈ ہوا ہے۔',
  },
  {
    test: /security alert|password changed|suspicious|سیکیورٹی الرٹ|پاسورڈ تبدیل/i,
    en: 'Security alert: please review recent activity on your account.',
    ur: 'سیکیورٹی الرٹ: براہِ کرم اپنے اکاؤنٹ کی حالیہ سرگرمی کا جائزہ لیں۔',
  },
  {
    test: /new message|نیا پیغام/i,
    en: 'You have received a new message.',
    ur: 'آپ کو ایک نیا پیغام موصول ہوا ہے۔',
  },
  {
    test: /employee|ملازم/i,
    en: 'Employee notification recorded for your shop.',
    ur: 'آپ کی دکان کے لیے ملازم کی اطلاع ریکارڈ کی گئی ہے۔',
  },
  {
    test: /promo|offer|discount|آفر|رعایت|پیشکش/i,
    en: 'New promotional offer is available on Muzammil Collection.',
    ur: 'مزمل کلیکشن پر نئی خصوصی پیشکش دستیاب ہے۔',
  },
  {
    test: /announcement|اعلان/i,
    en: 'New official announcement from the platform administrator.',
    ur: 'پلیٹ فارم ایڈمن کی جانب سے نیا باضابطہ اعلان جاری ہوا ہے۔',
  },
  {
    test: /referral link copied|app link copied|لنک کاپی/i,
    en: 'App referral link copied to clipboard.',
    ur: 'ایپ کا ریفرل لنک کاپی کر لیا گیا ہے۔',
  },
  {
    test: /referral code copied|ریفرل کوڈ کاپی/i,
    en: 'Referral code copied to clipboard.',
    ur: 'ریفرل کوڈ کاپی کر لیا گیا ہے۔',
  },
  {
    test: /shop connection code copied/i,
    en: 'Shop connection code copied.',
    ur: 'دکان کا کنکشن کوڈ کاپی کر لیا گیا ہے۔',
  },
  {
    test: /referral.*shared|app shared|شیئر/i,
    en: 'Muzammil Collection app link shared successfully.',
    ur: 'مزمل کلیکشن ایپ کا لنک کامیابی سے شیئر کر دیا گیا ہے۔',
  },
  {
    test: /referral.*updated|referral.*review|ریفرل/i,
    en: 'Referral record has been updated.',
    ur: 'ریفرل ریکارڈ اپڈیٹ کر دیا گیا ہے۔',
  },
  {
    test: /approved|منظور/i,
    en: 'Action approved successfully.',
    ur: 'درخواست کامیابی سے منظور ہو گئی ہے۔',
  },
  {
    test: /rejected|declined|مسترد/i,
    en: 'Request was declined.',
    ur: 'درخواست مسترد کر دی گئی ہے۔',
  },
  {
    test: /offline|reconnecting|انٹرنیٹ/i,
    en: 'Connection is temporarily offline. Reconnecting automatically.',
    ur: 'انٹرنیٹ کنکشن عارضی طور پر بند ہے۔ دوبارہ رابطہ کیا جا رہا ہے۔',
  },
  {
    test: /suspended|revoked|معطل|بند/i,
    en: 'Account security notice: access status updated.',
    ur: 'اکاؤنٹ سیکیورٹی اطلاع: رسائی کی صورتحال اپڈیٹ کر دی گئی ہے۔',
  },
  {
    test: /backup|بیک اپ/i,
    en: 'Platform backup status updated.',
    ur: 'پلیٹ فارم بیک اپ کی صورتحال اپڈیٹ ہو گئی ہے۔',
  },
  {
    test: /password manager|remembered on this device|save login/i,
    en: 'Login preferences saved securely.',
    ur: 'لاگ ان ترجیحات محفوظ طریقے سے محفوظ ہو گئیں۔',
  },
  {
    test: /saved to your profile|profile saved|پروفائل محفوظ/i,
    en: 'Profile preferences saved successfully.',
    ur: 'پروفائل کی ترجیحات کامیابی سے محفوظ ہو گئیں۔',
  },
  {
    test: /compression|compres|کمپریس/i,
    en: 'Media compression status updated.',
    ur: 'میڈیا کمپریشن کی صورتحال اپڈیٹ ہو گئی ہے۔',
  },
  {
    test: /unable to|failed|error|ناکام|خرابی/i,
    en: 'Unable to complete the action. Please try again.',
    ur: 'کارروائی مکمل نہ ہو سکی۔ براہِ کرم دوبارہ کوشش کریں۔',
  },
];

export function containsUrduScript(text: string): boolean {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

export function isValidBilingualPair(pair: BilingualTextPair): boolean {
  const en = String(pair.en || '').trim();
  const ur = String(pair.ur || '').trim();
  return en.length > 0 && ur.length > 0 && containsUrduScript(ur);
}

/**
 * Infers the most specific bilingual category from a stored notification `type`.
 */
export function inferBilingualCategory(type?: string | null): BilingualNotificationCategory {
  const raw = String(type || '').toLowerCase();
  if (raw === 'order_placed' || raw === 'order_new') return 'order_new';
  if (raw === 'order_confirmed') return 'order_confirmed';
  if (raw === 'order_cancelled') return 'order_cancelled';
  if (raw === 'order_shipped') return 'order_shipped';
  if (raw === 'order_delivered') return 'order_delivered';
  if (raw === 'order_status_updated' || raw === 'delivery_otp' || raw === 'delivery_exception') {
    return 'delivery_update';
  }
  if (raw === 'payment_received') return 'payment_received';
  if (raw === 'payment_successful') return 'payment_successful';
  if (raw === 'payment_pending' || raw === 'payment_submitted' || raw === 'commission_reminder') {
    return 'payment_pending';
  }
  if (raw === 'payment_status' || raw === 'twenty_payment_summary' || raw === 'daily_summary') {
    return 'payment_received';
  }
  if (raw === 'complaint_received') return 'complaint_received';
  if (raw === 'complaint_resolved') return 'complaint_resolved';
  if (raw === 'complaint_update' || raw === 'return_refund' || raw === 'return_requested') {
    return 'complaint_update';
  }
  if (raw === 'account_created' || raw === 'account_registration') return 'account_created';
  if (raw === 'employee_approved' || raw === 'account_approved' || raw === 'account_approval') {
    return 'account_approved';
  }
  if (raw === 'employee_rejected' || raw === 'account_rejected') return 'account_rejected';
  if (raw === 'login_alert') return 'login_alert';
  if (raw === 'security_alert' || raw === 'account_security') return 'security_alert';
  if (raw === 'new_message') return 'new_message';
  if (raw === 'employee_activity') return 'employee_activity';
  if (raw === 'shop_activity' || raw === 'low_stock' || raw === 'custom_quote') {
    return 'shop_activity';
  }
  if (raw === 'admin_announcement') return 'admin_announcement';
  if (raw === 'referral_registered') return 'referral_registered';
  if (raw === 'referral_reward' || raw === 'referral_suspicious') return 'referral_reward';
  if (raw === 'promotional') return 'promotional';
  return 'system_update';
}

/**
 * Guarantees EVERY notification/toast has BOTH non-empty English (top) and Urdu (underneath).
 * Never returns English-only or Urdu-only output.
 */
export function formatBilingualPair(
  primaryText?: string | null,
  secondaryUr?: string | null,
  fallbackCategory: BilingualNotificationCategory = 'system_update'
): BilingualTextPair {
  const cleanPrimary = String(primaryText || '').trim();
  const cleanSecondary = String(secondaryUr || '').trim();
  const fallback = BILINGUAL_TEMPLATES[fallbackCategory] || BILINGUAL_TEMPLATES.system_update;

  // Both explicitly provided and valid
  if (cleanPrimary && cleanSecondary) {
    if (containsUrduScript(cleanPrimary) && !containsUrduScript(cleanSecondary)) {
      return { en: cleanSecondary, ur: cleanPrimary };
    }
    if (!containsUrduScript(cleanSecondary) && !containsUrduScript(cleanPrimary)) {
      const matched = MESSAGE_TRANSLATION_RULES.find((r) => r.test.test(cleanPrimary));
      return { en: cleanPrimary, ur: matched ? matched.ur : fallback.messageUr };
    }
    if (containsUrduScript(cleanPrimary) && containsUrduScript(cleanSecondary)) {
      const matched = MESSAGE_TRANSLATION_RULES.find((r) => r.test.test(cleanPrimary));
      return { en: matched ? matched.en : fallback.messageEn, ur: cleanSecondary };
    }
    return { en: cleanPrimary, ur: cleanSecondary };
  }

  // Only one string provided — try splitting newline bilingual format first
  const single = cleanPrimary || cleanSecondary;
  if (single.includes('\n')) {
    const parts = single
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const enPart = parts.find((p) => !containsUrduScript(p));
      const urPart = parts.find((p) => containsUrduScript(p));
      if (enPart && urPart) {
        return { en: enPart, ur: urPart };
      }
    }
  }

  // Match translation rule dictionary for single-language alerts/toasts
  if (single) {
    const matched = MESSAGE_TRANSLATION_RULES.find((r) => r.test.test(single));
    if (containsUrduScript(single)) {
      return {
        en: matched ? matched.en : fallback.messageEn,
        ur: single,
      };
    }
    return {
      en: single,
      ur: matched ? matched.ur : fallback.messageUr,
    };
  }

  return { en: fallback.messageEn, ur: fallback.messageUr };
}

/**
 * Mandatory write-time sanitizer for ALL Firestore notification documents.
 * Ensures English title/message and Urdu title/message are ALWAYS populated and valid.
 * No notification module can bypass this requirement.
 */
export function ensureBilingualNotificationPayload(params: {
  type?: string | null;
  titleEn?: string | null;
  titleUr?: string | null;
  messageEn?: string | null;
  messageUr?: string | null;
  fallbackCategory?: BilingualNotificationCategory;
}): BilingualNotificationPayload {
  const category = params.fallbackCategory || inferBilingualCategory(params.type);
  const tpl = BILINGUAL_TEMPLATES[category] || BILINGUAL_TEMPLATES.system_update;
  const titlePair = formatBilingualPair(
    params.titleEn || tpl.titleEn,
    params.titleUr || tpl.titleUr,
    category
  );
  const msgPair = formatBilingualPair(
    params.messageEn || tpl.messageEn,
    params.messageUr || tpl.messageUr,
    category
  );
  return {
    titleEn: titlePair.en,
    titleUr: containsUrduScript(titlePair.ur) ? titlePair.ur : tpl.titleUr,
    messageEn: msgPair.en,
    messageUr: containsUrduScript(msgPair.ur) ? msgPair.ur : tpl.messageUr,
  };
}

/**
 * Formats push notification title and body so BOTH English (on top) and Urdu (directly underneath)
 * appear inside browser, service-worker, and mobile push notifications.
 */
export function formatBilingualPushPayload(params: {
  type?: string | null;
  titleEn?: string | null;
  titleUr?: string | null;
  bodyEn?: string | null;
  bodyUr?: string | null;
  fallbackCategory?: BilingualNotificationCategory;
}): { title: string; body: string; titlePair: BilingualTextPair; bodyPair: BilingualTextPair } {
  const ensured = ensureBilingualNotificationPayload({
    type: params.type,
    titleEn: params.titleEn,
    titleUr: params.titleUr,
    messageEn: params.bodyEn,
    messageUr: params.bodyUr,
    fallbackCategory: params.fallbackCategory,
  });

  const titlePair: BilingualTextPair = { en: ensured.titleEn, ur: ensured.titleUr };
  const bodyPair: BilingualTextPair = { en: ensured.messageEn, ur: ensured.messageUr };

  return {
    title: `${titlePair.en}\n${titlePair.ur}`,
    body: `${bodyPair.en}\n${bodyPair.ur}`,
    titlePair,
    bodyPair,
  };
}

/**
 * Helper to create a plain-text bilingual notification string with English on top and Urdu underneath.
 */
export function formatBilingualLine(en: string, ur: string): string {
  const pair = formatBilingualPair(en, ur);
  return `${pair.en}\n${pair.ur}`;
}
