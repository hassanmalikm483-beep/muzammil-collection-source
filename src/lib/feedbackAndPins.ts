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
import { db, handleFirestoreError, OperationType } from './firebase';
import { isPrimarySuperAdminUser } from './firebaseAuthShop';
import { dispatchMarketplaceNotification } from './marketplaceOps';
import type {
  MarketplaceShopProfile,
  PrivateFeedbackCategory,
  PrivateFeedbackRecord,
  PrivateFeedbackStatus,
  ShopPinHistoryEvent,
  User,
} from '../types';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Checks whether a shop is eligible to appear in the public customer-facing marketplace.
 * Suspended, inactive, rejected, or hidden shops are automatically excluded.
 */
export function isShopPubliclyEligible(shop: MarketplaceShopProfile): boolean {
  return (
    shop.approvalStatus === 'approved' &&
    shop.status === 'active' &&
    shop.marketplaceVisible === true
  );
}

/**
 * Sorts public marketplace shops so eligible pinned/featured shops always appear first
 * (ordered by pinOrder ascending), followed by ALL other approved, active, visible shops.
 * Never hides ordinary approved shops.
 */
export function sortShopsWithPinnedFirst(shops: MarketplaceShopProfile[]): MarketplaceShopProfile[] {
  const eligible = shops.filter(isShopPubliclyEligible);
  const pinned = eligible
    .filter((s) => s.isPinned === true)
    .sort((a, b) => {
      const oa = Number.isFinite(Number(a.pinOrder)) ? Number(a.pinOrder) : 9999;
      const ob = Number.isFinite(Number(b.pinOrder)) ? Number(b.pinOrder) : 9999;
      if (oa !== ob) return oa - ob;
      return String(b.pinnedAtUtc || '').localeCompare(String(a.pinnedAtUtc || ''));
    });
  const unpinned = eligible
    .filter((s) => s.isPinned !== true)
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...pinned, ...unpinned];
}

async function recordPinAudit(
  actor: User,
  payload: Omit<ShopPinHistoryEvent, 'id' | 'actorUid' | 'actorEmail' | 'createdAtUtc'>
): Promise<void> {
  const event: ShopPinHistoryEvent = {
    id: makeId('pin'),
    ...payload,
    actorUid: actor.id,
    actorEmail: actor.email || '',
    createdAtUtc: new Date().toISOString(),
  };
  await setDoc(doc(db, 'shop_pin_history', event.id), event);
}

export async function pinShopAsFeatured(
  actor: User,
  shop: MarketplaceShopProfile,
  pinOrder: number,
  featuredLabel: string = 'Featured Shop'
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Only the Primary Super Admin can pin or feature shops.');
  }
  if (!isShopPubliclyEligible(shop)) {
    throw new Error('Only approved, active, and visible shops can be pinned.');
  }
  const nowUtc = new Date().toISOString();
  const cleanLabel = featuredLabel.trim().slice(0, 60) || 'Featured Shop';
  await updateDoc(doc(db, 'marketplace_shops', shop.shopId), {
    isPinned: true,
    pinOrder: Math.max(0, Math.round(pinOrder)),
    featuredLabel: cleanLabel,
    pinnedByUid: actor.id,
    pinnedByEmail: actor.email || '',
    pinnedAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  });
  await recordPinAudit(actor, {
    shopId: shop.shopId,
    shopName: shop.name,
    action: 'pinned',
    pinOrder: Math.max(0, Math.round(pinOrder)),
    featuredLabel: cleanLabel,
  });
}

export async function unpinShopFromFeatured(
  actor: User,
  shop: MarketplaceShopProfile
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Only the Primary Super Admin can unpin shops.');
  }
  const nowUtc = new Date().toISOString();
  await updateDoc(doc(db, 'marketplace_shops', shop.shopId), {
    isPinned: false,
    updatedAtUtc: nowUtc,
  });
  await recordPinAudit(actor, {
    shopId: shop.shopId,
    shopName: shop.name,
    action: 'unpinned',
    notes: 'Removed from customer-facing Featured list (history preserved).',
  });
}

