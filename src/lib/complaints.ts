import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';
import { ensureBilingualNotificationPayload } from './bilingualNotifications';
import { formatUtcToKarachi, getUtcIsoNow } from './timePkt';
import type {
  ComplaintCategory,
  ComplaintDecisionLog,
  ComplaintEvidenceAttachment,
  ComplaintResponseEntry,
  ComplaintStatus,
  ComplaintTicket,
  User,
} from '../types';

export const COMPLAINT_CATEGORIES: ComplaintCategory[] = [
  'Order complaint',
  'Payment complaint',
  'Delivery complaint',
  'Wrong product',
  'Damaged product',
  'Refund complaint',
  'Shopkeeper behaviour',
  'Customer behaviour',
  'Platform complaint',
  'Account complaint',
  'Other',
];

export const COMPLAINT_STATUSES: ComplaintStatus[] = [
  'Pending',
  'Under Review',
  'Information Required',
  'Approved',
  'Rejected',
  'Resolved',
  'Closed',
];

const COMPLAINT_STATUS_URDU_MAP: Record<ComplaintStatus, string> = {
  Pending: 'زیرِ التواء',
  'Under Review': 'جائزہ لیا جا رہا ہے',
  'Information Required': 'مزید معلومات درکار ہیں',
  Approved: 'منظور',
  Rejected: 'مسترد',
  Resolved: 'حل ہو گئی',
  Closed: 'بند',
};

export function generateComplaintTicketNumber(): string {
  const year = new Date().getUTCFullYear();
  const rnd = Math.floor(100000 + Math.random() * 900000);
  return `CMP-${year}-${rnd}`;
}

export function buildComplaintCsv(tickets: ComplaintTicket[]): string {
  const headers = [
    'Ticket Number',
    'Submitted UTC',
    'Status',
    'Category',
    'User Name',
    'User Role',
    'Shop Name',
    'Order Number',
    'Description',
    'Refund Authorized PKR',
    'Reopen Count',
  ];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = tickets.map((t) =>
    [
      t.ticketNumber,
      t.submittedAtUtc,
      t.status,
      t.category,
      t.userName,
      t.userRole,
      t.shopName || '',
      t.orderNumber || '',
      t.description,
      t.refundAuthorizedPkr ?? 0,
      t.reopenCount || 0,
    ]
      .map(esc)
      .join(',')
  );
  return [headers.map(esc).join(','), ...rows].join('\n');
}

export async function submitComplaintTicket(params: {
  user: User;
  category: ComplaintCategory;
  description: string;
  orderId?: string;
  orderNumber?: string;
  shopId?: string;
  shopName?: string;
  evidence?: ComplaintEvidenceAttachment[];
}): Promise<ComplaintTicket> {
  const nowUtc = getUtcIsoNow();
  const id = `cmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const ticketNumber = generateComplaintTicketNumber();

  const ticket: ComplaintTicket = {
    id,
    ticketNumber,
    userId: params.user.id,
    userName: params.user.name,
    userRole: params.user.role,
    ...(params.user.email ? { userEmail: params.user.email } : {}),
    ...(params.shopId ? { shopId: params.shopId } : {}),
    ...(params.shopName ? { shopName: params.shopName } : {}),
    ...(params.orderId ? { orderId: params.orderId } : {}),
    ...(params.orderNumber ? { orderNumber: params.orderNumber } : {}),
    category: params.category,
    description: params.description.trim().slice(0, 2000),
    evidence: (params.evidence || []).slice(0, 8),
    status: 'Pending',
    responses: [],
    decisionHistory: [],
    reopenCount: 0,
    submittedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };

  try {
    await setDoc(doc(db, 'complaints', id), ticket);

    // Notify Super Admin bilingually (English top, Urdu underneath)
    const saNotif = ensureBilingualNotificationPayload({
      type: 'complaint_received',
      titleEn: `New Complaint Submitted (${ticketNumber})`,
      titleUr: `نئی شکایت موصول ہوئی (${ticketNumber})`,
      messageEn: `${params.user.name} (${params.user.role}) submitted a "${params.category}" complaint.`,
      messageUr: `${params.user.name} نے "${params.category}" کے متعلق نئی شکایت درج کرائی ہے۔`,
      fallbackCategory: 'complaint_received',
    });
    const saId = `cmp_sa_${id}`;
    await setDoc(doc(db, 'super_admin_notifications', saId), {
      id: saId,
      notificationKey: saId,
      type: 'complaint_submitted',
      complaintId: id,
      shopId: params.shopId || 'PLATFORM',
      shopName: params.shopName || 'Muzammil Collection',
      actorUid: params.user.id,
      titleEn: saNotif.titleEn,
      titleUr: saNotif.titleUr,
      messageEn: saNotif.messageEn,
      messageUr: saNotif.messageUr,
      submissionTimePkt: formatUtcToKarachi(nowUtc).pktDisplay,
      deliveryStatus: 'in_app_saved',
      read: false,
      createdAtUtc: nowUtc,
    }).catch((err) => {
      console.warn('Could not write complaint notification for Super Admin:', err);
    });

    // Confirmation notification to complainant (English top, Urdu underneath)
    const userNotifId = `cmp_usr_${id}`;
    await setDoc(doc(db, 'users', params.user.id, 'notifications', userNotifId), {
      id: userNotifId,
      uid: params.user.id,
      type: 'complaint_received',
      shopId: params.shopId || 'PLATFORM',
      shopName: params.shopName || 'Muzammil Collection',
      actorUid: params.user.id,
      titleEn: `Complaint Received (${ticketNumber})`,
      titleUr: `شکایت موصول ہو گئی (${ticketNumber})`,
      messageEn: `Your complaint ticket ${ticketNumber} has been submitted and is pending review.`,
      messageUr: `آپ کی شکایت نمبر ${ticketNumber} موصول ہو گئی ہے اور جائزے کے لیے زیرِ التواء ہے۔`,
      deliveryStatus: 'in_app_saved',
      read: false,
      createdAtUtc: nowUtc,
    }).catch((err) => {
      console.warn('Could not write complaint confirmation notification:', err);
    });

    return ticket;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `complaints/${id}`);
    throw err;
  }
}

export async function fetchMyComplaints(user: User): Promise<ComplaintTicket[]> {
  try {
    const q = query(
      collection(db, 'complaints'),
      where('userId', '==', user.id),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ComplaintTicket)
      .sort((a, b) => (b.updatedAtUtc || '').localeCompare(a.updatedAtUtc || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'complaints');
    return [];
  }
}

export async function fetchAllComplaintsForSuperAdmin(): Promise<ComplaintTicket[]> {
  try {
    const q = query(
      collection(db, 'complaints'),
      orderBy('updatedAtUtc', 'desc'),
      limit(250)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ComplaintTicket);
  } catch {
    const snap = await getDocs(query(collection(db, 'complaints'), limit(250)));
    return snap.docs
      .map((d) => d.data() as ComplaintTicket)
      .sort((a, b) => (b.updatedAtUtc || '').localeCompare(a.updatedAtUtc || ''));
  }
}

export async function appendComplaintUserInfo(params: {
  ticket: ComplaintTicket;
  user: User;
  message: string;
  evidence?: ComplaintEvidenceAttachment[];
  reopen?: boolean;
}): Promise<void> {
  const nowUtc = getUtcIsoNow();
  const nextResponse: ComplaintResponseEntry = {
    id: `resp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    authorUid: params.user.id,
    authorName: params.user.name,
    authorRole: params.user.role,
    message: params.message.trim().slice(0, 1500),
    kind: params.reopen ? 'reopen_reason' : 'user_info',
    createdAtUtc: nowUtc,
  };

  const mergedEvidence = [...(params.ticket.evidence || []), ...(params.evidence || [])].slice(0, 10);
  const nextStatus: ComplaintStatus = 'Under Review';

  try {
    await updateDoc(doc(db, 'complaints', params.ticket.id), {
      responses: [...(params.ticket.responses || []), nextResponse],
      evidence: mergedEvidence,
      status: nextStatus,
      reopenCount: params.reopen ? Number(params.ticket.reopenCount || 0) + 1 : Number(params.ticket.reopenCount || 0),
      updatedAtUtc: nowUtc,
    });

    const saId = `cmp_upd_${params.ticket.id}_${Date.now().toString(36)}`;
    const notif = ensureBilingualNotificationPayload({
      type: 'complaint_received',
      titleEn: params.reopen
        ? `Complaint Reopened (${params.ticket.ticketNumber})`
        : `Complaint Updated (${params.ticket.ticketNumber})`,
      titleUr: params.reopen
        ? `شکایت دوبارہ کھولی گئی (${params.ticket.ticketNumber})`
        : `شکایت میں نئی معلومات شامل ہوئیں (${params.ticket.ticketNumber})`,
      messageEn: `${params.user.name} added ${params.reopen ? 'a reopen request' : 'requested information'} on ticket ${params.ticket.ticketNumber}.`,
      messageUr: `${params.user.name} نے شکایت نمبر ${params.ticket.ticketNumber} پر ${params.reopen ? 'دوبارہ کھولنے کی درخواست' : 'مطلوبہ معلومات'} جمع کرائی ہیں۔`,
      fallbackCategory: 'complaint_received',
    });
    await setDoc(doc(db, 'super_admin_notifications', saId), {
      id: saId,
      notificationKey: saId,
      type: 'complaint_reopened',
      complaintId: params.ticket.id,
      shopId: params.ticket.shopId || 'PLATFORM',
      shopName: params.ticket.shopName || 'Muzammil Collection',
      actorUid: params.user.id,
      titleEn: notif.titleEn,
      titleUr: notif.titleUr,
      messageEn: notif.messageEn,
      messageUr: notif.messageUr,
      submissionTimePkt: formatUtcToKarachi(nowUtc).pktDisplay,
      deliveryStatus: 'in_app_saved',
      read: false,
      createdAtUtc: nowUtc,
    }).catch((err) => {
      console.warn('Could not notify Super Admin about complaint update:', err);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `complaints/${params.ticket.id}`);
    throw err;
  }
}