export async function updatePinnedShopLabel(
  actor: User,
  shop: MarketplaceShopProfile,
  featuredLabel: string
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Only the Primary Super Admin can update featured labels.');
  }
  const cleanLabel = featuredLabel.trim().slice(0, 60) || 'Featured Shop';
  const nowUtc = new Date().toISOString();
  await updateDoc(doc(db, 'marketplace_shops', shop.shopId), {
    featuredLabel: cleanLabel,
    updatedAtUtc: nowUtc,
  });
  await recordPinAudit(actor, {
    shopId: shop.shopId,
    shopName: shop.name,
    action: 'label_updated',
    featuredLabel: cleanLabel,
  });
}

export async function reorderPinnedShops(
  actor: User,
  orderedShops: MarketplaceShopProfile[]
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Only the Primary Super Admin can reorder pinned shops.');
  }
  const nowUtc = new Date().toISOString();
  await Promise.all(
    orderedShops.map((shop, idx) =>
      updateDoc(doc(db, 'marketplace_shops', shop.shopId), {
        pinOrder: idx + 1,
        updatedAtUtc: nowUtc,
      })
    )
  );
  await recordPinAudit(actor, {
    shopId: orderedShops[0]?.shopId || 'multiple',
    shopName: `${orderedShops.length} pinned shops`,
    action: 'reordered',
    notes: orderedShops.map((s, i) => `${i + 1}. ${s.name}`).join(', ').slice(0, 300),
  });
}

export async function fetchAllMarketplaceShopsAdmin(): Promise<MarketplaceShopProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'marketplace_shops'), limit(300)));
    return snap.docs.map((d) => d.data() as MarketplaceShopProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'marketplace_shops');
    return [];
  }
}

export async function fetchPinHistory(): Promise<ShopPinHistoryEvent[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'shop_pin_history'), orderBy('createdAtUtc', 'desc'), limit(150))
    );
    return snap.docs.map((d) => d.data() as ShopPinHistoryEvent);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'shop_pin_history');
    return [];
  }
}

// ── Private Feedback & Suggestions (Sender + Primary Super Admin Only) ──

export async function submitPrivateFeedback(
  user: User,
  input: {
    category: PrivateFeedbackCategory;
    message: string;
    photoDataUrl?: string;
  }
): Promise<PrivateFeedbackRecord> {
  const cleanMsg = input.message.trim();
  if (!cleanMsg || cleanMsg.length < 3) {
    throw new Error('Please enter your feedback or suggestion.');
  }
  if (cleanMsg.length > 3000) {
    throw new Error('Feedback must be 3000 characters or fewer.');
  }
  if (input.photoDataUrl && input.photoDataUrl.length > 350_000) {
    throw new Error('Attached photo is too large. Please choose a smaller image.');
  }

  const nowUtc = new Date().toISOString();
  const id = makeId('fb');
  const record: PrivateFeedbackRecord = {
    id,
    senderUid: user.id,
    senderName: user.name || 'User',
    senderRole: user.role || 'customer',
    ...(user.shopId ? { senderShopId: user.shopId } : {}),
    ...(user.shopName ? { senderShopName: user.shopName } : {}),
    category: input.category,
    message: cleanMsg,
    ...(input.photoDataUrl ? { photoDataUrl: input.photoDataUrl } : {}),
    status: 'New',
    replies: [],
    auditHistory: [
      {
        action: 'submitted',
        actorUid: user.id,
        createdAtUtc: nowUtc,
      },
    ],
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
  };
  await setDoc(doc(db, 'private_feedback', id), record);
  return record;
}

export async function fetchMyPrivateFeedback(uid: string): Promise<PrivateFeedbackRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'private_feedback'),
        where('senderUid', '==', uid),
        limit(100)
      )
    );
    return snap.docs
      .map((d) => d.data() as PrivateFeedbackRecord)
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'private_feedback');
    return [];
  }
}