export async function recordAdminComplaintDecision(params: {
  ticket: ComplaintTicket;
  admin: User;
  newStatus: ComplaintStatus;
  reason: string;
  officialResponse?: string;
  refundAuthorizedPkr?: number;
}): Promise<void> {
  const nowUtc = getUtcIsoNow();
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new Error('A mandatory reason is required for every admin complaint decision.');
  }

  const randSuffix = Math.random().toString(36).slice(2, 7);
  const logEntry: ComplaintDecisionLog = {
    id: `dec_${Date.now().toString(36)}_${randSuffix}`,
    adminUid: params.admin.id,
    adminName: params.admin.name,
    action: `STATUS_${params.newStatus.toUpperCase().replace(/\s+/g, '_')}`,
    previousStatus: params.ticket.status,
    newStatus: params.newStatus,
    reason: cleanReason.slice(0, 1000),
    ...(typeof params.refundAuthorizedPkr === 'number' && params.refundAuthorizedPkr > 0
      ? { refundAuthorizedPkr: Math.round(params.refundAuthorizedPkr * 100) / 100 }
      : {}),
    timestampUtc: nowUtc,
  };

  const nextResponses = [...(params.ticket.responses || [])];
  if (params.officialResponse?.trim()) {
    nextResponses.push({
      id: `resp_${Date.now().toString(36)}_${randSuffix}`,
      authorUid: params.admin.id,
      authorName: params.admin.name,
      authorRole: 'super_admin',
      message: params.officialResponse.trim().slice(0, 1500),
      kind: 'admin_response',
      createdAtUtc: nowUtc,
    });
  }

  const patch: Record<string, unknown> = {
    status: params.newStatus,
    responses: nextResponses,
    decisionHistory: [...(params.ticket.decisionHistory || []), logEntry],
    updatedAtUtc: nowUtc,
  };
  if (typeof params.refundAuthorizedPkr === 'number' && params.refundAuthorizedPkr > 0) {
    patch.refundAuthorizedPkr = Math.round(params.refundAuthorizedPkr * 100) / 100;
  }

  try {
    await updateDoc(doc(db, 'complaints', params.ticket.id), patch);

    const auditId = `cmp_audit_${Date.now().toString(36)}_${randSuffix}`;
    await setDoc(doc(db, 'super_admin_audit_logs', auditId), {
      id: auditId,
      actorUid: params.admin.id,
      actorName: params.admin.name,
      actorRole: params.admin.role,
      action: `COMPLAINT_${params.newStatus.toUpperCase().replace(/\s+/g, '_')}`,
      entityType: 'complaint',
      entityId: params.ticket.ticketNumber,
      details: `${cleanReason}${
        params.refundAuthorizedPkr ? ` · Authorized Refund: Rs. ${params.refundAuthorizedPkr}` : ''
      }`,
      createdAtUtc: nowUtc,
    }).catch((err) => {
      console.warn('Could not write complaint audit log:', err);
    });

    // Mandatory bilingual notification to complainant (English top, Urdu underneath)
    const statusUr = COMPLAINT_STATUS_URDU_MAP[params.newStatus] || params.newStatus;
    const isResolved = params.newStatus === 'Resolved' || params.newStatus === 'Approved';
    const refundNoteEn =
      typeof params.refundAuthorizedPkr === 'number' && params.refundAuthorizedPkr > 0
        ? ` Authorized Refund: Rs. ${params.refundAuthorizedPkr.toLocaleString('en-PK')}.`
        : '';
    const refundNoteUr =
      typeof params.refundAuthorizedPkr === 'number' && params.refundAuthorizedPkr > 0
        ? ` منظور شدہ ریفنڈ: ${params.refundAuthorizedPkr.toLocaleString('en-PK')} روپے۔`
        : '';

    const decNotif = ensureBilingualNotificationPayload({
      type: isResolved ? 'complaint_resolved' : 'complaint_received',
      titleEn: `Complaint Update: ${params.newStatus} (${params.ticket.ticketNumber})`,
      titleUr: `شکایت کی صورتحال: ${statusUr} (${params.ticket.ticketNumber})`,
      messageEn: `Your complaint ${params.ticket.ticketNumber} was updated to "${params.newStatus}". Reason: ${cleanReason}.${refundNoteEn}`,
      messageUr: `آپ کی شکایت نمبر ${params.ticket.ticketNumber} کی حیثیت "${statusUr}" کر دی گئی ہے۔ وجہ: ${cleanReason}۔${refundNoteUr}`,
      fallbackCategory: isResolved ? 'complaint_resolved' : 'complaint_received',
    });
    const userNotifId = `cmp_dec_${params.ticket.id}_${Date.now().toString(36)}_${randSuffix}`;
    await setDoc(doc(db, 'users', params.ticket.userId, 'notifications', userNotifId), {
      id: userNotifId,
      uid: params.ticket.userId,
      type: isResolved ? 'complaint_resolved' : 'complaint_received',
      shopId: params.ticket.shopId || 'PLATFORM',
      shopName: params.ticket.shopName || 'Muzammil Collection',
      actorUid: params.admin.id,
      titleEn: decNotif.titleEn,
      titleUr: decNotif.titleUr,
      messageEn: decNotif.messageEn,
      messageUr: decNotif.messageUr,
      deliveryStatus: 'in_app_saved',
      read: false,
      createdAtUtc: nowUtc,
    }).catch((err) => {
      console.warn('Could not notify complainant about admin decision:', err);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `complaints/${params.ticket.id}`);
    throw err;
  }
}