export async function fetchAllPrivateFeedbackPrimaryAdmin(): Promise<PrivateFeedbackRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'private_feedback'), orderBy('createdAtUtc', 'desc'), limit(300))
    );
    return snap.docs.map((d) => d.data() as PrivateFeedbackRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'private_feedback');
    return [];
  }
}

export async function updateFeedbackStatusOrNotes(
  actor: User,
  item: PrivateFeedbackRecord,
  updates: { status?: PrivateFeedbackStatus; internalNotes?: string }
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Only the Primary Super Admin can manage private feedback.');
  }
  const nowUtc = new Date().toISOString();
  const nextStatus = updates.status || item.status;
  const statusChanged = nextStatus !== item.status;
  const nextAudit = [
    ...(item.auditHistory || []),
    {
      action: statusChanged ? `status:${nextStatus}` : 'notes_updated',
      actorUid: actor.id,
      note: statusChanged ? `Changed status from ${item.status} to ${nextStatus}` : 'Updated internal note',
      createdAtUtc: nowUtc,
    },
  ];
  await updateDoc(doc(db, 'private_feedback', item.id), {
    status: nextStatus,
    ...(updates.internalNotes !== undefined ? { internalNotes: updates.internalNotes.slice(0, 2000) } : {}),
    auditHistory: nextAudit,
    updatedAtUtc: nowUtc,
  });

  if (statusChanged) {
    await dispatchMarketplaceNotification({
      targetUid: item.senderUid,
      shopId: item.senderShopId || 'PLATFORM',
      shopName: item.senderShopName || 'MUZAMMIL COLLECTION',
      type: 'feedback_status',
      titleEn: `Feedback Status Updated: ${nextStatus}`,
      titleUr: `آپ کی رائے کی حیثیت تبدیل ہوئی: ${nextStatus}`,
      messageEn: `Your private feedback submitted on ${item.createdAtUtc.slice(0, 10)} is now marked "${nextStatus}".`,
      messageUr: `آپ کی نجی رائے کی حیثیت اب "${nextStatus}" کر دی گئی ہے۔`,
      actorUid: actor.id,
    }).catch(() => {});
  }
}

export async function replyToPrivateFeedback(
  actor: User,
  item: PrivateFeedbackRecord,
  replyMessage: string
): Promise<void> {
  if (!isPrimarySuperAdminUser(actor)) {
    throw new Error('Only the Primary Super Admin can reply to private feedback.');
  }
  const cleanReply = replyMessage.trim();
  if (!cleanReply) throw new Error('Reply message cannot be empty.');
  const nowUtc = new Date().toISOString();
  const nextReplies = [
    ...(item.replies || []),
    {
      id: makeId('fbrep'),
      authorUid: actor.id,
      authorName: 'Super Admin',
      message: cleanReply.slice(0, 2000),
      createdAtUtc: nowUtc,
    },
  ];
  const nextAudit = [
    ...(item.auditHistory || []),
    {
      action: 'replied',
      actorUid: actor.id,
      note: 'Sent private reply to submitter',
      createdAtUtc: nowUtc,
    },
  ];
  await updateDoc(doc(db, 'private_feedback', item.id), {
    replies: nextReplies,
    status: item.status === 'New' ? 'Under Review' : item.status,
    auditHistory: nextAudit,
    updatedAtUtc: nowUtc,
  });

  await dispatchMarketplaceNotification({
    targetUid: item.senderUid,
    shopId: item.senderShopId || 'PLATFORM',
    shopName: item.senderShopName || 'MUZAMMIL COLLECTION',
    type: 'feedback_reply',
    titleEn: 'Private Reply to Your Feedback',
    titleUr: 'آپ کی رائے پر سپر ایڈمن کا نجی جواب',
    messageEn: cleanReply.slice(0, 500),
    messageUr: cleanReply.slice(0, 500),
    actorUid: actor.id,
  }).catch(() => {});
}
